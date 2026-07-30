const jwt = require('jsonwebtoken')
const { getConnection, sql } = require('../config/database')
const { getEnv } = require('../config/env')
const { readSessionToken } = require('../security/sessionCookie')

const readBearerToken = (request) => {
  return readSessionToken(request)
}

const authMiddleware = async (req, res, next) => {
  const token = readBearerToken(req)
  if (!token) {
    return res.status(401).json({ message: 'Bạn cần đăng nhập để tiếp tục' })
  }

  try {
    const decoded = jwt.verify(token, getEnv().jwtSecret)
    const userId = Number(decoded.userId)
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new Error('invalid subject')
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
      return res.status(401).json({ message: 'Phiên đăng nhập đã hết hiệu lực' })
    }

    req.userId = user.UserId
    req.user = { userId: user.UserId }
    next()
  } catch (error) {
    const expired = error.name === 'TokenExpiredError'
    return res.status(401).json({
      message: expired ? 'Phiên đăng nhập đã hết hạn' : 'Phiên đăng nhập không hợp lệ'
    })
  }
}

module.exports = authMiddleware
module.exports.readBearerToken = readBearerToken
