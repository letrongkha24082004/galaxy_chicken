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
  'ALLOW_DEMO_PAYMENTS',
  'DISABLE_RATE_LIMITS',
  'REALTIME_MODE',
  'REDIS_URL',
  'PAYOUTS_ENABLED',
  'FINANCIAL_DATA_KEY'
]

const withEnvironment = (values, callback) => {
  const previous = Object.fromEntries(managedKeys.map((key) => [key, process.env[key]]))
  try {
    for (const key of managedKeys) delete process.env[key]
    Object.assign(process.env, {
      NODE_ENV: 'production',
      ALLOWED_ORIGINS: 'https://app.example.com',
      JWT_SECRET: strongSecret,
      DB_SERVER: 'db.example.com',
      DB_DATABASE: 'GalaxyChicken',
      DB_USER: 'app',
      DB_PASSWORD: 'secret',
      DB_DRIVER: 'tedious',
      REALTIME_MODE: 'redis',
      REDIS_URL: 'rediss://redis.example.com:6380',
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

test('production yêu cầu origin HTTPS và số hop proxy rõ ràng', () => {
  assert.throws(
    () => withEnvironment({ ALLOWED_ORIGINS: 'http://app.example.com' }, loadEnv),
    /HTTPS/
  )
  assert.throws(
    () => withEnvironment({ TRUST_PROXY: 'true' }, loadEnv),
    /số lượng proxy/
  )
  const env = withEnvironment({ TRUST_PROXY: '1' }, loadEnv)
  assert.equal(env.trustProxy, 1)
})

test('kết nối database production có mặc định TLS an toàn', () => {
  const env = withEnvironment({}, loadEnv)
  assert.equal(env.database.encrypt, true)
  assert.equal(env.database.trustServerCertificate, false)
})

test('production từ chối cấu hình database hạ cấp TLS', () => {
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
  assert.throws(
    () => withEnvironment({ ALLOW_DEMO_PAYMENTS: 'true' }, loadEnv),
    /ALLOW_DEMO_PAYMENTS=false/
  )
})

test('NODE_ENV và boolean không hợp lệ bị từ chối', () => {
  assert.throws(
    () => withEnvironment({ NODE_ENV: 'staging' }, loadEnv),
    /NODE_ENV must be one of/
  )
  assert.throws(
    () => withEnvironment({ ALLOW_DEMO_PAYMENTS: 'sometimes' }, loadEnv),
    /ALLOW_DEMO_PAYMENTS must be one of/
  )
})

test('JWT secret yếu hoặc placeholder bị từ chối', () => {
  assert.throws(
    () => withEnvironment({ JWT_SECRET: 'change-me-change-me-change-me-change-me' }, loadEnv),
    /weak or looks like a placeholder/
  )
  assert.throws(
    () => withEnvironment({ JWT_SECRET: 'x'.repeat(64) }, loadEnv),
    /weak or looks like a placeholder/
  )
  assert.throws(
    () => withEnvironment({ JWT_SECRET: '0123456789abcdef'.repeat(2) }, loadEnv),
    /weak or looks like a placeholder/
  )
})

test('cấu hình development hiện tại vẫn hỗ trợ TLS local rõ ràng', () => {
  const env = withEnvironment({
    NODE_ENV: 'development',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    JWT_SECRET: strongSecret,
    DB_ENCRYPT: 'false',
    DB_TRUST_CERTIFICATE: 'true',
    REALTIME_MODE: 'single',
    REDIS_URL: ''
  }, loadEnv)
  assert.equal(env.isProduction, false)
  assert.equal(env.database.encrypt, false)
  assert.equal(env.database.trustServerCertificate, true)
})

test('production requires encrypted Redis-backed realtime delivery', () => {
  assert.throws(
    () => withEnvironment({ REALTIME_MODE: 'single', REDIS_URL: '' }, loadEnv),
    /REALTIME_MODE=redis/
  )
  assert.throws(
    () => withEnvironment({
      REALTIME_MODE: 'redis',
      REDIS_URL: 'redis:\/\/redis.example.com'
    }, loadEnv),
    /rediss:\/\//
  )
  assert.equal(withEnvironment({}, loadEnv).realtime.mode, 'redis')
})

test('payouts require an explicit 256-bit financial data key', () => {
  assert.equal(withEnvironment({}, loadEnv).financial.payoutsEnabled, false)
  assert.throws(
    () => withEnvironment({ PAYOUTS_ENABLED: 'true', FINANCIAL_DATA_KEY: '' }, loadEnv),
    /FINANCIAL_DATA_KEY/
  )
  const key = Buffer.alloc(32, 7).toString('base64')
  const env = withEnvironment({
    PAYOUTS_ENABLED: 'true',
    FINANCIAL_DATA_KEY: key
  }, loadEnv)
  assert.equal(env.financial.payoutsEnabled, true)
})
