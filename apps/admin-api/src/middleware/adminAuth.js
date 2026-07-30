const jwt = require('jsonwebtoken')
const { getConnection, sql } = require('../config/database')
const { getEnv } = require('../config/env')
const { readSessionToken } = require('../security/sessionCookie')

const adminAuth = async (req, res, next) => {
  const token = readSessionToken(req)
  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Bạn cần đăng nhập quản trị để tiếp tục'
    })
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
        SELECT a.AdminId, a.Role, a.Permissions,
               u.UserId, u.FullName, u.Email, u.Avatar, u.TokenVersion
        FROM AdminUsers a
        INNER JOIN Users u ON a.UserId = u.UserId
        WHERE a.UserId = @userId
          AND a.IsActive = 1
          AND u.IsActive = 1
      `)

    const admin = result.recordset[0]
    if (!admin || Number(decoded.tokenVersion || 0) !== Number(admin.TokenVersion || 0)) {
      return res.status(403).json({
        success: false,
        message: 'Tài khoản không có quyền quản trị'
      })
    }

    req.admin = admin
    req.userId = Number(admin.UserId)
    req.adminId = Number(admin.AdminId)
    next()
  } catch (error) {
    const expired = error.name === 'TokenExpiredError'
    return res.status(401).json({
      success: false,
      message: expired ? 'Phiên quản trị đã hết hạn' : 'Phiên quản trị không hợp lệ'
    })
  }
}

const parsePermissions = (value) => {
  try {
    const permissions = JSON.parse(value || '[]')
    return Array.isArray(permissions) ? permissions : []
  } catch {
    return []
  }
}

const requirePermission = (permission) => (req, res, next) => {
  if (req.admin.Role === 'super_admin') return next()
  const permissions = parsePermissions(req.admin.Permissions)
  if (permissions.includes('all') || permissions.includes(permission)) return next()
  return res.status(403).json({
    success: false,
    message: 'Bạn không có quyền thực hiện hành động này'
  })
}

const superAdminOnly = (req, res, next) => {
  if (req.admin.Role === 'super_admin') return next()
  return res.status(403).json({
    success: false,
    message: 'Chỉ Super Admin có thể thực hiện hành động này'
  })
}

module.exports = { adminAuth, requirePermission, superAdminOnly, parsePermissions }
