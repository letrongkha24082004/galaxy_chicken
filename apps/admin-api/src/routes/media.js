const express = require('express')
const path = require('path')
const { getConnection, sql } = require('../config/database')
const { adminAuth, parsePermissions } = require('../middleware/adminAuth')

const router = express.Router()
const uploadRoot = path.resolve(__dirname, '../../../user-api/uploads')
const SAFE_MEDIA_PATH = /^(images|videos|files|stories)\/[A-Za-z0-9._-]+$/
const SOURCE_PERMISSIONS = Object.freeze({
  post: ['delete_posts', 'delete_comments', 'manage_reports'],
  story: ['manage_reports'],
  message: ['manage_reports'],
  video: ['delete_posts', 'manage_reports'],
  profile: ['manage_users', 'manage_reports'],
  ad: ['manage_ads']
})

router.get('/*', adminAuth, async (req, res, next) => {
  const relativePath = String(req.params[0] || '').replace(/\\/g, '/')
  if (!SAFE_MEDIA_PATH.test(relativePath)) {
    return res.status(400).json({ success: false, message: 'Đường dẫn media không hợp lệ' })
  }

  const fileUrl = `/uploads/${relativePath}`
  try {
    const pool = await getConnection()
    const result = await pool.request()
      .input('fileUrl', sql.NVarChar(500), fileUrl)
      .query(`
        SELECT DISTINCT SourceType
        FROM (
          SELECT N'post' AS SourceType, MediaUrl FROM PostMedia WHERE MediaUrl = @fileUrl
          UNION ALL
          SELECT N'story', MediaUrl FROM Stories WHERE MediaUrl = @fileUrl
          UNION ALL
          SELECT N'message', MediaUrl FROM MessageMedia WHERE MediaUrl = @fileUrl
          UNION ALL
          SELECT N'message', Content FROM Messages
          WHERE Content = @fileUrl AND MessageType IN ('image', 'video', 'file', 'voice')
          UNION ALL
          SELECT N'video', VideoUrl FROM Videos WHERE VideoUrl = @fileUrl
          UNION ALL
          SELECT N'profile', Avatar FROM Users
          WHERE Avatar = @fileUrl OR CONCAT('/uploads/images/', Avatar) = @fileUrl
          UNION ALL
          SELECT N'profile', CoverImage FROM Users
          WHERE CoverImage = @fileUrl OR CONCAT('/uploads/images/', CoverImage) = @fileUrl
          UNION ALL
          SELECT N'ad', MediaUrl FROM AdCreatives WHERE MediaUrl = @fileUrl
          UNION ALL
          SELECT N'ad', ImageUrl FROM SystemAds WHERE ImageUrl = @fileUrl
        ) referencedMedia
      `)
    const sourceTypes = result.recordset.map((row) => row.SourceType)
    if (sourceTypes.length === 0) {
      return res.status(404).json({ success: false, message: 'Media không tồn tại' })
    }
    const permissions = new Set(parsePermissions(req.admin.Permissions))
    const authorized = req.admin.Role === 'super_admin' ||
      permissions.has('all') ||
      sourceTypes.some((sourceType) => (
        SOURCE_PERMISSIONS[sourceType] || []
      ).some((permission) => permissions.has(permission)))
    if (!authorized) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem media này'
      })
    }

    res.setHeader('Cache-Control', 'private, max-age=300')
    return res.sendFile(relativePath, {
      root: uploadRoot,
      dotfiles: 'deny'
    }, (error) => {
      if (!error) return
      if (error.statusCode === 404 || error.code === 'ENOENT') {
        return res.status(404).json({ success: false, message: 'Tệp media không tồn tại' })
      }
      return next(error)
    })
  } catch (error) {
    return next(error)
  }
})

module.exports = router
