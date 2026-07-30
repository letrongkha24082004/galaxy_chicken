import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createFinancialOperationKey,
  isRetryableFinancialError,
  runFinancialMutation
} from '../src/services/financialOperation.js'

test('generated financial operation keys match the API contract', () => {
  const key = createFinancialOperationKey()
  assert.match(key, /^[A-Za-z0-9._:-]{8,128}$/)
})

test('automatic financial retries reuse one operation key', async () => {
  const calls = []
  const request = async (url, options) => {
    calls.push({ url, key: options.headers['Idempotency-Key'], body: options.body })
    if (calls.length < 3) throw new TypeError('temporary network failure')
    return { ok: true }
  }

  const result = await runFinancialMutation({
    request,
    url: '/api/wallet/gift',
    options: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"giftId":1}'
    },
    operationKey: 'gift-operation-1234',
    retryBaseDelayMs: 0
  })

  assert.deepEqual(result, { ok: true })
  assert.equal(calls.length, 3)
  assert.deepEqual(new Set(calls.map((call) => call.key)), new Set([
    'gift-operation-1234'
  ]))
  assert.ok(calls.every((call) => call.body === '{"giftId":1}'))
})

test('definitive business errors are not retried', async () => {
  let calls = 0
  const error = Object.assign(new Error('insufficient balance'), { status: 400 })

  await assert.rejects(
    runFinancialMutation({
      request: async () => {
        calls += 1
        throw error
      },
      url: '/api/wallet/gift',
      options: { method: 'POST', headers: {} },
      retryBaseDelayMs: 0
    }),
    /insufficient balance/
  )

  assert.equal(calls, 1)
  assert.equal(isRetryableFinancialError(error), false)
  assert.equal(error.operationKey, undefined)
})

test('only retryable 409 responses are retried', () => {
  assert.equal(
    isRetryableFinancialError({ status: 409, payload: { retryable: true } }),
    true
  )
  assert.equal(
    isRetryableFinancialError({ status: 409, payload: {} }),
    false
  )
})

test('an exhausted ambiguous failure exposes the key for a manual retry', async () => {
  const error = new TypeError('network unavailable')

  await assert.rejects(
    runFinancialMutation({
      request: async () => { throw error },
      url: '/api/premium/subscribe',
      options: { method: 'POST', headers: {} },
      operationKey: 'premium-operation-1234',
      maxAttempts: 1,
      retryBaseDelayMs: 0
    }),
    /network unavailable/
  )

  assert.equal(error.operationKey, 'premium-operation-1234')
})
