const express = require('express')
const { getConnection, sql } = require('../config/database')
const authMiddleware = require('../middleware/auth')
const { validate } = require('../middleware/validate')

const router = express.Router()

const SETTING_FIELDS = Object.freeze({
  language: { column: 'Language', type: sql.NVarChar(10) },
  theme: { column: 'Theme', type: sql.NVarChar(20) },
  notifyLikes: { column: 'NotifyLikes', type: sql.Bit },
  notifyComments: { column: 'NotifyComments', type: sql.Bit },
  notifyFriendRequests: { column: 'NotifyFriendRequests', type: sql.Bit },
  notifyMessages: { column: 'NotifyMessages', type: sql.Bit },
  emailNotifications: { column: 'EmailNotifications', type: sql.Bit },
  showOnlineStatus: { column: 'ShowOnlineStatus', type: sql.Bit },
  allowMessagesFrom: { column: 'AllowMessagesFrom', type: sql.NVarChar(20) }
})

const selectSettings = `
  SELECT
    Language AS language,
    Theme AS theme,
    NotifyLikes AS notifyLikes,
    NotifyComments AS notifyComments,
    NotifyFriendRequests AS notifyFriendRequests,
    NotifyMessages AS notifyMessages,
    EmailNotifications AS emailNotifications,
    ShowOnlineStatus AS showOnlineStatus,
    AllowMessagesFrom AS allowMessagesFrom,
    TwoFactorEnabled AS twoFactorEnabled
  FROM UserSettings
  WHERE UserId = @userId
`

router.use(authMiddleware)

router.get('/', async (req, res, next) => {
  try {
    const pool = await getConnection()
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF NOT EXISTS (
          SELECT 1 FROM UserSettings WITH (UPDLOCK, HOLDLOCK)
          WHERE UserId = @userId
        )
        BEGIN
          INSERT INTO UserSettings (UserId) VALUES (@userId);
        END;
        ${selectSettings};
        COMMIT TRANSACTION;
      `)
    res.json({ success: true, settings: result.recordset[0] })
  } catch (error) {
    next(error)
  }
})

router.patch('/', validate('updateSettings'), async (req, res, next) => {
  try {
    const updates = Object.entries(req.body)
      .filter(([field]) => SETTING_FIELDS[field])
      .map(([field, value]) => ({ field, value, ...SETTING_FIELDS[field] }))
    if (updates.length === 0) {
      return res.status(400).json({ message: 'Không có cài đặt hợp lệ để cập nhật' })
    }

    const pool = await getConnection()
    const request = pool.request().input('userId', sql.Int, req.user.userId)
    for (const update of updates) {
      request.input(update.field, update.type, update.value)
    }
    const result = await request.query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;
      IF NOT EXISTS (
        SELECT 1 FROM UserSettings WITH (UPDLOCK, HOLDLOCK)
        WHERE UserId = @userId
      )
      BEGIN
        INSERT INTO UserSettings (UserId) VALUES (@userId);
      END;
      UPDATE UserSettings
      SET ${updates.map((update) => `${update.column} = @${update.field}`).join(',\n          ')},
          UpdatedAt = GETDATE()
      WHERE UserId = @userId;
      ${selectSettings};
      COMMIT TRANSACTION;
    `)
    res.json({ success: true, settings: result.recordset[0] })
  } catch (error) {
    next(error)
  }
})

module.exports = router
