const crypto = require('crypto')
const { getEnv } = require('../config/env')
const { getConnection, sql } = require('../config/database')

const attempts = new Map()
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 5

const cleanupTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, value] of attempts) {
    if (value.resetAt <= now) attempts.delete(key)
  }
}, 5 * 60 * 1000)
cleanupTimer.unref()

const consumeDistributed = async (rawKey) => {
  const rateKey = crypto.createHash('sha256').update(rawKey).digest('hex')
  const pool = await getConnection()
  const result = await pool.request()
    .input('rateKey', sql.NVarChar(255), rateKey)
    .input('windowMs', sql.Int, WINDOW_MS)
    .query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      DECLARE @now DATETIME2(3) = SYSUTCDATETIME();
      DECLARE @nextReset DATETIME2(3) = DATEADD(MILLISECOND, @windowMs, @now);

      UPDATE ApiRateLimits WITH (UPDLOCK, HOLDLOCK)
      SET RequestCount = CASE WHEN ResetAt <= @now THEN 1 ELSE RequestCount + 1 END,
          ResetAt = CASE WHEN ResetAt <= @now THEN @nextReset ELSE ResetAt END,
          UpdatedAt = @now
      WHERE RateKey = @rateKey;

      IF @@ROWCOUNT = 0
        INSERT INTO ApiRateLimits (RateKey, RequestCount, ResetAt, UpdatedAt)
        VALUES (@rateKey, 1, @nextReset, @now);

      SELECT RequestCount, ResetAt FROM ApiRateLimits WHERE RateKey = @rateKey;
      COMMIT TRANSACTION;
    `)
  return {
    count: Number(result.recordset[0].RequestCount),
    resetAt: new Date(result.recordset[0].ResetAt).getTime()
  }
}

const consumeLocal = (key) => {
  const now = Date.now()
  const current = attempts.get(key)
  const entry = !current || current.resetAt <= now
    ? { count: 0, resetAt: now + WINDOW_MS }
    : current
  entry.count += 1
  attempts.set(key, entry)
  return entry
}

const loginRateLimiter = async (req, res, next) => {
  if (getEnv().disableRateLimits) return next()

  const key = `admin:login:${req.ip}`
  let entry
  try {
    entry = getEnv().isProduction
      ? await consumeDistributed(key)
      : consumeLocal(key)
  } catch (error) {
    return next(error)
  }

  res.setHeader('x-ratelimit-limit', MAX_ATTEMPTS)
  res.setHeader('x-ratelimit-remaining', Math.max(0, MAX_ATTEMPTS - entry.count))
  if (entry.count > MAX_ATTEMPTS) {
    res.setHeader('retry-after', Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000)))
    return res.status(429).json({
      success: false,
      message: 'Quá nhiều lần đăng nhập. Vui lòng thử lại sau.'
    })
  }
  next()
}

module.exports = { loginRateLimiter }
