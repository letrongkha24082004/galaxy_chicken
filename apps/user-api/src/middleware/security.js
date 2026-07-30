const { getEnv } = require('../config/env')

const isPrivateDevelopmentHost = (hostname) => {
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
    return true
  }
  const parts = hostname.split('.').map(Number)
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false
  }
  return (
    parts[0] === 10 ||
    (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
    (parts[0] === 192 && parts[1] === 168)
  )
}

const isAllowedOrigin = (origin) => {
  if (!origin) return true
  const env = getEnv()
  if (env.allowedOrigins.includes(origin)) return true
  if (env.isProduction) return false

  try {
    const url = new URL(origin)
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.port === '3000' &&
      isPrivateDevelopmentHost(url.hostname)
    )
  } catch {
    return false
  }
}

const securityHeaders = (req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(self)')
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
  res.removeHeader('X-Powered-By')

  if (getEnv().isProduction) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
  next()
}

const corsOptions = {
  origin(origin, callback) {
    if (isAllowedOrigin(origin)) return callback(null, true)
    const error = new Error('Origin không được phép')
    error.statusCode = 403
    return callback(error)
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Idempotency-Key',
    'X-Requested-With',
    'X-Request-Id'
  ],
  exposedHeaders: [
    'Retry-After',
    'X-RateLimit-Limit',
    'X-RateLimit-Remaining',
    'X-RateLimit-Reset',
    'X-Request-Id'
  ],
  maxAge: 86400
}

const requestLogger = (req, res, next) => {
  const startedAt = Date.now()
  res.on('finish', () => {
    const log = {
      method: req.method,
      path: req.originalUrl,
      status: res.statusCode,
      durationMs: Date.now() - startedAt,
      userId: req.userId || null,
      requestId: req.requestId
    }
    if (res.statusCode >= 500) console.error('Request failed', log)
    else if (!getEnv().isProduction && res.statusCode >= 400) console.warn('Request rejected', log)
  })
  next()
}

const requestId = (req, res, next) => {
  const id = req.get('X-Request-Id') || require('crypto').randomUUID()
  req.requestId = id
  res.setHeader('X-Request-Id', id)
  next()
}

const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor'])
const containsForbiddenKey = (value) => {
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([key, child]) => (
    forbiddenKeys.has(key) || containsForbiddenKey(child)
  ))
}

const suspiciousActivityDetector = (req, res, next) => {
  if (
    containsForbiddenKey(req.body) ||
    containsForbiddenKey(req.query) ||
    containsForbiddenKey(req.params)
  ) {
    return res.status(400).json({
      success: false,
      message: 'Yêu cầu không hợp lệ'
    })
  }
  next()
}

const ipBlacklist = new Map()
const checkBlacklist = (req, res, next) => {
  const expiresAt = ipBlacklist.get(req.ip)
  if (expiresAt && expiresAt > Date.now()) {
    return res.status(403).json({ success: false, message: 'Yêu cầu bị từ chối' })
  }
  if (expiresAt) ipBlacklist.delete(req.ip)
  next()
}

const recordFailedAttempt = (ip) => {
  if (!ip) return
  ipBlacklist.set(ip, Date.now() + 15 * 60 * 1000)
}

module.exports = {
  securityHeaders,
  corsOptions,
  isAllowedOrigin,
  requestLogger,
  requestId,
  suspiciousActivityDetector,
  checkBlacklist,
  recordFailedAttempt
}
