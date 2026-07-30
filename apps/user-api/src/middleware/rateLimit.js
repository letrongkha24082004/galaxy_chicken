const { getEnv } = require('../config/env')
const { consumeRedisRateLimit } = require('../services/redisRateLimit')

const rateLimitConfig = {
  login: { windowMs: 15 * 60 * 1000, max: 5 },
  register: { windowMs: 60 * 60 * 1000, max: 3 },
  forgotPassword: { windowMs: 60 * 60 * 1000, max: 3 },
  otp: { windowMs: 15 * 60 * 1000, max: 10 },
  createPost: { windowMs: 60 * 60 * 1000, max: 30 },
  createComment: { windowMs: 60 * 1000, max: 60 },
  createReaction: { windowMs: 60 * 1000, max: 100 },
  friendRequest: { windowMs: 24 * 60 * 60 * 1000, max: 50 },
  follow: { windowMs: 24 * 60 * 60 * 1000, max: 100 },
  block: { windowMs: 24 * 60 * 60 * 1000, max: 20 },
  sendMessage: { windowMs: 60 * 1000, max: 100 },
  createConversation: { windowMs: 60 * 60 * 1000, max: 20 },
  uploadAvatar: { windowMs: 60 * 60 * 1000, max: 5 },
  uploadMedia: { windowMs: 60 * 60 * 1000, max: 50 },
  createStory: { windowMs: 24 * 60 * 60 * 1000, max: 50 },
  createVideo: { windowMs: 24 * 60 * 60 * 1000, max: 20 },
  financial: { windowMs: 10 * 60 * 1000, max: 30 },
  search: { windowMs: 60 * 1000, max: 30 },
  report: { windowMs: 24 * 60 * 60 * 1000, max: 10 },
  global: { windowMs: 60 * 1000, max: 1000 }
}

const localCounts = new Map()
const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, value] of localCounts.entries()) {
    if (value.resetAt <= now) localCounts.delete(key)
  }
}, 5 * 60 * 1000)
cleanupTimer.unref()

const consumeLocal = (key, config) => {
  const now = Date.now()
  let value = localCounts.get(key)
  if (!value || value.resetAt <= now) {
    value = { count: 0, resetAt: now + config.windowMs }
  }
  value.count += 1
  localCounts.set(key, value)
  return value
}

const consumeDistributed = (rawKey, config) => (
  consumeRedisRateLimit(rawKey, config.windowMs)
)

const applyHeadersAndContinue = (res, next, type, config, value) => {
  const remaining = Math.max(0, config.max - value.count)
  res.set({
    'X-RateLimit-Limit': config.max,
    'X-RateLimit-Remaining': remaining,
    'X-RateLimit-Reset': Math.ceil(value.resetAt / 1000)
  })
  if (value.count <= config.max) return next()
  const retryAfter = Math.max(1, Math.ceil((value.resetAt - Date.now()) / 1000))
  res.set('Retry-After', retryAfter)
  return res.status(429).json({
    success: false,
    message: 'Quá nhiều yêu cầu, vui lòng thử lại sau',
    type,
    retryAfter
  })
}

const createRateLimiter = (type) => {
  const config = rateLimitConfig[type] || rateLimitConfig.global
  return async (req, res, next) => {
    const env = getEnv()
    if (env.disableRateLimits) return next()
    const identifier = req.userId || req.user?.userId || req.ip
    const key = `${type}:${identifier}`
    try {
      const value = env.isProduction
        ? await consumeDistributed(key, config)
        : consumeLocal(key, config)
      return applyHeadersAndContinue(res, next, type, config, value)
    } catch (error) {
      return next(error)
    }
  }
}

const globalRateLimiter = createRateLimiter('global')
const createMutationRateLimiter = (type) => {
  const limiter = createRateLimiter(type)
  return (req, res, next) => (
    ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)
      ? limiter(req, res, next)
      : next()
  )
}

module.exports = {
  createRateLimiter,
  createMutationRateLimiter,
  globalRateLimiter,
  rateLimitConfig
}
