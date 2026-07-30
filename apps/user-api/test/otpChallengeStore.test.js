const assert = require('node:assert/strict')
const test = require('node:test')

const {
  hashOtp,
  verifyChallengeInTransaction
} = require('../src/services/otpChallengeStore')

class FakeTransaction {
  constructor(pool) {
    this.pool = pool
    this.releaseLock = null
  }

  async begin(level) {
    let release
    const previous = this.pool.lock
    this.pool.lock = new Promise((resolve) => { release = resolve })
    await previous
    this.releaseLock = release
    this.pool.levels.push(level)
  }

  request() {
    const inputs = new Map()
    return {
      input(name, type, value) {
        void type
        inputs.set(name, value)
        return this
      },
      query: async (statement) => {
        this.pool.statements.push(statement)
        const key = inputs.get('key')
        if (/SELECT ChallengeKey/.test(statement)) {
          const row = this.pool.row?.ChallengeKey === key
            ? {
                ...this.pool.row,
                IsExpired: new Date(this.pool.row.ExpiresAt).getTime() <= Date.now() ? 1 : 0
              }
            : null
          return { recordset: row ? [row] : [] }
        }
        if (/DELETE FROM dbo\.OtpChallenges/.test(statement)) {
          if (this.pool.row?.ChallengeKey === key) this.pool.row = null
          return { rowsAffected: [1] }
        }
        if (/SET Attempts = Attempts \+ 1/.test(statement)) {
          if (this.pool.row?.ChallengeKey === key) this.pool.row.Attempts += 1
          return { rowsAffected: [1] }
        }
        throw new Error(`Unexpected test SQL: ${statement}`)
      }
    }
  }

  async commit() {
    this.releaseLock?.()
    this.releaseLock = null
  }

  async rollback() {
    this.releaseLock?.()
    this.releaseLock = null
  }
}

const fakeSql = {
  Transaction: FakeTransaction,
  ISOLATION_LEVEL: { SERIALIZABLE: 'SERIALIZABLE' },
  NVarChar: (length) => ({ type: 'nvarchar', length })
}

const createPool = (key, otp, attempts = 0) => ({
  row: {
    ChallengeKey: key,
    OtpHash: hashOtp(key, otp),
    Payload: JSON.stringify({ userId: 42 }),
    Attempts: attempts,
    ExpiresAt: new Date(Date.now() + 60_000)
  },
  lock: Promise.resolve(),
  levels: [],
  statements: []
})

test('OTP đúng chỉ được consume một lần khi hai request chạy đồng thời', async () => {
  const key = 'reset_atomic@example.test'
  const pool = createPool(key, '123456')

  const responses = await Promise.all([
    verifyChallengeInTransaction(pool, fakeSql, key, '123456'),
    verifyChallengeInTransaction(pool, fakeSql, key, '123456')
  ])

  assert.equal(responses.filter((response) => response.stored).length, 1)
  assert.equal(responses.filter((response) => response.error).length, 1)
  assert.equal(pool.row, null)
  assert.deepEqual(pool.levels, ['SERIALIZABLE', 'SERIALIZABLE'])
  assert.ok(pool.statements.some((statement) => (
    /WITH \(UPDLOCK, HOLDLOCK\)/.test(statement)
  )))
})

test('OTP sai tăng Attempts nguyên tử và khóa đúng tại giới hạn', async () => {
  const key = 'register_atomic@example.test'
  const pool = createPool(key, '654321')

  const firstResponses = await Promise.all([
    verifyChallengeInTransaction(pool, fakeSql, key, '000000'),
    verifyChallengeInTransaction(pool, fakeSql, key, '000000')
  ])

  assert.equal(firstResponses.every((response) => response.error), true)
  assert.equal(pool.row.Attempts, 2)

  await verifyChallengeInTransaction(pool, fakeSql, key, '000000')
  await verifyChallengeInTransaction(pool, fakeSql, key, '000000')
  const locked = await verifyChallengeInTransaction(pool, fakeSql, key, '000000')

  assert.match(locked.error, /bị khóa/)
  assert.equal(pool.row, null)
})
