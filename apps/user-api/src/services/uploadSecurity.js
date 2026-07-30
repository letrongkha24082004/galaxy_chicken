const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const multer = require('multer')

const uploadRoot = path.resolve(__dirname, '../../uploads')

const mimeConfig = Object.freeze({
  'image/jpeg': { type: 'image', extension: '.jpg', maxBytes: 10 * 1024 * 1024 },
  'image/png': { type: 'image', extension: '.png', maxBytes: 10 * 1024 * 1024 },
  'image/gif': { type: 'image', extension: '.gif', maxBytes: 10 * 1024 * 1024 },
  'image/webp': { type: 'image', extension: '.webp', maxBytes: 10 * 1024 * 1024 },
  'video/mp4': { type: 'video', extension: '.mp4', maxBytes: 50 * 1024 * 1024 },
  'video/webm': { type: 'video', extension: '.webm', maxBytes: 50 * 1024 * 1024 },
  'video/quicktime': { type: 'video', extension: '.mov', maxBytes: 50 * 1024 * 1024 },
  'application/pdf': { type: 'file', extension: '.pdf', maxBytes: 20 * 1024 * 1024 },
  'application/msword': { type: 'file', extension: '.doc', maxBytes: 20 * 1024 * 1024 },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    type: 'file',
    extension: '.docx',
    maxBytes: 20 * 1024 * 1024
  },
  'application/vnd.ms-excel': { type: 'file', extension: '.xls', maxBytes: 20 * 1024 * 1024 },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    type: 'file',
    extension: '.xlsx',
    maxBytes: 20 * 1024 * 1024
  }
})

const startsWith = (buffer, signature, offset = 0) => (
  signature.every((byte, index) => buffer[offset + index] === byte)
)

const hasValidSignature = (mimeType, buffer) => {
  if (mimeType === 'image/jpeg') return startsWith(buffer, [0xff, 0xd8, 0xff])
  if (mimeType === 'image/png') {
    return startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  }
  if (mimeType === 'image/gif') {
    return ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))
  }
  if (mimeType === 'image/webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp'
  }
  if (mimeType === 'video/webm') return startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3])
  if (mimeType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  if (mimeType === 'application/msword' || mimeType === 'application/vnd.ms-excel') {
    return startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  }
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return startsWith(buffer, [0x50, 0x4b, 0x03, 0x04])
  }
  return false
}

const safeUnlink = async (filePath) => {
  if (!filePath) return
  try {
    await fs.promises.unlink(filePath)
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error('Unable to remove rejected upload:', error.message)
    }
  }
}

const validateUploadedFile = async (file, settings = {}) => {
  const config = mimeConfig[file?.mimetype]
  if (!file || !config) {
    const error = new Error('Định dạng file không được hỗ trợ')
    error.statusCode = 400
    throw error
  }
  const configuredLimit = Number(settings.maxFileSize)
  const maxBytes = Number.isFinite(configuredLimit)
    ? Math.min(config.maxBytes, configuredLimit)
    : config.maxBytes
  const extension = config.extension.slice(1)
  const allowedExtensions = config.type === 'image'
    ? settings.allowedImageTypes
    : config.type === 'video'
      ? settings.allowedVideoTypes
      : null
  if (Array.isArray(allowedExtensions) && !allowedExtensions.includes(extension)) {
    const error = new Error('Định dạng file đang bị tắt bởi quản trị viên')
    error.statusCode = 400
    throw error
  }
  if (file.size <= 0 || file.size > maxBytes) {
    const error = new Error('Kích thước file vượt quá giới hạn cho phép')
    error.statusCode = 413
    throw error
  }
  const handle = await fs.promises.open(file.path, 'r')
  try {
    const header = Buffer.alloc(16)
    const { bytesRead } = await handle.read(header, 0, header.length, 0)
    if (!hasValidSignature(file.mimetype, header.subarray(0, bytesRead))) {
      const error = new Error('Nội dung file không khớp với định dạng khai báo')
      error.statusCode = 400
      throw error
    }
  } finally {
    await handle.close()
  }
  return config
}

const createUpload = ({ fixedDirectory, allowedTypes } = {}) => {
  const allowed = allowedTypes ? new Set(allowedTypes) : null
  const storage = multer.diskStorage({
    destination(req, file, callback) {
      const config = mimeConfig[file.mimetype]
      const directory = fixedDirectory || `${config?.type || 'file'}s`
      const destination = path.join(uploadRoot, directory)
      fs.mkdirSync(destination, { recursive: true })
      callback(null, destination)
    },
    filename(req, file, callback) {
      const extension = mimeConfig[file.mimetype]?.extension
      if (!extension) return callback(new Error('Định dạng file không được hỗ trợ'))
      callback(null, `${crypto.randomUUID()}${extension}`)
    }
  })

  return multer({
    storage,
    limits: {
      fileSize: 50 * 1024 * 1024,
      files: 5,
      fields: 20,
      parts: 25
    },
    fileFilter(req, file, callback) {
      const config = mimeConfig[file.mimetype]
      if (!config || (allowed && !allowed.has(config.type))) {
        return callback(new Error('Định dạng file không được hỗ trợ'), false)
      }
      callback(null, true)
    }
  })
}

module.exports = {
  createUpload,
  hasValidSignature,
  mimeConfig,
  safeUnlink,
  validateUploadedFile
}
