const crypto = require('crypto')
const express = require('express')
const cors = require('cors')
const { getEnv } = require('./config/env')
const { getConnection } = require('./config/database')
const { verifyDatabaseSchema } = require('./services/readiness')

const routeDefinitions = [
  ['/api/admin/auth', require('./routes/auth')],
  ['/api/admin/dashboard', require('./routes/dashboard')],
  ['/api/admin/users', require('./routes/users')],
  ['/api/admin/posts', require('./routes/posts')],
  ['/api/admin/reports', require('./routes/reports')],
  ['/api/admin/settings', require('./routes/settings')],
  ['/api/admin/finance', require('./routes/finance')],
  ['/api/admin/ads', require('./routes/ads')],
  ['/api/admin/media', require('./routes/media')]
]

function createApp() {
  const app = express()
  const env = getEnv()
  const readinessCache = {
    expiresAt: 0,
    pending: null,
    result: null
  }

  app.set('trust proxy', env.trustProxy)
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    req.id = req.get('x-request-id') || crypto.randomUUID()
    res.setHeader('x-request-id', req.id)
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('referrer-policy', 'no-referrer')
    res.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()')
    res.setHeader('content-security-policy', "default-src 'none'; frame-ancestors 'none'; base-uri 'none'")
    if (env.isProduction) {
      res.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains')
    }
    next()
  })
  app.use(cors({
    origin(origin, callback) {
      if (!origin || env.allowedOrigins.includes(origin)) return callback(null, true)
      return callback(new Error('Origin không được phép'))
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-ID', 'Idempotency-Key'],
    exposedHeaders: ['X-Request-ID']
  }))

  app.get('/health/live', (req, res) => {
    res.json({ status: 'ok', service: 'admin-api' })
  })

  const checkReadiness = async (requestId) => {
    const now = Date.now()
    if (readinessCache.result && readinessCache.expiresAt > now) {
      return readinessCache.result
    }
    if (readinessCache.pending) return readinessCache.pending

    readinessCache.pending = (async () => {
    const checks = {
      database: 'pending',
      schema: 'pending'
    }
    try {
      const pool = await getConnection()
      checks.database = 'ready'
      await verifyDatabaseSchema(pool, {
        requirePayoutProtection: env.financial.payoutsEnabled
      })
      checks.schema = 'ready'
      return {
        statusCode: 200,
        body: {
          status: 'ok',
          service: 'admin-api',
          ...checks,
          timestamp: new Date().toISOString()
        }
      }
    } catch (error) {
      const component = ['database', 'schema'].includes(error.component)
        ? error.component
        : 'database'
      checks[component] = 'unavailable'
      for (const [name, value] of Object.entries(checks)) {
        if (value === 'pending') checks[name] = 'not_checked'
      }
      console.error(`[${requestId}] Admin API readiness failed:`, error.message)
      return {
        statusCode: 503,
        body: {
          status: 'degraded',
          service: 'admin-api',
          ...checks,
          timestamp: new Date().toISOString()
        }
      }
    }
    })()

    try {
      const result = await readinessCache.pending
      readinessCache.result = result
      readinessCache.expiresAt = Date.now() + 5000
      return result
    } finally {
      readinessCache.pending = null
    }
  }

  const readinessHandler = async (req, res) => {
    const result = await checkReadiness(req.id)
    res.setHeader('Cache-Control', 'no-store')
    res.status(result.statusCode).json(result.body)
  }
  app.get('/health', readinessHandler)
  app.get('/health/ready', readinessHandler)

  app.use(express.json({ limit: '2mb' }))
  app.use(express.urlencoded({ extended: false, limit: '2mb' }))

  for (const [pathPrefix, router] of routeDefinitions) {
    app.use(pathPrefix, router)
  }

  app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Không tìm thấy endpoint' })
  })

  app.use((error, req, res, next) => {
    void next
    console.error(`[${req.id}] Admin API Error:`, error)
    res.status(error.statusCode || 500).json({
      success: false,
      message: env.isProduction ? 'Lỗi máy chủ' : error.message,
      requestId: req.id
    })
  })

  return app
}

module.exports = { createApp }
