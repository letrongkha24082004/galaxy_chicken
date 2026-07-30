import crypto from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const dotenv = require('dotenv')
const jwt = require('jsonwebtoken')
const { io } = require('socket.io-client')

const root = fileURLToPath(new URL('..', import.meta.url))
const userEnvPath = path.join(root, 'apps', 'user-api', '.env')
const adminEnvPath = path.join(root, 'apps', 'admin-api', '.env')
const requestTimeoutMs = positiveInteger(process.env.SMOKE_REQUEST_TIMEOUT_MS, 10000)
const socketTimeoutMs = positiveInteger(process.env.SMOKE_SOCKET_TIMEOUT_MS, 15000)
const runId = crypto.randomUUID()
const searchMarker = `gc-smoke-${runId}`

const results = {
  passed: [],
  skipped: [],
  failed: []
}

let userDatabase
let adminDatabase
let messageReadSnapshot
let searchCanRun = false
let syntheticMessageId
let socketUserSnapshots = []
let selectedUser
let selectedAdmin

function positiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function requiredValue(config, name, source) {
  const value = String(config[name] || '').trim()
  if (!value) throw new Error(`${source} is missing ${name}`)
  return value
}

function booleanValue(value, fallback) {
  if (value === undefined || value === '') return fallback
  const normalized = String(value).trim().toLowerCase()
  if (['true', '1', 'yes', 'on'].includes(normalized)) return true
  if (['false', '0', 'no', 'off'].includes(normalized)) return false
  throw new Error(`Invalid boolean value: ${value}`)
}

async function loadEnvironment(file, label) {
  try {
    return dotenv.parse(await readFile(file))
  } catch (error) {
    throw new Error(`Cannot read ${label} environment at ${path.relative(root, file)}: ${error.message}`)
  }
}

function normalizedServerName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/^tcp:/, '')
    .split('\\')[0]
    .split(',')[0]
}

function isLoopbackServer(value) {
  const normalized = normalizedServerName(value)
  return ['.', '(local)', 'localhost', '127.0.0.1', '::1', '[::1]'].includes(normalized) ||
    normalized.includes('(localdb)')
}

function isLoopbackUrl(value) {
  const url = new URL(value)
  return ['http:', 'https:'].includes(url.protocol) &&
    ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname)
}

function assertSafeEnvironment(config, label) {
  const nodeEnv = String(config.NODE_ENV || 'development').trim().toLowerCase()
  if (!['development', 'test'].includes(nodeEnv)) {
    throw new Error(`${label}: runtime smoke tests refuse NODE_ENV=${nodeEnv || '(empty)'}`)
  }

  const server = requiredValue(config, 'DB_SERVER', label)
  const database = requiredValue(config, 'DB_DATABASE', label)
  if (!isLoopbackServer(server)) {
    throw new Error(`${label}: runtime smoke tests only accept a loopback SQL Server`)
  }
  if (/(^|[_-])(prod|production|live|staging)([_-]|$)/i.test(database)) {
    throw new Error(`${label}: database name looks non-local; refusing to continue`)
  }
}

function createDatabase(config, label) {
  assertSafeEnvironment(config, label)
  const driver = String(config.DB_DRIVER || 'tedious').trim()
  if (!['tedious', 'msnodesqlv8'].includes(driver)) {
    throw new Error(`${label}: unsupported DB_DRIVER=${driver}`)
  }
  const sql = driver === 'msnodesqlv8'
    ? require('mssql/msnodesqlv8')
    : require('mssql')
  const instanceName = String(config.DB_INSTANCE || '').trim()
  const usesOdbc = driver === 'msnodesqlv8'
  const options = usesOdbc
    ? { trustedConnection: false }
    : {
        encrypt: booleanValue(config.DB_ENCRYPT, false),
        trustServerCertificate: booleanValue(config.DB_TRUST_CERTIFICATE, true),
        enableArithAbort: true
      }
  if (!usesOdbc && instanceName) options.instanceName = instanceName

  const connectionConfig = {
    server: usesOdbc && instanceName
      ? `${requiredValue(config, 'DB_SERVER', label)}\\${instanceName}`
      : requiredValue(config, 'DB_SERVER', label),
    database: requiredValue(config, 'DB_DATABASE', label),
    user: requiredValue(config, 'DB_USER', label),
    password: requiredValue(config, 'DB_PASSWORD', label),
    options,
    pool: { max: 4, min: 0, idleTimeoutMillis: 10000 },
    connectionTimeout: requestTimeoutMs,
    requestTimeout: requestTimeoutMs
  }
  if (!usesOdbc && !instanceName) {
    connectionConfig.port = positiveInteger(config.DB_PORT, 1433)
  }

  return {
    label,
    sql,
    pool: new sql.ConnectionPool(connectionConfig)
  }
}

function parseConfiguredId(name) {
  if (!process.env[name]) return null
  const value = Number(process.env[name])
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer`)
  }
  return value
}

function mintUserToken(user, secret) {
  return jwt.sign(
    {
      userId: Number(user.UserId),
      tokenVersion: Number(user.TokenVersion || 0)
    },
    secret,
    { expiresIn: '10m', issuer: 'galaxy-chicken-runtime-smoke' }
  )
}

function mintAdminToken(admin, secret) {
  return jwt.sign(
    {
      userId: Number(admin.UserId),
      adminId: Number(admin.AdminId),
      role: admin.Role,
      tokenVersion: Number(admin.TokenVersion || 0)
    },
    secret,
    { expiresIn: '10m', issuer: 'galaxy-chicken-runtime-smoke' }
  )
}

const schemas = {
  array: (body) => Array.isArray(body),
  object: (body) => body !== null && typeof body === 'object' && !Array.isArray(body),
  success: (body) => body?.success === true,
  objectWith: (...properties) => (body) => (
    body !== null &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    properties.every((property) => Object.hasOwn(body, property))
  ),
  successWith: (...properties) => (body) => (
    body?.success === true &&
    properties.every((property) => Object.hasOwn(body, property))
  )
}

function pass(name, details = '') {
  results.passed.push(name)
  console.log(`PASS  ${name}${details ? ` - ${details}` : ''}`)
}

function skip(name, reason) {
  results.skipped.push({ name, reason })
  console.log(`SKIP  ${name} - ${reason}`)
}

function fail(name, reason) {
  results.failed.push({ name, reason })
  console.error(`FAIL  ${name} - ${reason}`)
}

async function requestJson({
  name,
  baseUrl,
  endpoint,
  token,
  expectedStatuses = [200],
  validate = schemas.object,
  optionalStatuses = []
}) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
  timeout.unref()
  try {
    const headers = {
      accept: 'application/json',
      'x-request-id': `smoke-${runId}`
    }
    if (token) headers.authorization = `Bearer ${token}`
    const response = await fetch(new URL(endpoint, baseUrl), {
      headers,
      signal: controller.signal
    })
    const text = await response.text()
    let body
    try {
      body = text ? JSON.parse(text) : null
    } catch {
      fail(name, `HTTP ${response.status} did not return JSON`)
      return null
    }
    if (optionalStatuses.includes(response.status)) {
      skip(name, `optional dependency returned HTTP ${response.status}`)
      return body
    }
    if (!expectedStatuses.includes(response.status)) {
      fail(name, `unexpected HTTP ${response.status}`)
      return null
    }
    if (validate && !validate(body)) {
      fail(name, `HTTP ${response.status} response did not match the expected schema`)
      return null
    }
    pass(name, `HTTP ${response.status}`)
    return body
  } catch (error) {
    const reason = error.name === 'AbortError'
      ? `timed out after ${requestTimeoutMs}ms`
      : error.message
    fail(name, reason)
    return null
  } finally {
    clearTimeout(timeout)
  }
}

async function postJson({ name, baseUrl, endpoint, token, body, validate }) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), requestTimeoutMs)
  timeout.unref()
  try {
    const response = await fetch(new URL(endpoint, baseUrl), {
      method: 'POST',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        'x-request-id': `smoke-${runId}`
      },
      body: JSON.stringify(body),
      signal: controller.signal
    })
    const text = await response.text()
    let payload
    try {
      payload = text ? JSON.parse(text) : null
    } catch {
      fail(name, `HTTP ${response.status} did not return JSON`)
      return null
    }
    if (response.status !== 201) {
      fail(name, `unexpected HTTP ${response.status}`)
      return null
    }
    if (!validate(payload)) {
      fail(name, 'response did not match the expected schema')
      return null
    }
    return payload
  } catch (error) {
    fail(name, error.name === 'AbortError' ? 'request timed out' : error.message)
    return null
  } finally {
    clearTimeout(timeout)
  }
}

async function querySelectionData() {
  const pool = userDatabase.pool
  const sql = userDatabase.sql
  const preferredUserId = parseConfiguredId('SMOKE_USER_ID')
  const userResult = await pool.request()
    .input('preferredUserId', sql.Int, preferredUserId)
    .query(`
      SELECT TOP 1
        users.UserId, users.Username, users.FullName, users.TokenVersion,
        CASE WHEN wallet.WalletId IS NULL THEN 0 ELSE 1 END AS HasWallet
      FROM Users users
      LEFT JOIN Wallets wallet ON wallet.UserId = users.UserId
      WHERE users.IsActive = 1
        AND (@preferredUserId IS NULL OR users.UserId = @preferredUserId)
      ORDER BY
        CASE WHEN @preferredUserId IS NOT NULL THEN 0 ELSE 1 END,
        CASE WHEN wallet.WalletId IS NOT NULL THEN 0 ELSE 1 END,
        users.UserId
    `)
  selectedUser = userResult.recordset[0]
  if (!selectedUser) throw new Error('No active user is available for runtime smoke tests')

  const preferredAdminUserId = parseConfiguredId('SMOKE_ADMIN_USER_ID')
  const adminResult = await adminDatabase.pool.request()
    .input('preferredUserId', adminDatabase.sql.Int, preferredAdminUserId)
    .query(`
      SELECT TOP 1
        users.UserId, users.TokenVersion,
        admin.AdminId, admin.Role, admin.Permissions
      FROM AdminUsers admin
      INNER JOIN Users users ON users.UserId = admin.UserId
      WHERE users.IsActive = 1
        AND admin.IsActive = 1
        AND (@preferredUserId IS NULL OR users.UserId = @preferredUserId)
      ORDER BY
        CASE WHEN @preferredUserId IS NOT NULL THEN 0 ELSE 1 END,
        CASE WHEN admin.Role = 'super_admin' THEN 0 ELSE 1 END,
        admin.AdminId
    `)
  selectedAdmin = adminResult.recordset[0]
  if (!selectedAdmin) throw new Error('No active administrator is available for runtime smoke tests')

  const content = await pool.request()
    .input('userId', sql.Int, selectedUser.UserId)
    .query(`
      SELECT
        (SELECT TOP 1 PostId FROM Posts
         WHERE IsDeleted = 0 AND (UserId = @userId OR Privacy = 'public')
         ORDER BY PostId DESC) AS PostId,
        (SELECT TOP 1 PostId FROM Posts
         WHERE IsDeleted = 0 AND UserId = @userId
         ORDER BY PostId DESC) AS OwnedPostId,
        (SELECT TOP 1 StoryId FROM Stories
         WHERE IsDeleted = 0 AND UserId = @userId
         ORDER BY StoryId DESC) AS OwnedStoryId,
        (SELECT TOP 1 VideoId FROM Videos
         WHERE IsActive = 1
         ORDER BY VideoId DESC) AS VideoId,
        (SELECT TOP 1 CampaignId FROM AdCampaigns
         WHERE AdvertiserId = @userId
         ORDER BY CampaignId DESC) AS CampaignId,
        (SELECT COUNT(*) FROM SearchHistory WHERE UserId = @userId) AS SearchHistoryCount
    `)

  const conversation = await pool.request()
    .input('userId', sql.Int, selectedUser.UserId)
    .query(`
      SELECT TOP 1
        conversation.ConversationId,
        conversation.LastMessageId,
        conversation.LastMessageAt,
        conversation.UpdatedAt,
        sender.UserId AS SenderUserId,
        sender.TokenVersion AS SenderTokenVersion,
        receiver.UserId AS ReceiverUserId,
        receiver.TokenVersion AS ReceiverTokenVersion
      FROM Conversations conversation
      INNER JOIN ConversationParticipants senderParticipant
        ON senderParticipant.ConversationId = conversation.ConversationId
       AND senderParticipant.UserId = @userId
       AND senderParticipant.LeftAt IS NULL
      INNER JOIN Users sender
        ON sender.UserId = senderParticipant.UserId
       AND sender.IsActive = 1
      INNER JOIN ConversationParticipants receiverParticipant
        ON receiverParticipant.ConversationId = conversation.ConversationId
       AND receiverParticipant.UserId <> sender.UserId
       AND receiverParticipant.LeftAt IS NULL
      INNER JOIN Users receiver
        ON receiver.UserId = receiverParticipant.UserId
       AND receiver.IsActive = 1
      WHERE NOT EXISTS (
        SELECT 1
        FROM BlockedUsers blocked
        WHERE
          (blocked.UserId = sender.UserId AND blocked.BlockedUserId = receiver.UserId)
          OR
          (blocked.UserId = receiver.UserId AND blocked.BlockedUserId = sender.UserId)
      )
      ORDER BY conversation.ConversationId
    `)

  return {
    ...content.recordset[0],
    conversation: conversation.recordset[0] || null
  }
}

async function snapshotMessageReadState(conversationId, userId) {
  const result = await userDatabase.pool.request()
    .input('conversationId', userDatabase.sql.Int, conversationId)
    .input('userId', userDatabase.sql.Int, userId)
    .query(`
      SELECT participant.LastReadMessageId
      FROM ConversationParticipants participant
      WHERE participant.ConversationId = @conversationId
        AND participant.UserId = @userId;

      SELECT readStatus.ReadId
      FROM MessageReadStatus readStatus
      INNER JOIN Messages message ON message.MessageId = readStatus.MessageId
      WHERE message.ConversationId = @conversationId
        AND readStatus.UserId = @userId;
    `)
  return {
    conversationId,
    userId,
    lastReadMessageId: result.recordsets[0][0]?.LastReadMessageId ?? null,
    readIds: new Set(result.recordsets[1].map((row) => Number(row.ReadId)))
  }
}

async function restoreMessageReadState() {
  if (!messageReadSnapshot) return
  const { conversationId, userId, lastReadMessageId, readIds } = messageReadSnapshot
  const pool = userDatabase.pool
  const sql = userDatabase.sql
  const current = await pool.request()
    .input('conversationId', sql.Int, conversationId)
    .input('userId', sql.Int, userId)
    .query(`
      SELECT readStatus.ReadId
      FROM MessageReadStatus readStatus
      INNER JOIN Messages message ON message.MessageId = readStatus.MessageId
      WHERE message.ConversationId = @conversationId
        AND readStatus.UserId = @userId
    `)
  const newReadIds = current.recordset
    .map((row) => Number(row.ReadId))
    .filter((readId) => !readIds.has(readId))
  const transaction = new sql.Transaction(pool)
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  try {
    for (const readId of newReadIds) {
      await transaction.request()
        .input('readId', sql.Int, readId)
        .input('userId', sql.Int, userId)
        .query('DELETE FROM MessageReadStatus WHERE ReadId = @readId AND UserId = @userId')
    }
    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('userId', sql.Int, userId)
      .input('lastReadMessageId', sql.Int, lastReadMessageId)
      .query(`
        UPDATE ConversationParticipants
        SET LastReadMessageId = @lastReadMessageId
        WHERE ConversationId = @conversationId AND UserId = @userId
      `)
    await transaction.commit()
    messageReadSnapshot = null
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

async function runUserReadChecks(baseUrl, token, content) {
  const userId = Number(selectedUser.UserId)
  await requestJson({
    name: 'user liveness',
    baseUrl,
    endpoint: '/health/live',
    validate: schemas.objectWith('status', 'service')
  })
  await requestJson({
    name: 'user readiness',
    baseUrl,
    endpoint: '/health',
    validate: schemas.objectWith('status', 'database', 'schema', 'uploads', 'realtime')
  })
  await requestJson({
    name: 'user protected route rejects anonymous access',
    baseUrl,
    endpoint: '/api/users/me',
    expectedStatuses: [401],
    validate: schemas.objectWith('message')
  })
  await requestJson({
    name: 'current user profile',
    baseUrl,
    endpoint: '/api/users/me',
    token,
    validate: schemas.objectWith('UserId')
  })
  await requestJson({
    name: 'user profile detail',
    baseUrl,
    endpoint: `/api/users/${userId}`,
    token,
    validate: schemas.objectWith('UserId')
  })
  await requestJson({
    name: 'user quick search',
    baseUrl,
    endpoint: `/api/users/search/${encodeURIComponent(selectedUser.Username || selectedUser.FullName || 'smoke')}`,
    token,
    validate: schemas.array
  })

  await requestJson({
    name: 'post feed',
    baseUrl,
    endpoint: '/api/posts?page=1&limit=5',
    token,
    validate: schemas.objectWith('posts', 'hasMore', 'total')
  })
  await requestJson({
    name: 'posts by user',
    baseUrl,
    endpoint: `/api/posts/user/${userId}?page=1&limit=5`,
    token,
    validate: schemas.array
  })
  if (content.PostId) {
    await requestJson({
      name: 'post detail',
      baseUrl,
      endpoint: `/api/posts/${content.PostId}`,
      token,
      validate: schemas.objectWith('PostId')
    })
    await requestJson({
      name: 'post comments',
      baseUrl,
      endpoint: `/api/posts/${content.PostId}/comments?page=1&limit=5`,
      token,
      validate: schemas.array
    })
  } else {
    skip('post detail and comments', 'no readable post fixture')
  }
  if (content.OwnedPostId) {
    await requestJson({
      name: 'post boost status',
      baseUrl,
      endpoint: `/api/boost/${content.OwnedPostId}/status`,
      token,
      validate: schemas.successWith('isBoosted')
    })
  } else {
    skip('post boost status', 'selected user has no post')
  }
  await requestJson({
    name: 'boost history',
    baseUrl,
    endpoint: '/api/boost/history',
    token,
    validate: schemas.successWith('boosts')
  })

  for (const [name, endpoint] of [
    ['friend list', '/api/friends'],
    ['friend suggestions', '/api/friends/suggestions?limit=5'],
    ['received friend requests', '/api/friends/requests'],
    ['sent friend requests', '/api/friends/requests/sent']
  ]) {
    await requestJson({ name, baseUrl, endpoint, token, validate: schemas.array })
  }

  const conversations = await requestJson({
    name: 'conversation list',
    baseUrl,
    endpoint: '/api/messages/conversations?page=1&limit=5',
    token,
    validate: schemas.array
  })
  const conversationId = content.conversation?.ConversationId ||
    conversations?.[0]?.ConversationId
  if (conversationId) {
    messageReadSnapshot = await snapshotMessageReadState(conversationId, userId)
    await requestJson({
      name: 'conversation messages',
      baseUrl,
      endpoint: `/api/messages/conversations/${conversationId}?page=1&limit=20`,
      token,
      validate: schemas.array
    })
    await requestJson({
      name: 'conversation members',
      baseUrl,
      endpoint: `/api/messages/conversations/${conversationId}/members`,
      token,
      validate: schemas.array
    })
    await requestJson({
      name: 'conversation media',
      baseUrl,
      endpoint: `/api/messages/conversations/${conversationId}/media`,
      token,
      validate: schemas.array
    })
  } else {
    skip('conversation detail reads', 'selected user has no active conversation')
  }

  await requestJson({
    name: 'notification list',
    baseUrl,
    endpoint: '/api/notifications?page=1&limit=5',
    token,
    validate: schemas.array
  })
  await requestJson({
    name: 'notification unread count',
    baseUrl,
    endpoint: '/api/notifications/unread-count',
    token,
    validate: schemas.objectWith('count')
  })

  for (const [name, endpoint] of [
    ['video feed', '/api/videos?page=1&limit=5'],
    ['videos by user', `/api/videos/user/${userId}?page=1&limit=5`],
    ['saved videos', '/api/videos/saved?page=1&limit=5'],
    ['liked videos', '/api/videos/liked?page=1&limit=5'],
    ['video search', `/api/videos/search?q=${encodeURIComponent(searchMarker)}&page=1&limit=5`],
    ['following list', '/api/videos/following?page=1&limit=5'],
    ['follower list', '/api/videos/followers?page=1&limit=5']
  ]) {
    await requestJson({ name, baseUrl, endpoint, token, validate: schemas.array })
  }
  await requestJson({
    name: 'own video stats',
    baseUrl,
    endpoint: '/api/videos/stats/me',
    token,
    validate: schemas.object
  })
  await requestJson({
    name: 'user video stats',
    baseUrl,
    endpoint: `/api/videos/stats/${userId}`,
    token,
    validate: schemas.object
  })
  if (content.VideoId) {
    await requestJson({
      name: 'video detail',
      baseUrl,
      endpoint: `/api/videos/${content.VideoId}`,
      token,
      validate: schemas.objectWith('VideoId')
    })
    await requestJson({
      name: 'video comments',
      baseUrl,
      endpoint: `/api/videos/${content.VideoId}/comments?page=1&limit=5`,
      token,
      validate: schemas.array
    })
  } else {
    skip('video detail and comments', 'no active video fixture')
  }

  await requestJson({
    name: 'story feed',
    baseUrl,
    endpoint: '/api/stories?page=1&limit=5',
    token,
    validate: schemas.successWith('storyGroups')
  })
  await requestJson({
    name: 'stories by user',
    baseUrl,
    endpoint: `/api/stories/user/${userId}?page=1&limit=5`,
    token,
    validate: schemas.successWith('stories')
  })
  if (content.OwnedStoryId) {
    await requestJson({
      name: 'story viewers',
      baseUrl,
      endpoint: `/api/stories/${content.OwnedStoryId}/viewers`,
      token,
      validate: schemas.success
    })
    await requestJson({
      name: 'story liked status',
      baseUrl,
      endpoint: `/api/stories/${content.OwnedStoryId}/liked`,
      token,
      validate: schemas.successWith('liked')
    })
  } else {
    skip('story owner detail reads', 'selected user has no active story')
  }

  if (Number(content.SearchHistoryCount) < 100) {
    searchCanRun = true
    await requestJson({
      name: 'combined search',
      baseUrl,
      endpoint: `/api/search?q=${encodeURIComponent(searchMarker)}&type=all&page=1&limit=5`,
      token,
      validate: schemas.successWith('results')
    })
  } else {
    skip('combined search', 'history is at its 100-entry cap; avoiding eviction side effects')
  }
  await requestJson({
    name: 'hashtag search',
    baseUrl,
    endpoint: `/api/search/hashtags?q=${encodeURIComponent(searchMarker)}`,
    token,
    validate: schemas.successWith('hashtags')
  })
  await requestJson({
    name: 'hashtag posts',
    baseUrl,
    endpoint: `/api/search/hashtags/${encodeURIComponent(searchMarker)}/posts?page=1&limit=5`,
    token,
    validate: schemas.successWith('posts')
  })
  await requestJson({
    name: 'search history',
    baseUrl,
    endpoint: '/api/search/history',
    token,
    validate: schemas.successWith('history')
  })
  await requestJson({
    name: 'trending search',
    baseUrl,
    endpoint: '/api/search/trending',
    token,
    validate: schemas.successWith('trending')
  })

  await requestJson({
    name: 'my reports',
    baseUrl,
    endpoint: '/api/reports/my-reports?page=1&limit=5',
    token,
    validate: schemas.successWith('reports')
  })
  await requestJson({
    name: 'blocked users',
    baseUrl,
    endpoint: '/api/reports/blocked?page=1&limit=5',
    token,
    validate: schemas.successWith('blockedUsers')
  })

  if (selectedUser.HasWallet) {
    await requestJson({
      name: 'wallet',
      baseUrl,
      endpoint: '/api/wallet',
      token,
      validate: schemas.successWith('wallet', 'capabilities')
    })
  } else {
    skip('wallet', 'selected user has no wallet; avoiding a GET endpoint that creates one')
  }
  await requestJson({
    name: 'wallet transactions',
    baseUrl,
    endpoint: '/api/wallet/transactions?page=1&limit=5',
    token,
    validate: schemas.successWith('transactions')
  })
  await requestJson({
    name: 'gift catalog',
    baseUrl,
    endpoint: '/api/wallet/gifts',
    token,
    validate: schemas.successWith('gifts')
  })
  await requestJson({
    name: 'payout history',
    baseUrl,
    endpoint: '/api/wallet/payouts?page=1&limit=5',
    token,
    validate: schemas.successWith('payouts')
  })
  await requestJson({
    name: 'premium plans',
    baseUrl,
    endpoint: '/api/premium/plans',
    token,
    validate: schemas.successWith('plans')
  })
  await requestJson({
    name: 'premium status',
    baseUrl,
    endpoint: '/api/premium/status',
    token,
    validate: schemas.successWith('isPremium')
  })

  await requestJson({
    name: 'system advertisements',
    baseUrl,
    endpoint: '/api/ads/system?position=feed',
    token,
    validate: schemas.successWith('ads')
  })
  await requestJson({
    name: 'owned ad campaigns',
    baseUrl,
    endpoint: '/api/ads/campaigns',
    token,
    validate: schemas.successWith('campaigns')
  })
  await requestJson({
    name: 'ad campaign stats',
    baseUrl,
    endpoint: '/api/ads/stats',
    token,
    validate: schemas.successWith('stats')
  })
  if (content.CampaignId) {
    await requestJson({
      name: 'ad campaign detail',
      baseUrl,
      endpoint: `/api/ads/campaigns/${content.CampaignId}`,
      token,
      validate: schemas.successWith('campaign')
    })
  } else {
    skip('ad campaign detail', 'selected user has no ad campaign')
  }

  await requestJson({
    name: 'integration capabilities',
    baseUrl,
    endpoint: '/api/integrations/capabilities',
    token,
    validate: schemas.successWith('capabilities')
  })
  await requestJson({
    name: 'weather integration',
    baseUrl,
    endpoint: '/api/integrations/weather?city=Hanoi',
    token,
    expectedStatuses: [200],
    optionalStatuses: [503],
    validate: schemas.success
  })
  await requestJson({
    name: 'socket status',
    baseUrl,
    endpoint: '/socket-status',
    token,
    validate: schemas.objectWith('status', 'onlineUsers')
  })
}

async function runAdminReadChecks(baseUrl, token, content, payoutsEnabled) {
  await requestJson({
    name: 'admin liveness',
    baseUrl,
    endpoint: '/health/live',
    validate: schemas.objectWith('status', 'service')
  })
  await requestJson({
    name: 'admin readiness',
    baseUrl,
    endpoint: '/health',
    validate: schemas.objectWith('status', 'database', 'schema')
  })
  await requestJson({
    name: 'admin protected route rejects anonymous access',
    baseUrl,
    endpoint: '/api/admin/auth/me',
    expectedStatuses: [401],
    validate: schemas.objectWith('success', 'message')
  })
  await requestJson({
    name: 'current administrator',
    baseUrl,
    endpoint: '/api/admin/auth/me',
    token,
    validate: schemas.successWith('admin')
  })

  for (const [name, endpoint, properties] of [
    ['dashboard stats', '/api/admin/dashboard/stats', ['stats']],
    ['dashboard growth', '/api/admin/dashboard/growth?period=7', ['userGrowth']],
    ['dashboard recent activity', '/api/admin/dashboard/recent-activities', ['recentUsers']],
    ['admin audit logs', '/api/admin/dashboard/audit-logs?page=1&limit=5', ['logs']],
    ['admin user list', '/api/admin/users?page=1&limit=5', ['users']],
    ['admin post list', '/api/admin/posts?page=1&limit=5', ['posts']],
    ['admin report queue', '/api/admin/reports?page=1&limit=5&status=pending', ['reports']],
    ['system settings', '/api/admin/settings', ['settings']],
    ['banned words', '/api/admin/settings/banned-words', ['bannedWords']],
    ['administrator list', '/api/admin/settings/admins', ['admins']],
    ['finance revenue', '/api/admin/finance/revenue', []],
    ['finance fraud alerts', '/api/admin/finance/fraud-alerts?page=1&limit=5', ['alerts']],
    ['finance ad campaigns', '/api/admin/finance/ads?page=1&limit=5', ['campaigns']],
    ['system ad stats', '/api/admin/ads/stats', ['stats']],
    ['system ad list', '/api/admin/ads?page=1&limit=5', ['ads']]
  ]) {
    await requestJson({
      name,
      baseUrl,
      endpoint,
      token,
      validate: schemas.successWith(...properties)
    })
  }

  await requestJson({
    name: 'finance payouts',
    baseUrl,
    endpoint: '/api/admin/finance/payouts?page=1&limit=5',
    token,
    expectedStatuses: [200],
    optionalStatuses: payoutsEnabled ? [] : [503],
    validate: schemas.successWith('payouts')
  })

  await requestJson({
    name: 'admin user detail',
    baseUrl,
    endpoint: `/api/admin/users/${selectedUser.UserId}`,
    token,
    validate: schemas.successWith('user')
  })
  if (content.PostId) {
    await requestJson({
      name: 'admin post detail',
      baseUrl,
      endpoint: `/api/admin/posts/${content.PostId}`,
      token,
      validate: schemas.successWith('post')
    })
    await requestJson({
      name: 'admin post comments',
      baseUrl,
      endpoint: `/api/admin/posts/${content.PostId}/comments?page=1&limit=5`,
      token,
      validate: schemas.successWith('comments')
    })
  } else {
    skip('admin post detail reads', 'no post fixture')
  }

  const report = await adminDatabase.pool.request()
    .query('SELECT TOP 1 ReportId FROM Reports ORDER BY ReportId DESC')
  if (report.recordset[0]) {
    await requestJson({
      name: 'admin report detail',
      baseUrl,
      endpoint: `/api/admin/reports/${report.recordset[0].ReportId}`,
      token,
      validate: schemas.successWith('report')
    })
  } else {
    skip('admin report detail', 'no report fixture')
  }
}

function waitForSocket(socket, eventName, timeoutMs, predicate = () => true) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      cleanup()
      reject(new Error(`${eventName} timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    timeout.unref()
    const onEvent = (payload) => {
      if (!predicate(payload)) return
      cleanup()
      resolve(payload)
    }
    const onError = (error) => {
      cleanup()
      reject(error instanceof Error ? error : new Error(String(error)))
    }
    const cleanup = () => {
      clearTimeout(timeout)
      socket.off(eventName, onEvent)
      socket.off('connect_error', onError)
    }
    socket.on(eventName, onEvent)
    socket.on('connect_error', onError)
  })
}

async function snapshotSocketUsers(userIds) {
  const request = userDatabase.pool.request()
  const sql = userDatabase.sql
  const uniqueIds = [...new Set(userIds.map(Number))]
  const rows = []
  for (const userId of uniqueIds) {
    const result = await request
      .input(`userId${userId}`, sql.Int, userId)
      .query(`
        SELECT UserId, IsOnline, LastSeen, LastActivityAt
        FROM Users
        WHERE UserId = @userId${userId}
      `)
    if (result.recordset[0]) rows.push(result.recordset[0])
  }
  return rows
}

async function runRealtimeMessageCheck(baseUrl, userSecret, conversation) {
  const name = 'realtime message delivery'
  if (!conversation) {
    skip(name, 'no safe active conversation with two users')
    return
  }

  const senderToken = mintUserToken({
    UserId: conversation.SenderUserId,
    TokenVersion: conversation.SenderTokenVersion
  }, userSecret)
  const receiverToken = mintUserToken({
    UserId: conversation.ReceiverUserId,
    TokenVersion: conversation.ReceiverTokenVersion
  }, userSecret)
  socketUserSnapshots = await snapshotSocketUsers([
    conversation.SenderUserId,
    conversation.ReceiverUserId
  ])

  const socketOptions = (token) => ({
    path: '/socket.io/',
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: false,
    timeout: socketTimeoutMs
  })
  const senderSocket = io(baseUrl, socketOptions(senderToken))
  const receiverSocket = io(baseUrl, socketOptions(receiverToken))
  const syntheticContent = `[runtime-smoke:${runId}]`

  try {
    await Promise.all([
      waitForSocket(senderSocket, 'connect', socketTimeoutMs),
      waitForSocket(receiverSocket, 'connect', socketTimeoutMs)
    ])
    const delivery = waitForSocket(
      receiverSocket,
      'new_message',
      socketTimeoutMs,
      (payload) => (
        Number(payload?.conversationId) === Number(conversation.ConversationId) &&
        payload?.message?.Content === syntheticContent
      )
    )
    const created = await postJson({
      name,
      baseUrl,
      endpoint: `/api/messages/conversations/${conversation.ConversationId}/messages`,
      token: senderToken,
      body: { content: syntheticContent, messageType: 'text' },
      validate: schemas.objectWith('MessageId', 'Content', 'CreatedAt')
    })
    if (!created) return
    syntheticMessageId = Number(created.MessageId)
    const delivered = await delivery
    if (Number(delivered?.message?.MessageId) !== syntheticMessageId) {
      fail(name, 'receiver got a different message identifier')
      return
    }
    pass(name, `message ${syntheticMessageId} reached the second client`)
  } catch (error) {
    fail(name, error.message)
  } finally {
    senderSocket.disconnect()
    receiverSocket.disconnect()
    await new Promise((resolve) => setTimeout(resolve, 250))
    await cleanupSyntheticMessage(conversation)
    await restoreSocketUsers()
  }
}

async function cleanupSyntheticMessage(conversation) {
  if (!syntheticMessageId) return
  const sql = userDatabase.sql
  const transaction = new sql.Transaction(userDatabase.pool)
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  try {
    const owned = await transaction.request()
      .input('messageId', sql.Int, syntheticMessageId)
      .input('senderId', sql.Int, conversation.SenderUserId)
      .input('conversationId', sql.Int, conversation.ConversationId)
      .query(`
        SELECT MessageId FROM Messages WITH (UPDLOCK, HOLDLOCK)
        WHERE MessageId = @messageId
          AND SenderId = @senderId
          AND ConversationId = @conversationId
      `)
    if (!owned.recordset[0]) {
      throw new Error('synthetic message ownership check failed during cleanup')
    }
    await transaction.request()
      .input('messageId', sql.Int, syntheticMessageId)
      .query(`
        DELETE FROM MessageDeletedFor WHERE MessageId = @messageId;
        DELETE FROM MessageReactions WHERE MessageId = @messageId;
        DELETE FROM MessageReadStatus WHERE MessageId = @messageId;
        DELETE FROM MessageMedia WHERE MessageId = @messageId;
        DELETE FROM Messages WHERE MessageId = @messageId;
      `)
    await transaction.request()
      .input('conversationId', sql.Int, conversation.ConversationId)
      .input('lastMessageId', sql.Int, conversation.LastMessageId)
      .input('lastMessageAt', sql.DateTime, conversation.LastMessageAt)
      .input('updatedAt', sql.DateTime, conversation.UpdatedAt)
      .query(`
        UPDATE Conversations
        SET LastMessageId = @lastMessageId,
            LastMessageAt = @lastMessageAt,
            UpdatedAt = @updatedAt
        WHERE ConversationId = @conversationId
      `)
    await transaction.commit()
    syntheticMessageId = null
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

async function restoreSocketUsers() {
  if (!socketUserSnapshots.length) return
  const sql = userDatabase.sql
  const transaction = new sql.Transaction(userDatabase.pool)
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  try {
    for (const user of socketUserSnapshots) {
      await transaction.request()
        .input('userId', sql.Int, user.UserId)
        .input('isOnline', sql.Bit, user.IsOnline)
        .input('lastSeen', sql.DateTime, user.LastSeen)
        .input('lastActivityAt', sql.DateTime, user.LastActivityAt)
        .query(`
          UPDATE Users
          SET IsOnline = @isOnline,
              LastSeen = @lastSeen,
              LastActivityAt = @lastActivityAt
          WHERE UserId = @userId
        `)
    }
    await transaction.commit()
    socketUserSnapshots = []
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

async function cleanupSearchHistory() {
  if (!searchCanRun || !selectedUser) return
  await userDatabase.pool.request()
    .input('userId', userDatabase.sql.Int, selectedUser.UserId)
    .input('query', userDatabase.sql.NVarChar(100), searchMarker)
    .query(`
      DELETE FROM SearchHistory
      WHERE UserId = @userId AND SearchQuery = @query
    `)
  searchCanRun = false
}

async function cleanup() {
  const cleanupErrors = []
  for (const operation of [
    () => restoreMessageReadState(),
    () => cleanupSearchHistory(),
    () => restoreSocketUsers()
  ]) {
    try {
      await operation()
    } catch (error) {
      cleanupErrors.push(error.message)
    }
  }
  if (cleanupErrors.length) {
    fail('fixture cleanup', cleanupErrors.join('; '))
  }
}

function printSummary() {
  console.log('')
  console.log(
    `Runtime smoke summary: ${results.passed.length} passed, ` +
    `${results.skipped.length} skipped, ${results.failed.length} failed`
  )
  if (results.skipped.length) {
    console.log('Skipped checks are fixture-dependent or optional integrations.')
  }
}

async function main() {
  const userEnv = await loadEnvironment(userEnvPath, 'user API')
  const adminEnv = await loadEnvironment(adminEnvPath, 'admin API')
  assertSafeEnvironment(userEnv, 'user API')
  assertSafeEnvironment(adminEnv, 'admin API')

  const userBaseUrl = process.env.SMOKE_USER_API_URL ||
    `http://127.0.0.1:${positiveInteger(userEnv.PORT, 5000)}`
  const adminBaseUrl = process.env.SMOKE_ADMIN_API_URL ||
    `http://127.0.0.1:${positiveInteger(adminEnv.PORT, 5001)}`
  if (!isLoopbackUrl(userBaseUrl) || !isLoopbackUrl(adminBaseUrl)) {
    throw new Error('Runtime smoke tests only connect to loopback API URLs')
  }

  userDatabase = createDatabase(userEnv, 'user API')
  adminDatabase = createDatabase(adminEnv, 'admin API')
  await userDatabase.pool.connect()
  await adminDatabase.pool.connect()

  const content = await querySelectionData()
  const userToken = mintUserToken(
    selectedUser,
    requiredValue(userEnv, 'JWT_SECRET', 'user API')
  )
  const adminToken = mintAdminToken(
    selectedAdmin,
    requiredValue(adminEnv, 'JWT_SECRET', 'admin API')
  )

  console.log('Galaxy Chicken local runtime smoke test')
  console.log('Safety: loopback APIs, loopback SQL Server, non-production environments')
  console.log('')

  await runUserReadChecks(userBaseUrl, userToken, content)
  await runAdminReadChecks(
    adminBaseUrl,
    adminToken,
    content,
    booleanValue(adminEnv.PAYOUTS_ENABLED, false)
  )
  await runRealtimeMessageCheck(
    userBaseUrl,
    requiredValue(userEnv, 'JWT_SECRET', 'user API'),
    content.conversation
  )
}

let fatalError
try {
  await main()
} catch (error) {
  fatalError = error
  fail('runtime smoke setup', error.message)
} finally {
  await cleanup()
  await Promise.allSettled([
    userDatabase?.pool?.close(),
    adminDatabase?.pool?.close()
  ])
  printSummary()
}

if (fatalError || results.failed.length) process.exitCode = 1
