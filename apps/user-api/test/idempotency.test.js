const assert = require('node:assert/strict')
const test = require('node:test')
const {
  executeIdempotentTransaction,
  hashRequest,
  requireIdempotency
} = require('../src/middleware/idempotency')

const makeRequest = (body = { amount: 100 }) => ({
  method: 'POST',
  originalUrl: '/api/wallet/payout',
  body,
  user: { userId: 7 },
  get: (name) => name === 'Idempotency-Key'
    ? 'operation-12345678'
    : undefined
})

const createResponse = () => {
  const response = {
    statusCode: 200,
    payload: undefined,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.payload = payload
      return this
    }
  }
  return response
}

const attachContext = (request, scope = 'wallet.payout') => {
  const response = createResponse()
  let nextCalls = 0
  requireIdempotency(scope)(request, response, () => { nextCalls += 1 })
  assert.equal(nextCalls, 1)
  return request
}

class FakeTransaction {
  constructor(existingRecord = null) {
    this.existingRecord = existingRecord
    this.events = []
  }

  async begin() {
    this.events.push('begin')
  }

  request() {
    const transaction = this
    return {
      input() {
        return this
      },
      async query(statement) {
        if (statement.includes('SELECT RequestHash')) {
          transaction.events.push('select-claim')
          return {
            recordset: transaction.existingRecord
              ? [transaction.existingRecord]
              : []
          }
        }
        if (statement.includes('INSERT INTO IdempotencyKeys')) {
          transaction.events.push('insert-claim')
          return { recordset: [], rowsAffected: [1] }
        }
        if (statement.includes('UPDATE IdempotencyKeys')) {
          transaction.events.push('complete-claim')
          return { recordset: [], rowsAffected: [1] }
        }
        throw new Error(`Unexpected SQL in fake transaction: ${statement}`)
      }
    }
  }

  async commit() {
    this.events.push('commit')
  }

  async rollback() {
    this.events.push('rollback')
  }
}

test('request hash is canonical for equivalent JSON bodies', () => {
  const first = makeRequest({ amount: 100, bank: { name: 'A', code: 'B' } })
  const second = makeRequest({ bank: { code: 'B', name: 'A' }, amount: 100 })
  assert.equal(hashRequest(first), hashRequest(second))
})

test('middleware rejects a missing operation key before financial work', () => {
  const request = makeRequest()
  request.get = () => ''
  const response = createResponse()
  let nextCalls = 0

  requireIdempotency('wallet.payout')(
    request,
    response,
    () => { nextCalls += 1 }
  )

  assert.equal(nextCalls, 0)
  assert.equal(response.statusCode, 400)
  assert.match(response.payload.message, /Idempotency-Key/)
})

test('claim, business work, replay payload and commit share one transaction', async () => {
  const request = attachContext(makeRequest())
  const transaction = new FakeTransaction()

  const outcome = await executeIdempotentTransaction(
    transaction,
    request,
    async () => {
      transaction.events.push('business-ledger')
      return {
        statusCode: 201,
        body: { success: true, payoutId: 91 }
      }
    }
  )

  assert.deepEqual(outcome, {
    statusCode: 201,
    body: { success: true, payoutId: 91 },
    replayed: false
  })
  assert.deepEqual(transaction.events, [
    'begin',
    'select-claim',
    'insert-claim',
    'business-ledger',
    'complete-claim',
    'commit'
  ])
})

test('a committed key replays without running financial work', async () => {
  const request = attachContext(makeRequest())
  const transaction = new FakeTransaction({
    RequestHash: request.idempotency.requestHash,
    Status: 'completed',
    ResponseStatus: 200,
    ResponseBody: '{"success":true,"payoutId":91}',
    ExpiresAt: new Date(Date.now() + 60_000)
  })
  let workCalls = 0

  const outcome = await executeIdempotentTransaction(
    transaction,
    request,
    async () => {
      workCalls += 1
      return { body: {} }
    }
  )

  assert.equal(workCalls, 0)
  assert.equal(outcome.replayed, true)
  assert.deepEqual(outcome.body, { success: true, payoutId: 91 })
  assert.deepEqual(transaction.events, ['begin', 'select-claim', 'commit'])
})

test('reusing a key for a different payload is rejected before business work', async () => {
  const request = attachContext(makeRequest())
  const transaction = new FakeTransaction({
    RequestHash: 'f'.repeat(64),
    Status: 'completed',
    ResponseStatus: 200,
    ResponseBody: '{"success":true}',
    IsExpired: 0
  })
  let workCalls = 0

  const outcome = await executeIdempotentTransaction(
    transaction,
    request,
    async () => {
      workCalls += 1
      return { body: {} }
    }
  )

  assert.equal(workCalls, 0)
  assert.equal(outcome.statusCode, 409)
  assert.match(outcome.body.message, /yêu cầu khác/)
  assert.deepEqual(transaction.events, ['begin', 'select-claim', 'commit'])
})

test('a failed financial operation rolls back its claim', async () => {
  const request = attachContext(makeRequest())
  const transaction = new FakeTransaction()

  await assert.rejects(
    executeIdempotentTransaction(transaction, request, async () => {
      transaction.events.push('business-ledger')
      throw new Error('database write failed')
    }),
    /database write failed/
  )

  assert.deepEqual(transaction.events, [
    'begin',
    'select-claim',
    'insert-claim',
    'business-ledger',
    'rollback'
  ])
})
