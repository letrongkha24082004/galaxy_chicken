const { Server } = require('socket.io')
const jwt = require('jsonwebtoken')
const { getConnection, sql } = require('../config/database')
const { getEnv } = require('../config/env')
const { readSessionToken } = require('../security/sessionCookie')
const { isAllowedOrigin } = require('../middleware/security')
const { configureRealtimeInfrastructure } = require('./infrastructure')

const roomForUser = (userId) => `user:${userId}`

async function createRealtimeServer(httpServer) {
  const env = getEnv()
  const onlineUsers = new Map()
  const userSockets = new Map()

  const io = new Server(httpServer, {
    cors: {
      origin(origin, callback) {
        if (isAllowedOrigin(origin)) return callback(null, true)
        return callback(new Error('Origin không được phép'))
      },
      methods: ['GET', 'POST'],
      credentials: true
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 60000,
    pingInterval: 25000,
    upgradeTimeout: 30000,
    maxHttpBufferSize: 1024 * 1024,
    path: '/socket.io/'
  })
  const infrastructure = await configureRealtimeInfrastructure(io, env.realtime)

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || readSessionToken(socket.request)
      const decoded = jwt.verify(token, env.jwtSecret)
      const userId = Number(decoded.userId)
      if (!Number.isInteger(userId) || userId < 1) {
        return next(new Error('unauthorized'))
      }
      const pool = await getConnection()
      const result = await pool.request()
        .input('userId', sql.Int, userId)
        .query(`
          SELECT UserId, TokenVersion
          FROM Users
          WHERE UserId = @userId AND IsActive = 1
        `)
      const user = result.recordset[0]
      if (!user || Number(decoded.tokenVersion || 0) !== Number(user.TokenVersion || 0)) {
        return next(new Error('unauthorized'))
      }
      socket.data.userId = userId
      socket.data.tokenVersion = Number(user.TokenVersion || 0)
      socket.data.lastAuthCheck = Date.now()
      socket.data.eventLimits = new Map()
      return next()
    } catch {
      return next(new Error('unauthorized'))
    }
  })

  const deliver = (userId, eventName, payload) => {
    const numericUserId = Number(userId)
    if (!Number.isInteger(numericUserId) || numericUserId <= 0) return
    io.to(roomForUser(numericUserId)).emit(eventName, payload)
  }

  const allowEvent = (socket, type, windowMs, max) => {
    const now = Date.now()
    let current = socket.data.eventLimits.get(type)
    if (!current || current.resetAt <= now) {
      current = { count: 0, resetAt: now + windowMs }
    }
    current.count += 1
    socket.data.eventLimits.set(type, current)
    if (current.count <= max) return true
    socket.emit('rate_limited', {
      event: type,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000))
    })
    return false
  }

  const deliverToConversation = async (conversationId, senderId, eventName, payload) => {
    const id = Number(conversationId)
    if (!Number.isInteger(id) || id <= 0) return false
    try {
      const pool = await getConnection()
      const participants = await pool.request()
        .input('conversationId', sql.Int, id)
        .input('senderId', sql.Int, senderId)
        .query(`
          SELECT UserId
          FROM ConversationParticipants
          WHERE ConversationId = @conversationId AND LeftAt IS NULL
            AND EXISTS (
              SELECT 1 FROM ConversationParticipants
              WHERE ConversationId = @conversationId
                AND UserId = @senderId
                AND LeftAt IS NULL
            )
        `)
      if (!participants.recordset.some((participant) => participant.UserId === senderId)) {
        return false
      }
      for (const participant of participants.recordset) {
        if (participant.UserId !== senderId) {
          deliver(participant.UserId, eventName, payload)
        }
      }
      return true
    } catch (error) {
      console.error(`Unable to deliver ${eventName}:`, error.message)
      return false
    }
  }

  const getCallPeer = async (callerId, receiverId) => {
    if (
      !Number.isInteger(receiverId) ||
      receiverId <= 0 ||
      receiverId === callerId
    ) {
      return null
    }
    const pool = await getConnection()
    const result = await pool.request()
      .input('callerId', sql.Int, callerId)
      .input('receiverId', sql.Int, receiverId)
      .query(`
        SELECT receiver.UserId, caller.FullName AS CallerName, caller.Avatar AS CallerAvatar
        FROM Users receiver
        CROSS JOIN Users caller
        WHERE receiver.UserId = @receiverId
          AND receiver.IsActive = 1
          AND caller.UserId = @callerId
          AND caller.IsActive = 1
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @callerId AND blocked.BlockedUserId = @receiverId)
              OR
              (blocked.UserId = @receiverId AND blocked.BlockedUserId = @callerId)
          )
          AND (
            EXISTS (
              SELECT 1 FROM Friendships friendship
              WHERE friendship.Status = 'accepted'
                AND (
                  (friendship.RequesterId = @callerId AND friendship.AddresseeId = @receiverId)
                  OR
                  (friendship.RequesterId = @receiverId AND friendship.AddresseeId = @callerId)
                )
            )
            OR EXISTS (
              SELECT 1
              FROM Conversations conversation
              INNER JOIN ConversationParticipants callerParticipant
                ON callerParticipant.ConversationId = conversation.ConversationId
               AND callerParticipant.UserId = @callerId
               AND callerParticipant.LeftAt IS NULL
              INNER JOIN ConversationParticipants receiverParticipant
                ON receiverParticipant.ConversationId = conversation.ConversationId
               AND receiverParticipant.UserId = @receiverId
               AND receiverParticipant.LeftAt IS NULL
              WHERE ISNULL(conversation.ConversationType, 'private') = 'private'
            )
          )
      `)
    return result.recordset[0] || null
  }

  const broadcastStatus = async (userId, online) => {
    try {
      const pool = await getConnection()
      const audience = await pool.request()
        .input('userId', sql.Int, userId)
        .query(`
          SELECT DISTINCT Audience.UserId
          FROM (
            SELECT CASE
              WHEN RequesterId = @userId THEN AddresseeId
              ELSE RequesterId
            END AS UserId
            FROM Friendships
            WHERE Status = 'accepted'
              AND (RequesterId = @userId OR AddresseeId = @userId)

            UNION

            SELECT participant.UserId
            FROM ConversationParticipants selfParticipant
            INNER JOIN ConversationParticipants participant
              ON participant.ConversationId = selfParticipant.ConversationId
             AND participant.LeftAt IS NULL
             AND participant.UserId <> @userId
            WHERE selfParticipant.UserId = @userId
              AND selfParticipant.LeftAt IS NULL
          ) Audience
          WHERE ISNULL((
            SELECT ShowOnlineStatus FROM UserSettings WHERE UserId = @userId
          ), 1) = 1
            AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = Audience.UserId)
              OR
              (blocked.UserId = Audience.UserId AND blocked.BlockedUserId = @userId)
          )
        `)
      for (const row of audience.recordset) {
        deliver(row.UserId, 'user_status', { userId, online })
      }
    } catch (error) {
      console.error('Unable to broadcast user status:', error.message)
    }
  }

  const activeCallFor = (firstUserId, secondUserId) => (
    infrastructure.callStore.get(firstUserId, secondUserId)
  )

  const hasConnectedSocket = async (userId) => {
    const sockets = await io.in(roomForUser(userId)).fetchSockets()
    return sockets.length > 0
  }

  io.on('connection', async (socket) => {
    const userId = socket.data.userId
    socket.data.pendingCalls = new Map()
    socket.join(roomForUser(userId))
    onlineUsers.set(socket.id, userId)
    if (!userSockets.has(userId)) userSockets.set(userId, new Set())
    userSockets.get(userId).add(socket.id)

    try {
      const pool = await getConnection()
      await pool.request()
        .input('userId', sql.Int, userId)
        .query('UPDATE Users SET IsOnline = 1, LastSeen = GETDATE() WHERE UserId = @userId')
    } catch (error) {
      console.error('Unable to update online status:', error.message)
    }
    void broadcastStatus(userId, true)

    socket.use(async (packet, next) => {
      if (Date.now() - socket.data.lastAuthCheck < 30000) return next()
      try {
        const pool = await getConnection()
        const result = await pool.request()
          .input('userId', sql.Int, userId)
          .query('SELECT TokenVersion FROM Users WHERE UserId = @userId AND IsActive = 1')
        const user = result.recordset[0]
        if (!user || Number(user.TokenVersion || 0) !== socket.data.tokenVersion) {
          socket.disconnect(true)
          return
        }
        socket.data.lastAuthCheck = Date.now()
        next()
      } catch {
        next(new Error('authorization check failed'))
      }
    })

    socket.on('user_online', () => {
      socket.emit('user_status', { userId, online: true })
    })

    socket.on('typing_start', (data = {}) => {
      if (!allowEvent(socket, 'typing', 10000, 30)) return
      void deliverToConversation(data.conversationId, userId, 'user_typing', {
        conversationId: Number(data.conversationId),
        userId
      })
    })

    socket.on('typing_stop', (data = {}) => {
      if (!allowEvent(socket, 'typing', 10000, 30)) return
      void deliverToConversation(data.conversationId, userId, 'user_stop_typing', {
        conversationId: Number(data.conversationId),
        userId
      })
    })

    socket.on('call_user', async (data = {}) => {
      if (!allowEvent(socket, 'call', 60000, 10)) return
      const receiverId = Number(data.receiverId)
      const setupCall = (async () => {
        const peer = await getCallPeer(userId, receiverId)
        if (!peer) return { ok: false, reason: 'not_allowed' }
        if (!await hasConnectedSocket(receiverId)) {
          return { ok: false, reason: 'user_offline' }
        }
        await infrastructure.callStore.set({
          callerId: userId,
          receiverId,
          createdAt: Date.now()
        })
        deliver(receiverId, 'incoming_call', {
          callerId: userId,
          callerName: peer.CallerName,
          callerAvatar: peer.CallerAvatar,
          callType: data.callType === 'audio' ? 'audio' : 'video',
          signal: data.signal,
          channel: String(data.channel || '').slice(0, 100)
        })
        return { ok: true }
      })()
      socket.data.pendingCalls.set(receiverId, setupCall)
      try {
        const result = await setupCall
        if (!result.ok) socket.emit('call_failed', { reason: result.reason })
      } catch (error) {
        console.error('Unable to authorize call:', error.message)
        socket.emit('call_failed', { reason: 'authorization_failed' })
      } finally {
        if (socket.data.pendingCalls.get(receiverId) === setupCall) {
          socket.data.pendingCalls.delete(receiverId)
        }
      }
    })

    socket.on('answer_call', async (data = {}) => {
      if (!allowEvent(socket, 'call_signal', 10000, 100)) return
      const callerId = Number(data.callerId)
      try {
        const call = await activeCallFor(userId, callerId)
        if (!call || call.receiverId !== userId) return
        deliver(callerId, 'call_answered', { signal: data.signal, answerId: userId })
      } catch (error) {
        console.error('Unable to answer call:', error.message)
      }
    })

    socket.on('reject_call', async (data = {}) => {
      const callerId = Number(data.callerId)
      try {
        const call = await activeCallFor(userId, callerId)
        if (!call || call.receiverId !== userId) return
        await infrastructure.callStore.delete(userId, callerId)
        deliver(callerId, 'call_rejected', { reason: 'rejected' })
      } catch (error) {
        console.error('Unable to reject call:', error.message)
      }
    })

    socket.on('end_call', async (data = {}) => {
      const peerId = Number(data.userId)
      try {
        if (!await activeCallFor(userId, peerId)) return
        await infrastructure.callStore.delete(userId, peerId)
        deliver(peerId, 'call_ended', { endedBy: userId })
      } catch (error) {
        console.error('Unable to end call:', error.message)
      }
    })

    socket.on('ice_candidate', async (data = {}) => {
      if (!allowEvent(socket, 'call_signal', 10000, 100)) return
      const receiverId = Number(data.receiverId)
      try {
        const pendingCall = socket.data.pendingCalls.get(receiverId)
        if (pendingCall) {
          const result = await pendingCall
          if (!result.ok) return
        }
        if (!await activeCallFor(userId, receiverId)) return
        deliver(receiverId, 'ice_candidate', {
          candidate: data.candidate,
          senderId: userId
        })
      } catch (error) {
        console.error('Unable to relay ICE candidate:', error.message)
      }
    })

    socket.on('disconnect', async () => {
      onlineUsers.delete(socket.id)
      const sockets = userSockets.get(userId)
      sockets?.delete(socket.id)
      if (!sockets?.size) userSockets.delete(userId)
      try {
        if (await hasConnectedSocket(userId)) return
      } catch (error) {
        console.error('Unable to verify clustered presence:', error.message)
        return
      }

      try {
        const peerIds = await infrastructure.callStore.deleteForUser(userId)
        for (const peerId of peerIds) {
          deliver(peerId, 'call_ended', { endedBy: userId })
        }
      } catch (error) {
        console.error('Unable to clean up calls:', error.message)
      }
      try {
        const pool = await getConnection()
        await pool.request()
          .input('userId', sql.Int, userId)
          .query('UPDATE Users SET IsOnline = 0, LastSeen = GETDATE() WHERE UserId = @userId')
      } catch (error) {
        console.error('Unable to update offline status:', error.message)
      }
      void broadcastStatus(userId, false)
    })
  })

  return {
    io,
    userSockets,
    onlineUsers,
    mode: infrastructure.mode,
    isReady: infrastructure.isReady,
    closeInfrastructure: infrastructure.close
  }
}

module.exports = { createRealtimeServer, roomForUser }
