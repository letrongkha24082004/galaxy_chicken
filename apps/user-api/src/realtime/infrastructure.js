const { createAdapter } = require('@socket.io/redis-adapter')
const { createClient } = require('redis')

const CALL_TTL_SECONDS = 2 * 60 * 60
const callKey = (firstUserId, secondUserId) => (
  [Number(firstUserId), Number(secondUserId)].sort((a, b) => a - b).join(':')
)

const createMemoryCallStore = () => {
  const calls = new Map()
  const get = async (firstUserId, secondUserId) => {
    const key = callKey(firstUserId, secondUserId)
    const call = calls.get(key)
    if (!call || Date.now() - call.createdAt > CALL_TTL_SECONDS * 1000) {
      calls.delete(key)
      return null
    }
    return call
  }
  return {
    async set(call) {
      calls.set(callKey(call.callerId, call.receiverId), call)
    },
    get,
    async delete(firstUserId, secondUserId) {
      calls.delete(callKey(firstUserId, secondUserId))
    },
    async deleteForUser(userId) {
      const peers = []
      for (const [key, call] of calls.entries()) {
        if (call.callerId === userId || call.receiverId === userId) {
          calls.delete(key)
          peers.push(call.callerId === userId ? call.receiverId : call.callerId)
        }
      }
      return peers
    }
  }
}

const createRedisCallStore = (client) => {
  const callRedisKey = (firstUserId, secondUserId) => (
    `gc:realtime:call:${callKey(firstUserId, secondUserId)}`
  )
  const userCallsKey = (userId) => `gc:realtime:user-calls:${Number(userId)}`

  const readByKey = async (key) => {
    const serialized = await client.get(key)
    if (!serialized) return null
    try {
      return JSON.parse(serialized)
    } catch {
      await client.del(key)
      return null
    }
  }

  return {
    async set(call) {
      const key = callRedisKey(call.callerId, call.receiverId)
      await client.multi()
        .set(key, JSON.stringify(call), { EX: CALL_TTL_SECONDS })
        .sAdd(userCallsKey(call.callerId), key)
        .expire(userCallsKey(call.callerId), CALL_TTL_SECONDS)
        .sAdd(userCallsKey(call.receiverId), key)
        .expire(userCallsKey(call.receiverId), CALL_TTL_SECONDS)
        .exec()
    },
    async get(firstUserId, secondUserId) {
      return readByKey(callRedisKey(firstUserId, secondUserId))
    },
    async delete(firstUserId, secondUserId) {
      const key = callRedisKey(firstUserId, secondUserId)
      const call = await readByKey(key)
      const transaction = client.multi().del(key)
      if (call) {
        transaction
          .sRem(userCallsKey(call.callerId), key)
          .sRem(userCallsKey(call.receiverId), key)
      }
      await transaction.exec()
    },
    async deleteForUser(userId) {
      const indexKey = userCallsKey(userId)
      const keys = await client.sMembers(indexKey)
      const entries = await Promise.all(keys.map(async (key) => ({
        key,
        call: await readByKey(key)
      })))
      const transaction = client.multi().del(indexKey)
      for (const { key, call } of entries) {
        transaction.del(key)
        if (call) {
          transaction
            .sRem(userCallsKey(call.callerId), key)
            .sRem(userCallsKey(call.receiverId), key)
        }
      }
      await transaction.exec()
      const calls = entries.map((entry) => entry.call).filter(Boolean)
      return [...new Set(calls.map((call) => (
        call.callerId === userId ? call.receiverId : call.callerId
      )))]
    }
  }
}

async function configureRealtimeInfrastructure(io, realtimeConfig) {
  if (realtimeConfig.mode !== 'redis') {
    return {
      mode: 'single',
      callStore: createMemoryCallStore(),
      isReady: () => true,
      close: async () => {}
    }
  }

  const publisher = createClient({ url: realtimeConfig.redisUrl })
  const subscriber = publisher.duplicate()
  const reportError = (clientName) => (error) => {
    console.error(`Realtime Redis ${clientName} error:`, error.message)
  }
  publisher.on('error', reportError('publisher'))
  subscriber.on('error', reportError('subscriber'))

  try {
    await Promise.all([publisher.connect(), subscriber.connect()])
    io.adapter(createAdapter(publisher, subscriber))
  } catch (error) {
    await Promise.allSettled([
      publisher.isOpen ? publisher.quit() : Promise.resolve(),
      subscriber.isOpen ? subscriber.quit() : Promise.resolve()
    ])
    throw error
  }

  return {
    mode: 'redis',
    callStore: createRedisCallStore(publisher),
    isReady: () => publisher.isReady && subscriber.isReady,
    close: async () => {
      await Promise.allSettled([
        subscriber.isOpen ? subscriber.quit() : Promise.resolve(),
        publisher.isOpen ? publisher.quit() : Promise.resolve()
      ])
    }
  }
}

module.exports = {
  CALL_TTL_SECONDS,
  callKey,
  configureRealtimeInfrastructure,
  createMemoryCallStore,
  createRedisCallStore
}
