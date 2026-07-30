const express = require('express')
const { getConnection, sql } = require('../config/database')
const authMiddleware = require('../middleware/auth')
const { createRateLimiter } = require('../middleware/rateLimit')
const {
  createUpload,
  safeUnlink,
  validateUploadedFile
} = require('../services/uploadSecurity')

const router = express.Router()
const upload = createUpload()

const persistFile = async (connection, userId, file, settings) => {
  const config = await validateUploadedFile(file, settings)
  const fileUrl = `/uploads/${config.type}s/${file.filename}`
  await connection.request()
    .input('userId', sql.Int, userId)
    .input('fileName', sql.NVarChar(255), file.filename)
    .input('originalName', sql.NVarChar(255), String(file.originalname || '').slice(0, 255))
    .input('fileType', sql.NVarChar(50), config.type)
    .input('mimeType', sql.NVarChar(100), file.mimetype)
    .input('fileSize', sql.BigInt, file.size)
    .input('fileUrl', sql.NVarChar(500), fileUrl)
    .query(`
      INSERT INTO MediaFiles
        (UserId, FileName, OriginalName, FileType, MimeType, FileSize, FileUrl, IsPublic)
      VALUES
        (@userId, @fileName, @originalName, @fileType, @mimeType, @fileSize, @fileUrl, 0)
    `)
  return {
    FileName: file.filename,
    FileUrl: fileUrl,
    FileType: config.type,
    OriginalName: file.originalname
  }
}

router.post(
  '/',
  authMiddleware,
  createRateLimiter('uploadMedia'),
  upload.single('file'),
  async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ message: 'Không có file được upload' })
      const pool = await getConnection()
      const savedFile = await persistFile(pool, req.user.userId, req.file, req.systemSettings)
      res.status(201).json({ success: true, file: savedFile })
    } catch (error) {
      await safeUnlink(req.file?.path)
      console.error('Upload failed:', error.message)
      res.status(error.statusCode || 500).json({
        message: error.statusCode ? error.message : 'Lỗi upload file'
      })
    }
  }
)

router.post(
  '/multiple',
  authMiddleware,
  createRateLimiter('uploadMedia'),
  upload.array('files', 5),
  async (req, res) => {
    let transaction
    try {
      if (!req.files?.length) {
        return res.status(400).json({ message: 'Không có file được upload' })
      }
      const pool = await getConnection()
      transaction = new sql.Transaction(pool)
      await transaction.begin()
      const files = []
      for (const file of req.files) {
        files.push(await persistFile(
          transaction,
          req.user.userId,
          file,
          req.systemSettings
        ))
      }
      await transaction.commit()
      res.status(201).json({ success: true, files })
    } catch (error) {
      if (transaction) {
        try { await transaction.rollback() } catch {}
      }
      await Promise.all((req.files || []).map((file) => safeUnlink(file.path)))
      console.error('Multiple upload failed:', error.message)
      res.status(error.statusCode || 500).json({
        message: error.statusCode ? error.message : 'Lỗi upload files'
      })
    }
  }
)

module.exports = router
