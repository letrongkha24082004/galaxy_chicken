const path = require('path')
const dotenv = require('dotenv')
const { decodeFinancialDataKey } = require('../../../common/financialData')

dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const allowedNodeEnvironments = new Set(['development', 'test', 'production'])
const trueValues = new Set(['1', 'true', 'yes', 'on'])
const falseValues = new Set(['0', 'false', 'no', 'off'])
const obviousSecretPattern = /(?:change|replace)[-_ ]?me|your[-_ ]?(?:jwt[-_ ]?)?secret|example|default|sample|password|jwt[-_ ]?secret/i

const numberValue = (name, fallback) => {
  if (!process.env[name]) return fallback
  const value = Number(process.env[name])
  if (!Number.isFinite(value)) throw new Error(`${name} phải là một số hợp lệ`)
  return value
}

const booleanValue = (name, fallback = false) => {
  if (!process.env[name]) return fallback
  const normalized = process.env[name].trim().toLowerCase()
  if (trueValues.has(normalized)) return true
  if (falseValues.has(normalized)) return false
  throw new Error(`${name} must be one of: true, false, 1, 0, yes, no, on, off`)
}

const required = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Thiếu biến môi trường bắt buộc: ${name}`)
  return value
}

const trustProxyValue = (nodeEnv) => {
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
  const jwtSecret = validateJwtSecret(required('JWT_SECRET'), isProduction)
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
  const allowedOrigins = validateOrigins(
    (process.env.ALLOWED_ORIGINS || 'http://localhost:3001,http://127.0.0.1:3001')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    isProduction
  )
  const encrypt = booleanValue('DB_ENCRYPT', isProduction)
  const trustServerCertificate = booleanValue('DB_TRUST_CERTIFICATE', !isProduction)
  const disableRateLimits = booleanValue('DISABLE_RATE_LIMITS', false)
  const payoutsEnabled = booleanValue('PAYOUTS_ENABLED', false)
  const financialDataKey = String(process.env.FINANCIAL_DATA_KEY || '').trim()
  if (payoutsEnabled) {
    if (!financialDataKey) {
      throw new Error('FINANCIAL_DATA_KEY is required when payouts are enabled')
    }
    decodeFinancialDataKey(financialDataKey)
  }
  if (isProduction && !encrypt) {
    throw new Error('Production requires DB_ENCRYPT=true')
  }
  if (isProduction && trustServerCertificate) {
    throw new Error('Production requires DB_TRUST_CERTIFICATE=false')
  }
  return Object.freeze({
    nodeEnv,
    isProduction,
    port: numberValue('PORT', 5001),
    trustProxy: trustProxyValue(nodeEnv),
    allowedOrigins,
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
    disableRateLimits: !isProduction && disableRateLimits,
    financial: Object.freeze({
      payoutsEnabled,
      dataKey: financialDataKey
    }),
    database: Object.freeze({
      driver: databaseDriver,
      server: required('DB_SERVER'),
      database: required('DB_DATABASE'),
      user: required('DB_USER'),
      password: required('DB_PASSWORD'),
      port: numberValue('DB_PORT', 1433),
      instanceName: process.env.DB_INSTANCE || undefined,
      encrypt,
      trustServerCertificate
    })
  })
}

let cached
const getEnv = () => {
  if (!cached) cached = loadEnv()
  return cached
}

module.exports = { getEnv, loadEnv }
