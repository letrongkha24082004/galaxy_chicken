const express = require('express')
const cors = require('cors')
const path = require('path')
const { getEnv } = require('./config/env')
const {
  securityHeaders,
  corsOptions,
  requestLogger,
  requestId,
  suspiciousActivityDetector,
  checkBlacklist
} = require('./middleware/security')
const { globalRateLimiter } = require('./middleware/rateLimit')
const { errorHandler, notFoundHandler } = require('./middleware/errorHandler')
const { importantActivityTracker } = require('./middleware/activityTracker')
const authMiddleware = require('./middleware/auth')
const mediaAccess = require('./middleware/mediaAccess')
const { systemPolicy } = require('./middleware/systemPolicy')
const { getConnection } = require('./config/database')
const {
  verifyDatabaseSchema,
  verifyUploadStorage
} = require('./services/readiness')

const routeDefinitions = [
  ['/api/auth', require('./routes/auth')],
  ['/api/users', require('./routes/users')],
  ['/api/posts', require('./routes/posts'), importantActivityTracker],
  ['/api/friends', require('./routes/friends'), importantActivityTracker],
  ['/api/messages', require('./routes/messages'), importantActivityTracker],
  ['/api/notifications', require('./routes/notifications')],
  ['/api/upload', require('./routes/upload')],
  ['/api/videos', require('./routes/videos'), importantActivityTracker],
  ['/api/stories', require('./routes/stories'), importantActivityTracker],
  ['/api/search', require('./routes/search')],
  ['/api/reports', require('./routes/reports')],
  ['/api/wallet', require('./routes/wallet')],
  ['/api/premium', require('./routes/premium')],
  ['/api/boost', require('./routes/boost')],
  ['/api/ads', require('./routes/ads')],
  ['/api/integrations', require('./routes/integrations')],
  ['/api/settings', require('./routes/settings')]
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
  app.use(requestId)
  app.use(securityHeaders)
  app.use(cors(corsOptions))

  app.get('/health/live', (req, res) => {
    res.json({ status: 'ok', service: 'user-api' })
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
      schema: 'pending',
      uploads: 'pending',
      realtime: 'pending'
    }
    try {
      const pool = await getConnection()
      checks.database = 'ready'
      await verifyDatabaseSchema(pool, {
        requirePayoutProtection: env.financial.payoutsEnabled
      })
      checks.schema = 'ready'
      await verifyUploadStorage(path.resolve(__dirname, '../uploads'))
      checks.uploads = 'ready'
      const realtimeReady = app.get('realtimeReadiness')
      if (realtimeReady && !realtimeReady()) {
        const error = new Error('Realtime infrastructure is unavailable')
        error.component = 'realtime'
        throw error
      }
      checks.realtime = 'ready'
      return {
        statusCode: 200,
        body: {
          status: 'ok',
          service: 'user-api',
          ...checks,
          timestamp: new Date().toISOString()
        }
      }
    } catch (error) {
      const component = ['database', 'schema', 'uploads', 'realtime'].includes(error.component)
        ? error.component
        : 'database'
      checks[component] = 'unavailable'
      for (const [name, value] of Object.entries(checks)) {
        if (value === 'pending') checks[name] = 'not_checked'
      }
      console.error(`[${requestId}] User API readiness failed:`, error.message)
      return {
        statusCode: 503,
        body: {
          status: 'degraded',
          service: 'user-api',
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

  app.use(checkBlacklist)
  app.use(globalRateLimiter)
  app.use(express.json({ limit: '2mb' }))
  app.use(express.urlencoded({ extended: false, limit: '2mb' }))
  app.use(suspiciousActivityDetector)
  app.use(requestLogger)
  app.use('/api', systemPolicy)

  app.use('/uploads', authMiddleware, mediaAccess, express.static(path.resolve(__dirname, '../uploads'), {
    dotfiles: 'deny',
    fallthrough: false,
    maxAge: env.isProduction ? '5m' : 0,
    immutable: false
  }))

  app.get('/socket-status', authMiddleware, async (req, res, next) => {
    try {
      const io = app.get('io')
      const sockets = io ? await io.fetchSockets() : []
      res.json({
        status: 'ok',
        onlineUsers: new Set(sockets.map((socket) => socket.data.userId)).size,
        timestamp: new Date().toISOString()
      })
    } catch (error) {
      next(error)
    }
  })

  for (const [pathPrefix, router, middleware] of routeDefinitions) {
    if (middleware) app.use(pathPrefix, middleware, router)
    else app.use(pathPrefix, router)
  }

  app.use(notFoundHandler)
  app.use(errorHandler)
  return app
}

module.exports = { createApp }
