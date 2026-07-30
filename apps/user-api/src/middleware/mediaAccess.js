const { getConnection, sql } = require('../config/database')
const {
  blockPredicate,
  postAccessPredicate,
  storyAccessPredicate
} = require('../services/contentAccess')

const mediaAccess = async (req, res, next) => {
  try {
    const relativePath = String(req.path || '').replace(/\\/g, '/')
    if (!relativePath.startsWith('/') || relativePath.includes('..')) {
      return res.status(400).json({ message: 'Đường dẫn media không hợp lệ' })
    }
    const fileUrl = `/uploads${relativePath}`
    const viewerId = req.user.userId
    const pool = await getConnection()
    const result = await pool.request()
      .input('fileUrl', sql.NVarChar(500), fileUrl)
      .input('viewerId', sql.Int, viewerId)
      .query(`
        SELECT TOP 1 1 AS Allowed
        FROM (
          SELECT mf.FileUrl
          FROM MediaFiles mf
          WHERE mf.FileUrl = @fileUrl AND mf.UserId = @viewerId

          UNION ALL

          SELECT pm.MediaUrl
          FROM PostMedia pm
          INNER JOIN Posts p ON p.PostId = pm.PostId
          WHERE pm.MediaUrl = @fileUrl
            AND ${postAccessPredicate('p')}

          UNION ALL

          SELECT s.MediaUrl
          FROM Stories s
          WHERE s.MediaUrl = @fileUrl
            AND ${storyAccessPredicate('s')}

          UNION ALL

          SELECT mm.MediaUrl
          FROM MessageMedia mm
          INNER JOIN Messages m ON m.MessageId = mm.MessageId
          INNER JOIN ConversationParticipants cp
            ON cp.ConversationId = m.ConversationId
           AND cp.UserId = @viewerId
           AND cp.LeftAt IS NULL
          WHERE mm.MediaUrl = @fileUrl AND m.IsDeleted = 0

          UNION ALL

          SELECT m.Content
          FROM Messages m
          INNER JOIN ConversationParticipants cp
            ON cp.ConversationId = m.ConversationId
           AND cp.UserId = @viewerId
           AND cp.LeftAt IS NULL
          WHERE m.Content = @fileUrl
            AND m.MessageType IN ('image', 'video', 'file', 'voice')
            AND m.IsDeleted = 0

          UNION ALL

          SELECT v.VideoUrl
          FROM Videos v
          WHERE v.VideoUrl = @fileUrl
            AND v.IsActive = 1
            AND ${blockPredicate('v.UserId')}

          UNION ALL

          SELECT u.Avatar
          FROM Users u
          WHERE (u.Avatar = @fileUrl OR CONCAT('/uploads/images/', u.Avatar) = @fileUrl)
            AND u.IsActive = 1
            AND ${blockPredicate('u.UserId')}

          UNION ALL

          SELECT u.CoverImage
          FROM Users u
          WHERE (u.CoverImage = @fileUrl OR CONCAT('/uploads/images/', u.CoverImage) = @fileUrl)
            AND u.IsActive = 1
            AND ${blockPredicate('u.UserId')}

          UNION ALL

          SELECT ac.MediaUrl
          FROM AdCreatives ac
          INNER JOIN AdCampaigns campaign ON campaign.CampaignId = ac.CampaignId
          WHERE ac.MediaUrl = @fileUrl
            AND ac.IsActive = 1
            AND campaign.Status = 'active'

          UNION ALL

          SELECT systemAd.ImageUrl
          FROM SystemAds systemAd
          WHERE systemAd.ImageUrl = @fileUrl
            AND systemAd.Status = 'active'
            AND (systemAd.StartDate IS NULL OR systemAd.StartDate <= GETDATE())
            AND (systemAd.EndDate IS NULL OR systemAd.EndDate >= GETDATE())
        ) accessibleMedia
      `)

    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Media không tồn tại hoặc bạn không có quyền xem' })
    }
    res.setHeader('Cache-Control', 'private, max-age=300')
    next()
  } catch (error) {
    next(error)
  }
}

module.exports = mediaAccess
