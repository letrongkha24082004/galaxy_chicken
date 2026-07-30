const express = require('express')
const { getConnection, sql } = require('../config/database')
const authMiddleware = require('../middleware/auth')
const { createRateLimiter } = require('../middleware/rateLimit')
const { validate, validateId } = require('../middleware/validate')
const { blockPredicate } = require('../services/contentAccess')
const { ProfileUpdateError, normalizeProfilePatch } = require('../services/profileUpdate')

const router = express.Router()

router.use(authMiddleware)

router.get('/me', async (req, res) => {
  try {
    const pool = await getConnection()
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT UserId, Email, FullName, Username, Avatar, CoverImage, Bio, Location,
               Website, DateOfBirth, Gender, Phone, Workplace, Education, CreatedAt
        FROM Users
        WHERE UserId = @userId AND IsActive = 1
      `)
    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' })
    }
    res.json(result.recordset[0])
  } catch (error) {
    console.error('Unable to get current user:', error)
    res.status(500).json({ message: 'Lỗi server' })
  }
})

const profileInputTypes = {
  fullName: sql.NVarChar(100),
  bio: sql.NVarChar(500),
  location: sql.NVarChar(100),
  website: sql.NVarChar(255),
  dateOfBirth: sql.Date,
  gender: sql.NVarChar(20),
  phone: sql.NVarChar(20),
  workplace: sql.NVarChar(255),
  education: sql.NVarChar(255)
}

const updateCurrentUser = async (req, res) => {
  try {
    const updates = normalizeProfilePatch(req.body)
    if (updates.length === 0) {
      return res.status(400).json({ message: 'Không có trường hồ sơ hợp lệ để cập nhật' })
    }

    const pool = await getConnection()
    const request = pool.request().input('userId', sql.Int, req.user.userId)
    for (const update of updates) {
      request.input(update.field, profileInputTypes[update.field], update.value)
    }

    const result = await request.query(`
        UPDATE Users
        SET ${updates.map(update => `${update.column} = @${update.field}`).join(',\n            ')},
            UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `)
    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' })
    }
    res.json({ message: 'Cập nhật thành công' })
  } catch (error) {
    if (error instanceof ProfileUpdateError) {
      return res.status(422).json({ message: 'Dữ liệu hồ sơ không hợp lệ' })
    }
    console.error('Unable to update user:', error)
    res.status(500).json({ message: 'Lỗi server' })
  }
}

router.patch('/me', validate('updateProfile'), updateCurrentUser)
router.put('/me', validate('updateProfile'), updateCurrentUser)

// Kept as an explicit tombstone so old clients cannot use the weaker duplicate flow.
router.put('/change-password', (req, res) => {
  res.status(410).json({
    message: 'Endpoint đã ngừng sử dụng; hãy dùng /api/auth/change-password'
  })
})

const updateProfileMedia = (column, bodyField, responseField) => async (req, res) => {
  try {
    const requestedValue = String(req.body[bodyField] || '').trim()
    if (!requestedValue || requestedValue.length > 500) {
      return res.status(400).json({ message: 'Đường dẫn media không hợp lệ' })
    }
    const pool = await getConnection()
    const ownedMedia = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('media', sql.NVarChar(500), requestedValue)
      .query(`
        SELECT TOP 1 FileName
        FROM MediaFiles
        WHERE UserId = @userId
          AND (FileUrl = @media OR FileName = @media)
      `)
    if (!ownedMedia.recordset[0]) {
      return res.status(403).json({ message: 'Bạn không sở hữu media này' })
    }
    const mediaFileName = ownedMedia.recordset[0].FileName
    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('media', sql.NVarChar(500), mediaFileName)
      .query(`
        UPDATE Users
        SET ${column} = @media, UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `)
    res.json({ message: 'Cập nhật thành công', [responseField]: mediaFileName })
  } catch (error) {
    console.error(`Unable to update ${column}:`, error)
    res.status(500).json({ message: 'Lỗi server' })
  }
}

router.put('/avatar', createRateLimiter('uploadAvatar'), updateProfileMedia('Avatar', 'avatar', 'avatar'))
router.put('/cover', createRateLimiter('uploadAvatar'), updateProfileMedia('CoverImage', 'coverImage', 'coverImage'))

router.put('/contact', async (req, res) => {
  try {
    const requestedEmail = String(req.body.email || '').trim().toLowerCase()
    const phone = req.body.phone == null ? null : String(req.body.phone).trim()
    if (phone && phone.length > 20) {
      return res.status(400).json({ message: 'Số điện thoại quá dài' })
    }

    const pool = await getConnection()
    const current = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT Email FROM Users WHERE UserId = @userId')
    if (!current.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' })
    }
    if (requestedEmail && requestedEmail !== String(current.recordset[0].Email).toLowerCase()) {
      return res.status(409).json({
        message: 'Đổi email phải hoàn tất quy trình OTP tại /api/auth/change-email'
      })
    }

    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('phone', sql.NVarChar(20), phone)
      .query(`
        UPDATE Users
        SET Phone = @phone, UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `)
    res.json({ success: true, message: 'Cập nhật thành công' })
  } catch (error) {
    console.error('Unable to update contact:', error)
    res.status(500).json({ message: 'Lỗi server' })
  }
})

router.get('/search/:query', createRateLimiter('search'), async (req, res) => {
  try {
    const query = String(req.params.query || '').trim().slice(0, 100)
    if (!query) return res.json([])
    const pool = await getConnection()
    const result = await pool.request()
      .input('query', sql.NVarChar(102), `%${query}%`)
      .input('viewerId', sql.Int, req.user.userId)
      .query(`
        SELECT TOP 30 UserId, FullName, Username, Avatar, Bio
        FROM Users
        WHERE (FullName LIKE @query OR Username LIKE @query)
          AND UserId <> @viewerId
          AND IsActive = 1
          AND ${blockPredicate('Users.UserId')}
        ORDER BY FullName, UserId
      `)
    res.json(result.recordset)
  } catch (error) {
    console.error('Unable to search users:', error)
    res.status(500).json({ message: 'Lỗi server' })
  }
})

router.get('/:userId', validateId('userId'), async (req, res) => {
  try {
    const pool = await getConnection()
    const result = await pool.request()
      .input('targetUserId', sql.Int, req.params.userId)
      .input('viewerId', sql.Int, req.user.userId)
      .query(`
        SELECT userAccount.UserId, userAccount.FullName, userAccount.Username,
               userAccount.Avatar, userAccount.CoverImage, userAccount.Bio,
               userAccount.Location, userAccount.Workplace, userAccount.Education,
               CASE
                 WHEN userAccount.UserId = @viewerId
                   OR ISNULL(settings.ShowOnlineStatus, 1) = 1
                 THEN userAccount.IsOnline ELSE CAST(0 AS BIT)
               END AS IsOnline,
               CASE
                 WHEN userAccount.UserId = @viewerId
                   OR ISNULL(settings.ShowOnlineStatus, 1) = 1
                 THEN userAccount.LastSeen ELSE NULL
               END AS LastSeen,
               userAccount.CreatedAt
        FROM Users userAccount
        LEFT JOIN UserSettings settings ON settings.UserId = userAccount.UserId
        WHERE userAccount.UserId = @targetUserId
          AND userAccount.IsActive = 1
          AND ${blockPredicate('userAccount.UserId')}
      `)
    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng' })
    }
    res.json(result.recordset[0])
  } catch (error) {
    console.error('Unable to get user:', error)
    res.status(500).json({ message: 'Lỗi server' })
  }
})

module.exports = router
