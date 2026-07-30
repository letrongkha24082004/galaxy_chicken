const crypto = require('crypto')
const { getConnection, sql } = require('../config/database')
const { getEnv } = require('../config/env')

const MAX_ATTEMPTS = 5
const normalizeOtp = (value) => String(value || '').trim()

const hashOtp = (key, otp) => crypto
  .createHmac('sha256', getEnv().jwtSecret)
  .update(`${key}:${normalizeOtp(otp)}`)
  .digest('hex')

const safeEqual = (left, right) => {
  if (!left || !right || left.length !== right.length) return false
  return crypto.timingSafeEqual(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'))
}

const serializePayload = (value) => {
  const payload = { ...value }
  delete payload.otp
  delete payload.expiresAt
  delete payload.attempts
  return JSON.stringify(payload)
}

const parsePayload = (value) => {
  if (!value) return {}
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

async function deleteChallenge(key) {
  const pool = await getConnection()
  await pool.request()
    .input('key', sql.NVarChar(320), key)
    .query('DELETE FROM dbo.OtpChallenges WHERE ChallengeKey = @key')
}

async function storeChallenge(key, value) {
  const expiresAt = new Date(value.expiresAt)
  if (!key || Number.isNaN(expiresAt.getTime())) {
    throw new Error('Phiên OTP không hợp lệ')
  }

  const pool = await getConnection()
  await pool.request()
    .input('key', sql.NVarChar(320), key)
    .input('otpHash', sql.Char(64), value.otp ? hashOtp(key, value.otp) : null)
    .input('payload', sql.NVarChar(sql.MAX), serializePayload(value))
    .input('expiresAt', sql.DateTime2, expiresAt)
    .query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;

      UPDATE dbo.OtpChallenges WITH (UPDLOCK, SERIALIZABLE)
      SET OtpHash = @otpHash,
          Payload = @payload,
          Attempts = 0,
          ExpiresAt = @expiresAt,
          UpdatedAt = SYSUTCDATETIME()
      WHERE ChallengeKey = @key;

      IF @@ROWCOUNT = 0
      BEGIN
        INSERT INTO dbo.OtpChallenges (
          ChallengeKey, OtpHash, Payload, Attempts, ExpiresAt
        )
        VALUES (@key, @otpHash, @payload, 0, @expiresAt);
      END

      DELETE FROM dbo.OtpChallenges
      WHERE ExpiresAt <= SYSUTCDATETIME()
        AND ChallengeKey <> @key;

      COMMIT TRANSACTION;
    `)
}

async function getChallenge(key) {
  const pool = await getConnection()
  const result = await pool.request()
    .input('key', sql.NVarChar(320), key)
    .query(`
      SELECT ChallengeKey, OtpHash, Payload, Attempts, ExpiresAt
      FROM dbo.OtpChallenges
      WHERE ChallengeKey = @key
    `)
  const row = result.recordset[0]
  if (!row) return null

  const expiresAt = new Date(row.ExpiresAt).getTime()
  if (expiresAt <= Date.now()) {
    await deleteChallenge(key)
    return null
  }

  return {
    ...parsePayload(row.Payload),
    attempts: Number(row.Attempts || 0),
    expiresAt,
    otpHash: row.OtpHash || null
  }
}

async function verifyChallenge(key, inputOtp) {
  const pool = await getConnection()
  return verifyChallengeInTransaction(pool, sql, key, inputOtp)
}

async function verifyChallengeInTransaction(pool, sqlApi, key, inputOtp) {
  const transaction = new sqlApi.Transaction(pool)
  try {
    await transaction.begin(sqlApi.ISOLATION_LEVEL.SERIALIZABLE)
    const result = await transaction.request()
      .input('key', sqlApi.NVarChar(320), key)
      .query(`
        SELECT ChallengeKey, OtpHash, Payload, Attempts, ExpiresAt,
               CASE WHEN ExpiresAt <= SYSUTCDATETIME() THEN 1 ELSE 0 END AS IsExpired
        FROM dbo.OtpChallenges WITH (UPDLOCK, HOLDLOCK)
        WHERE ChallengeKey = @key
      `)
    const row = result.recordset[0]

    if (!row) {
      await transaction.commit()
      return { error: 'Mã đã hết hạn. Vui lòng yêu cầu gửi mã mới.' }
    }

    if (row.IsExpired) {
      await transaction.request()
        .input('key', sqlApi.NVarChar(320), key)
        .query('DELETE FROM dbo.OtpChallenges WHERE ChallengeKey = @key')
      await transaction.commit()
      return { error: 'Mã đã hết hạn. Vui lòng yêu cầu gửi mã mới.' }
    }

    const attempts = Number(row.Attempts || 0)
    if (!row.OtpHash || attempts >= MAX_ATTEMPTS) {
      await transaction.request()
        .input('key', sqlApi.NVarChar(320), key)
        .query('DELETE FROM dbo.OtpChallenges WHERE ChallengeKey = @key')
      await transaction.commit()
      return { error: 'Mã đã bị khóa do nhập sai quá nhiều lần. Vui lòng gửi lại mã.' }
    }

    if (!safeEqual(row.OtpHash, hashOtp(key, inputOtp))) {
      const nextAttempts = attempts + 1
      await transaction.request()
        .input('key', sqlApi.NVarChar(320), key)
        .query(`
          UPDATE dbo.OtpChallenges
          SET Attempts = Attempts + 1, UpdatedAt = SYSUTCDATETIME()
          WHERE ChallengeKey = @key
        `)
      if (nextAttempts >= MAX_ATTEMPTS) {
        await transaction.request()
          .input('key', sqlApi.NVarChar(320), key)
          .query('DELETE FROM dbo.OtpChallenges WHERE ChallengeKey = @key')
        await transaction.commit()
        return { error: 'Mã đã bị khóa do nhập sai quá nhiều lần. Vui lòng gửi lại mã.' }
      }

      await transaction.commit()
      return {
        error: `Mã không đúng. Bạn còn ${MAX_ATTEMPTS - nextAttempts} lần thử.`
      }
    }

    await transaction.request()
      .input('key', sqlApi.NVarChar(320), key)
      .query('DELETE FROM dbo.OtpChallenges WHERE ChallengeKey = @key')
    await transaction.commit()
    return {
      stored: {
        ...parsePayload(row.Payload),
        attempts,
        expiresAt: new Date(row.ExpiresAt).getTime()
      }
    }
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

module.exports = {
  MAX_ATTEMPTS,
  deleteChallenge,
  getChallenge,
  hashOtp,
  storeChallenge,
  verifyChallenge,
  verifyChallengeInTransaction
}
