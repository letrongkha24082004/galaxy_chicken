const crypto = require('crypto')
const { sql } = require('../config/database')

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const IDEMPOTENCY_TTL_DAYS = 7
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/

const canonicalize = (value) => {
  if (Array.isArray(value)) return value.map(canonicalize)
  if (value && typeof value === 'object') {
    return Object.keys(value)
      .sort()
      .reduce((result, key) => {
        result[key] = canonicalize(value[key])
        return result
      }, {})
  }
  return value
}

const hashRequest = (request) => crypto
  .createHash('sha256')
  .update(JSON.stringify(canonicalize({
    method: request.method,
    path: request.originalUrl,
    body: request.body || null
  })))
  .digest('hex')

/**
 * Validate the operation key before the route starts any financial work.
 *
 * The middleware deliberately does not write a claim. The claim, ledger rows,
 * wallet mutation and cached response are committed by
 * the route helpers below in one SQL transaction.
 */
const requireIdempotency = (scope) => (req, res, next) => {
  if (!MUTATING_METHODS.has(req.method)) return next()

  const userId = Number(req.user?.userId || req.userId)
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(500).json({
      message: 'Idempotency middleware phải chạy sau xác thực'
    })
  }

  const key = String(req.get('Idempotency-Key') || '').trim()
  if (!KEY_PATTERN.test(key)) {
    return res.status(400).json({
      message: 'Thiếu Idempotency-Key hợp lệ cho thao tác tài chính'
    })
  }

  req.idempotency = Object.freeze({
    userId,
    scope: String(scope).slice(0, 100),
    key,
    requestHash: hashRequest(req)
  })
  next()
}

const parseStoredResponse = (record) => {
  try {
    return JSON.parse(record.ResponseBody || '{}')
  } catch {
    throw new Error('Stored idempotency response is not valid JSON')
  }
}

const claimIdempotency = async (transaction, context) => {
  const existing = await transaction.request()
    .input('userId', sql.Int, context.userId)
    .input('scope', sql.NVarChar(100), context.scope)
    .input('key', sql.NVarChar(128), context.key)
    .query(`
      SELECT RequestHash, Status, ResponseStatus, ResponseBody,
             CASE WHEN ExpiresAt <= SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsExpired
      FROM IdempotencyKeys WITH (UPDLOCK, HOLDLOCK)
      WHERE UserId = @userId AND Scope = @scope AND IdempotencyKey = @key
    `)

  const record = existing.recordset[0]
  if (record && Boolean(record.IsExpired)) {
    await transaction.request()
      .input('userId', sql.Int, context.userId)
      .input('scope', sql.NVarChar(100), context.scope)
      .input('key', sql.NVarChar(128), context.key)
      .query(`
        DELETE FROM IdempotencyKeys
        WHERE UserId = @userId AND Scope = @scope AND IdempotencyKey = @key
      `)
  } else if (record) {
    if (record.RequestHash !== context.requestHash) {
      return {
        claimed: false,
        statusCode: 409,
        body: {
          message: 'Idempotency-Key đã được dùng cho một yêu cầu khác'
        }
      }
    }
    if (record.Status === 'completed') {
      const storedStatus = Number(record.ResponseStatus)
      if (!Number.isInteger(storedStatus) || storedStatus < 200 || storedStatus >= 500) {
        throw new Error('Stored idempotency response status is invalid')
      }
      return {
        claimed: false,
        replayed: true,
        statusCode: storedStatus,
        body: parseStoredResponse(record)
      }
    }
    return {
      claimed: false,
      statusCode: 409,
      body: {
        message: 'Yêu cầu cùng Idempotency-Key đang được xử lý',
        retryable: true
      }
    }
  }

  await transaction.request()
    .input('userId', sql.Int, context.userId)
    .input('scope', sql.NVarChar(100), context.scope)
    .input('key', sql.NVarChar(128), context.key)
    .input('requestHash', sql.Char(64), context.requestHash)
    .input('ttlDays', sql.Int, IDEMPOTENCY_TTL_DAYS)
    .query(`
      INSERT INTO IdempotencyKeys
        (UserId, Scope, IdempotencyKey, RequestHash, ExpiresAt)
      VALUES
        (@userId, @scope, @key, @requestHash, DATEADD(DAY, @ttlDays, SYSUTCDATETIME()))
    `)

  return { claimed: true }
}

const normalizeOutcome = (outcome) => {
  const statusCode = Number(outcome?.statusCode || 200)
  if (!Number.isInteger(statusCode) || statusCode < 200 || statusCode >= 500) {
    throw new Error('Idempotent transaction returned an unsupported HTTP status')
  }
  return {
    statusCode,
    body: outcome?.body ?? {}
  }
}

const completeIdempotency = async (transaction, context, outcome) => {
  const serializedBody = JSON.stringify(outcome.body)
  const result = await transaction.request()
    .input('userId', sql.Int, context.userId)
    .input('scope', sql.NVarChar(100), context.scope)
    .input('key', sql.NVarChar(128), context.key)
    .input('requestHash', sql.Char(64), context.requestHash)
    .input('responseStatus', sql.Int, outcome.statusCode)
    .input('responseBody', sql.NVarChar(sql.MAX), serializedBody)
    .query(`
      UPDATE IdempotencyKeys
      SET Status = 'completed',
          ResponseStatus = @responseStatus,
          ResponseBody = @responseBody,
          UpdatedAt = SYSUTCDATETIME()
      WHERE UserId = @userId
        AND Scope = @scope
        AND IdempotencyKey = @key
        AND RequestHash = @requestHash
        AND Status = 'processing'
    `)

  const affected = (result.rowsAffected || []).reduce((sum, count) => sum + count, 0)
  if (affected !== 1) {
    throw new Error('Unable to complete idempotency claim')
  }
}

/**
 * Execute the operation and its idempotency record within the same transaction.
 * A committed business mutation therefore always has a committed replay result,
 * and a rolled-back mutation leaves no claim that can strand future retries.
 */
const executeIdempotentTransaction = async (transaction, req, work) => {
  if (!req.idempotency) {
    throw new Error('Missing idempotency context')
  }

  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  try {
    const claim = await claimIdempotency(transaction, req.idempotency)
    if (!claim.claimed) {
      await transaction.commit()
      return claim
    }

    const outcome = normalizeOutcome(await work(transaction))
    await completeIdempotency(transaction, req.idempotency, outcome)
    await transaction.commit()
    return { ...outcome, replayed: false }
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

const sendIdempotentResult = (res, result) => (
  res.status(result.statusCode || 200).json(result.body)
)

const replayIdempotencyIfKnown = async (transaction, req, res) => {
  if (!req.idempotency) throw new Error('Missing idempotency context')
  const claim = await claimIdempotency(transaction, req.idempotency)
  if (claim.claimed) return false
  await transaction.commit()
  sendIdempotentResult(res, claim)
  return true
}

const commitIdempotentResult = async (
  transaction,
  req,
  res,
  body,
  statusCode = 200
) => {
  if (!req.idempotency) throw new Error('Missing idempotency context')
  const outcome = normalizeOutcome({ statusCode, body })
  await completeIdempotency(transaction, req.idempotency, outcome)
  await transaction.commit()
  return sendIdempotentResult(res, outcome)
}

module.exports = {
  canonicalize,
  commitIdempotentResult,
  executeIdempotentTransaction,
  hashRequest,
  replayIdempotencyIfKnown,
  requireIdempotency
}
