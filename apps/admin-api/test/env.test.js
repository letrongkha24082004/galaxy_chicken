const assert = require('node:assert/strict')
const test = require('node:test')

const { loadEnv } = require('../src/config/env')
const strongSecret = 'J7vQ2mL9xR4pT8nK5cW3sH6yB1dF0aZ!'

const managedKeys = [
  'NODE_ENV',
  'TRUST_PROXY',
  'ALLOWED_ORIGINS',
  'JWT_SECRET',
  'DB_SERVER',
  'DB_DATABASE',
  'DB_USER',
  'DB_PASSWORD',
  'DB_DRIVER',
  'DB_ENCRYPT',
  'DB_TRUST_CERTIFICATE',
  'DISABLE_RATE_LIMITS',
  'PAYOUTS_ENABLED',
  'FINANCIAL_DATA_KEY'
]

const withEnvironment = (values, callback) => {
  const previous = Object.fromEntries(managedKeys.map((key) => [key, process.env[key]]))
  try {
    for (const key of managedKeys) delete process.env[key]
    Object.assign(process.env, {
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://admin.example.com',
      JWT_SECRET: strongSecret,
      DB_SERVER: 'db.example.com',
      DB_DATABASE: 'GalaxyChicken',
      DB_USER: 'admin-api',
      DB_PASSWORD: 'database-password',
      DB_DRIVER: 'tedious',
      ...values
    })
    return callback()
  } finally {
    for (const key of managedKeys) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

test('admin production bắt buộc TLS database an toàn', () => {
  const env = withEnvironment({}, loadEnv)
  assert.equal(env.database.encrypt, true)
  assert.equal(env.database.trustServerCertificate, false)

  assert.throws(
    () => withEnvironment({ DB_ENCRYPT: 'false' }, loadEnv),
    /DB_ENCRYPT=true/
  )
  assert.throws(
    () => withEnvironment({ DB_TRUST_CERTIFICATE: 'true' }, loadEnv),
    /DB_TRUST_CERTIFICATE=false/
  )
  assert.throws(
    () => withEnvironment({ DB_DRIVER: 'msnodesqlv8' }, loadEnv),
    /DB_DRIVER=tedious/
  )
})

test('admin từ chối NODE_ENV, boolean và JWT secret không an toàn', () => {
  assert.throws(
    () => withEnvironment({ NODE_ENV: 'prod' }, loadEnv),
    /NODE_ENV must be one of/
  )
  assert.throws(
    () => withEnvironment({ DISABLE_RATE_LIMITS: 'maybe' }, loadEnv),
    /DISABLE_RATE_LIMITS must be one of/
  )
  assert.throws(
    () => withEnvironment({ JWT_SECRET: 'your-jwt-secret-that-must-be-replaced' }, loadEnv),
    /weak or looks like a placeholder/
  )
})

test('admin development vẫn hỗ trợ chứng chỉ SQL Server local', () => {
  const env = withEnvironment({
    NODE_ENV: 'development',
    ALLOWED_ORIGINS: 'http://localhost:3001',
    JWT_SECRET: strongSecret,
    DB_ENCRYPT: 'false',
    DB_TRUST_CERTIFICATE: 'true'
  }, loadEnv)
  assert.equal(env.isProduction, false)
  assert.equal(env.database.encrypt, false)
  assert.equal(env.database.trustServerCertificate, true)
})

test('admin payout processing requires the shared financial data key', () => {
  assert.equal(withEnvironment({}, loadEnv).financial.payoutsEnabled, false)
  assert.throws(
    () => withEnvironment({
      PAYOUTS_ENABLED: 'true',
      FINANCIAL_DATA_KEY: 'invalid'
    }, loadEnv),
    /FINANCIAL_DATA_KEY/
  )
  const env = withEnvironment({
    PAYOUTS_ENABLED: 'true',
    FINANCIAL_DATA_KEY: Buffer.alloc(32, 11).toString('base64')
  }, loadEnv)
  assert.equal(env.financial.payoutsEnabled, true)
})
