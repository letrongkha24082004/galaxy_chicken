const path = require('path')
const dotenv = require('dotenv')
const { decodeFinancialDataKey } = require('../../../common/financialData')

dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const allowedNodeEnvironments = new Set(['development', 'test', 'production'])
const trueValues = new Set(['1', 'true', 'yes', 'on'])
const falseValues = new Set(['0', 'false', 'no', 'off'])
const obviousSecretPattern = /(?:change|replace)[-_ ]?me|your[-_ ]?(?:jwt[-_ ]?)?secret|example|default|sample|password|jwt[-_ ]?secret/i

const asNumber = (name, fallback) => {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const value = Number(raw)
  if (!Number.isFinite(value)) throw new Error(`${name} phải là một số hợp lệ`)
  return value
}

const asBoolean = (name, fallback = false) => {
  const raw = process.env[name]
  if (raw === undefined || raw === '') return fallback
  const normalized = raw.trim().toLowerCase()
  if (trueValues.has(normalized)) return true
  if (falseValues.has(normalized)) return false
  throw new Error(`${name} must be one of: true, false, 1, 0, yes, no, on, off`)
}

const asList = (name, fallback = []) => {
  const raw = process.env[name]
  if (!raw) return fallback
  return raw.split(',').map((value) => value.trim()).filter(Boolean)
}

const asTrustProxy = (nodeEnv) => {
  const raw = String(process.env.TRUST_PROXY || 'false').trim().toLowerCase()
  if (falseValues.has(raw)) return false
  if (/^[1-9]\d*$/.test(raw)) return Number(raw)
  if (nodeEnv !== 'production' && trueValues.has(raw)) return true
  throw new Error('TRUST_PROXY phải là false hoặc số lượng proxy tin cậy')
}

const validateOrigins = (origins, isProduction) => origins.map((origin) => {
  let url
  try { url = new URL(origin) } catch { throw new Error(`ALLOWED_ORIGINS không hợp lệ: ${origin}`) }
  if (url.origin !== origin || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`ALLOWED_ORIGINS phải chứa origin đầy đủ, không có path: ${origin}`)
  }
  if (isProduction && url.protocol !== 'https:') {
    throw new Error(`ALLOWED_ORIGINS production phải dùng HTTPS: ${origin}`)
  }
  return origin
})

const requireValue = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Thiếu biến môi trường bắt buộc: ${name}`)
  return value
}

const validateNodeEnvironment = () => {
  const nodeEnv = (process.env.NODE_ENV || 'development').trim()
  if (!allowedNodeEnvironments.has(nodeEnv)) {
    throw new Error('NODE_ENV must be one of: development, test, production')
  }
  return nodeEnv
}

const hasRepeatedSequence = (value) => {
  for (let size = 1; size <= value.length / 2; size += 1) {
    if (
      value.length % size === 0 &&
      value === value.slice(0, size).repeat(value.length / size)
    ) return true
  }
  return false
}

const validateJwtSecret = (secret, isProduction) => {
  const minimumLength = isProduction ? 32 : 16
  const minimumUniqueCharacters = isProduction ? 12 : 8
  if (
    secret.length < minimumLength ||
    new Set(secret).size < minimumUniqueCharacters ||
    hasRepeatedSequence(secret) ||
    obviousSecretPattern.test(secret)
  ) {
    throw new Error(
      `JWT_SECRET is weak or looks like a placeholder; use at least ${minimumLength} random characters`
    )
  }
  return secret
}

const loadEnv = () => {
  const nodeEnv = validateNodeEnvironment()
  const isProduction = nodeEnv === 'production'
  const jwtSecret = validateJwtSecret(requireValue('JWT_SECRET'), isProduction)
  const databaseDriver = process.env.DB_DRIVER || 'tedious'
  if (!['tedious', 'msnodesqlv8'].includes(databaseDriver)) {
    throw new Error('DB_DRIVER chỉ hỗ trợ tedious hoặc msnodesqlv8')
  }
  if (isProduction && databaseDriver !== 'tedious') {
    throw new Error('Production requires DB_DRIVER=tedious so TLS can be enforced')
  }
  if (isProduction && !process.env.ALLOWED_ORIGINS?.trim()) {
    throw new Error('Production phải cấu hình ALLOWED_ORIGINS')
  }
  const allowedOrigins = validateOrigins(asList('ALLOWED_ORIGINS', [
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ]), isProduction)
  const encrypt = asBoolean('DB_ENCRYPT', isProduction)
  const trustServerCertificate = asBoolean('DB_TRUST_CERTIFICATE', !isProduction)
  const disableRateLimits = asBoolean('DISABLE_RATE_LIMITS', false)
  const allowDemoPayments = asBoolean('ALLOW_DEMO_PAYMENTS', !isProduction)
  const payoutsEnabled = asBoolean('PAYOUTS_ENABLED', false)
  const financialDataKey = String(process.env.FINANCIAL_DATA_KEY || '').trim()
  if (payoutsEnabled) {
    if (!financialDataKey) {
      throw new Error('FINANCIAL_DATA_KEY is required when payouts are enabled')
    }
    decodeFinancialDataKey(financialDataKey)
  }
  const realtimeMode = String(
    process.env.REALTIME_MODE || (process.env.REDIS_URL ? 'redis' : 'single')
  ).trim().toLowerCase()
  if (!['single', 'redis'].includes(realtimeMode)) {
    throw new Error('REALTIME_MODE must be one of: single, redis')
  }
  const redisUrl = String(process.env.REDIS_URL || '').trim()
  if (realtimeMode === 'redis') {
    let parsedRedisUrl
    try {
      parsedRedisUrl = new URL(redisUrl)
    } catch {
      throw new Error('REDIS_URL must be a valid redis:// or rediss:// URL')
    }
    if (!['redis:', 'rediss:'].includes(parsedRedisUrl.protocol)) {
      throw new Error('REDIS_URL must be a valid redis:// or rediss:// URL')
    }
    if (isProduction && parsedRedisUrl.protocol !== 'rediss:') {
      throw new Error('Production Redis connections must use rediss://')
    }
  }
  if (isProduction && realtimeMode !== 'redis') {
    throw new Error('Production requires REALTIME_MODE=redis for cross-instance delivery')
  }
  if (isProduction && !encrypt) {
    throw new Error('Production requires DB_ENCRYPT=true')
  }
  if (isProduction && trustServerCertificate) {
    throw new Error('Production requires DB_TRUST_CERTIFICATE=false')
  }
  if (isProduction && allowDemoPayments) {
    throw new Error('Production requires ALLOW_DEMO_PAYMENTS=false')
  }

  return Object.freeze({
    nodeEnv,
    isProduction,
    port: asNumber('PORT', 5000),
    trustProxy: asTrustProxy(nodeEnv),
    allowedOrigins,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    allowDemoPayments,
    disableRateLimits: !isProduction && disableRateLimits,
    realtime: Object.freeze({
      mode: realtimeMode,
      redisUrl
    }),
    financial: Object.freeze({
      payoutsEnabled,
      dataKey: financialDataKey
    }),
    database: Object.freeze({
      driver: databaseDriver,
      server: requireValue('DB_SERVER'),
      database: requireValue('DB_DATABASE'),
      user: requireValue('DB_USER'),
      password: requireValue('DB_PASSWORD'),
      port: asNumber('DB_PORT', 1433),
      instanceName: process.env.DB_INSTANCE || undefined,
      encrypt,
      trustServerCertificate,
      poolMax: asNumber('DB_POOL_MAX', 20),
      poolMin: asNumber('DB_POOL_MIN', 0)
    }),
    email: Object.freeze({
      user: (process.env.EMAIL_USER || '').trim().toLowerCase(),
      password: (process.env.EMAIL_PASS || '').replace(/\s+/g, ''),
      fromName: (process.env.EMAIL_FROM_NAME || 'Galaxy Chicken').trim(),
      connectionTimeoutMs: asNumber('EMAIL_CONNECTION_TIMEOUT_MS', 10000),
      socketTimeoutMs: asNumber('EMAIL_SOCKET_TIMEOUT_MS', 15000)
    }),
    integrations: Object.freeze({
      openWeatherApiKey: process.env.OPENWEATHER_API_KEY || '',
      geminiApiKey: process.env.GEMINI_API_KEY || ''
    })
  })
}

let cached
const getEnv = () => {
  if (!cached) cached = loadEnv()
  return cached
}

module.exports = { getEnv, loadEnv }
