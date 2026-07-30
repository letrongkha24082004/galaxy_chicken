const crypto = require('crypto')
const { createClient } = require('redis')
const { getEnv } = require('../config/env')

let client
let connectPromise

const getClient = async () => {
  if (client?.isReady) return client
  if (!connectPromise) {
    const redisUrl = getEnv().realtime.redisUrl
    client = createClient({ url: redisUrl })
    client.on('error', (error) => {
      console.error('Rate-limit Redis error:', error.message)
    })
    connectPromise = client.connect()
      .then(() => client)
      .catch((error) => {
        connectPromise = undefined
        client = undefined
        throw error
      })
  }
  return connectPromise
}

const consumeRedisRateLimit = async (rawKey, windowMs) => {
  const redis = await getClient()
  const digest = crypto.createHash('sha256').update(rawKey).digest('hex')
  const key = `gc:rate-limit:${digest}`
  const result = await redis.eval(`
    local count = redis.call('INCR', KEYS[1])
    if count == 1 then
      redis.call('PEXPIRE', KEYS[1], ARGV[1])
    end
    local ttl = redis.call('PTTL', KEYS[1])
    return { count, ttl }
  `, {
    keys: [key],
    arguments: [String(windowMs)]
  })
  const count = Number(result[0])
  const ttl = Math.max(0, Number(result[1]))
  return {
    count,
    resetAt: Date.now() + ttl
  }
}

const closeRateLimitStore = async () => {
  const activeClient = client
  client = undefined
  connectPromise = undefined
  if (activeClient?.isOpen) await activeClient.quit()
}

module.exports = { closeRateLimitStore, consumeRedisRateLimit }
