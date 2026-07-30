const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validate, validatePagination, validateId } = require('../middleware/validate');
const { asyncHandler, NotFoundError, AuthorizationError } = require('../middleware/errorHandler');
const { postAccessPredicate, storyAccessPredicate } = require('../services/contentAccess');

// Tạo báo cáo vi phạm
router.post('/', 
  authMiddleware, 
  createRateLimiter('report'),
  validate('createReport'),
  asyncHandler(async (req, res) => {
    const { reportType } = req.body;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 500) : null;
    const entityIds = {
      reportedUserId: req.body.reportedUserId == null ? null : Number(req.body.reportedUserId),
      postId: req.body.postId == null ? null : Number(req.body.postId),
      commentId: req.body.commentId == null ? null : Number(req.body.commentId),
      messageId: req.body.messageId == null ? null : Number(req.body.messageId),
      storyId: req.body.storyId == null ? null : Number(req.body.storyId)
    };
    
    const selectedEntities = Object.entries(entityIds)
      .filter(([, value]) => value != null);
    if (selectedEntities.length !== 1 ||
        !Number.isInteger(selectedEntities[0]?.[1]) ||
        selectedEntities[0][1] <= 0) {
      return res.status(400).json({ 
        success: false, 
        message: 'Mỗi báo cáo phải chọn đúng một nội dung hợp lệ'
      });
    }

    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      let reportedUserId = entityIds.reportedUserId;
      let target;

      if (entityIds.reportedUserId) {
        target = await transaction.request()
          .input('entityId', sql.Int, entityIds.reportedUserId)
          .query('SELECT UserId FROM Users WHERE UserId = @entityId AND IsActive = 1');
      } else if (entityIds.postId) {
        target = await transaction.request()
          .input('entityId', sql.Int, entityIds.postId)
          .input('userId', sql.Int, req.user.userId)
          .query(`
            SELECT p.UserId
            FROM Posts p
            WHERE p.PostId = @entityId
              AND ${postAccessPredicate('p', 'userId')}
          `);
      } else if (entityIds.commentId) {
        target = await transaction.request()
          .input('entityId', sql.Int, entityIds.commentId)
          .input('userId', sql.Int, req.user.userId)
          .query(`
            SELECT comment.UserId
            FROM Comments comment
            INNER JOIN Posts p ON p.PostId = comment.PostId
            WHERE comment.CommentId = @entityId
              AND comment.IsDeleted = 0
              AND ${postAccessPredicate('p', 'userId')}
          `);
      } else if (entityIds.messageId) {
        target = await transaction.request()
          .input('entityId', sql.Int, entityIds.messageId)
          .input('userId', sql.Int, req.user.userId)
          .query(`
            SELECT message.SenderId AS UserId
            FROM Messages message
            INNER JOIN ConversationParticipants participant
              ON participant.ConversationId = message.ConversationId
             AND participant.UserId = @userId
             AND participant.LeftAt IS NULL
            WHERE message.MessageId = @entityId AND message.IsDeleted = 0
          `);
      } else {
        target = await transaction.request()
          .input('entityId', sql.Int, entityIds.storyId)
          .input('userId', sql.Int, req.user.userId)
          .query(`
            SELECT story.UserId
            FROM Stories story
            WHERE story.StoryId = @entityId
              AND ${storyAccessPredicate('story', 'userId')}
          `);
      }

      if (!target.recordset[0]) {
        await transaction.rollback();
        return res.status(404).json({ success: false, message: 'Nội dung không tồn tại hoặc không thể truy cập' });
      }
      reportedUserId = Number(target.recordset[0].UserId);
      if (reportedUserId === req.user.userId) {
        await transaction.rollback();
        return res.status(400).json({ success: false, message: 'Không thể báo cáo nội dung của chính mình' });
      }

      // Kiểm tra đã báo cáo chưa
      const existingReport = await transaction.request()
      .input('reporterId', sql.Int, req.user.userId)
      .input('reportedUserId', sql.Int, entityIds.reportedUserId)
      .input('postId', sql.Int, entityIds.postId)
      .input('commentId', sql.Int, entityIds.commentId)
      .input('messageId', sql.Int, entityIds.messageId)
      .input('storyId', sql.Int, entityIds.storyId)
      .query(`
        SELECT ReportId FROM Reports WITH (UPDLOCK, HOLDLOCK)
        WHERE ReporterId = @reporterId 
          AND Status = 'pending'
          AND (
            (@reportedUserId IS NOT NULL AND ReportedUserId = @reportedUserId)
            OR (@postId IS NOT NULL AND PostId = @postId)
            OR (@commentId IS NOT NULL AND CommentId = @commentId)
            OR (@messageId IS NOT NULL AND MessageId = @messageId)
            OR (@storyId IS NOT NULL AND StoryId = @storyId)
          )
      `);

      if (existingReport.recordset.length > 0) {
        await transaction.rollback();
        return res.status(409).json({ 
          success: false, 
          message: 'Bạn đã báo cáo nội dung này rồi' 
        });
      }

      const result = await transaction.request()
      .input('reporterId', sql.Int, req.user.userId)
      .input('reportedUserId', sql.Int, reportedUserId)
      .input('postId', sql.Int, entityIds.postId)
      .input('commentId', sql.Int, entityIds.commentId)
      .input('messageId', sql.Int, entityIds.messageId)
      .input('storyId', sql.Int, entityIds.storyId)
      .input('reportType', sql.NVarChar(50), reportType)
      .input('reason', sql.NVarChar(500), reason)
      .query(`
        INSERT INTO Reports (ReporterId, ReportedUserId, PostId, CommentId, MessageId, StoryId, ReportType, Reason, Status, CreatedAt)
        OUTPUT INSERTED.*
        VALUES (@reporterId, @reportedUserId, @postId, @commentId, @messageId, @storyId, @reportType, @reason, 'pending', GETDATE())
      `);

      await transaction.commit();
      res.status(201).json({
        success: true,
        message: 'Đã gửi báo cáo. Chúng tôi sẽ xem xét trong thời gian sớm nhất.',
        report: result.recordset[0]
      });
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }
  })
);

// Lấy danh sách báo cáo của user (để xem trạng thái)
router.get('/my-reports', 
  authMiddleware, 
  validatePagination,
  asyncHandler(async (req, res) => {
    const { limit, offset } = req.pagination;
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', req.user.userId)
      .input('limit', limit)
      .input('offset', offset)
      .query(`
        SELECT 
          r.*,
          u.FullName as ReportedUserName,
          p.Content as PostContent
        FROM Reports r
        LEFT JOIN Users u ON r.ReportedUserId = u.UserId
        LEFT JOIN Posts p ON r.PostId = p.PostId
        WHERE r.ReporterId = @userId
        ORDER BY r.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json({
      success: true,
      reports: result.recordset
    });
  })
);

// Block user
router.post('/block/:userId', 
  authMiddleware, 
  createRateLimiter('block'),
  validateId('userId'),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const reason = typeof req.body.reason === 'string' ? req.body.reason.trim().slice(0, 255) : null;

    if (parseInt(userId) === req.user.userId) {
      return res.status(400).json({ success: false, message: 'Không thể tự chặn mình' });
    }

    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

      const target = await transaction.request()
        .input('blockedUserId', sql.Int, userId)
        .query('SELECT UserId FROM Users WHERE UserId = @blockedUserId AND IsActive = 1');
      if (!target.recordset[0]) {
        await transaction.rollback();
        return res.status(404).json({ success: false, message: 'Người dùng không tồn tại' });
      }

      // Kiểm tra đã block chưa
      const existing = await transaction.request()
        .input('userId', sql.Int, req.user.userId)
        .input('blockedUserId', sql.Int, userId)
        .query(`
          SELECT BlockId
          FROM BlockedUsers WITH (UPDLOCK, HOLDLOCK)
          WHERE UserId = @userId AND BlockedUserId = @blockedUserId
        `);

      if (existing.recordset.length > 0) {
        await transaction.rollback();
        return res.status(409).json({ success: false, message: 'Đã chặn người dùng này rồi' });
      }

      await transaction.request()
        .input('userId', sql.Int, req.user.userId)
        .input('blockedUserId', sql.Int, userId)
        .input('reason', sql.NVarChar(255), reason)
        .query(`
          INSERT INTO BlockedUsers (UserId, BlockedUserId, Reason, CreatedAt)
          VALUES (@userId, @blockedUserId, @reason, GETDATE());

          DELETE FROM Friendships 
          WHERE (RequesterId = @userId AND AddresseeId = @blockedUserId)
             OR (RequesterId = @blockedUserId AND AddresseeId = @userId);

          DELETE FROM Followers 
          WHERE (FollowerId = @userId AND FollowingId = @blockedUserId)
             OR (FollowerId = @blockedUserId AND FollowingId = @userId);
        `);

      await transaction.commit();
      res.json({ success: true, message: 'Đã chặn người dùng' });
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }
  })
);

// Unblock user
router.delete('/block/:userId', 
  authMiddleware, 
  validateId('userId'),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const pool = await getConnection();

    await pool.request()
      .input('userId', req.user.userId)
      .input('blockedUserId', userId)
      .query('DELETE FROM BlockedUsers WHERE UserId = @userId AND BlockedUserId = @blockedUserId');

    res.json({ success: true, message: 'Đã bỏ chặn người dùng' });
  })
);

// Lấy danh sách đã block
router.get('/blocked', 
  authMiddleware, 
  validatePagination,
  asyncHandler(async (req, res) => {
    const { limit, offset } = req.pagination;
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', req.user.userId)
      .input('limit', limit)
      .input('offset', offset)
      .query(`
        SELECT 
          b.BlockId, b.Reason, b.CreatedAt,
          u.UserId, u.FullName, u.Username, u.Avatar
        FROM BlockedUsers b
        INNER JOIN Users u ON b.BlockedUserId = u.UserId
        WHERE b.UserId = @userId
        ORDER BY b.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json({
      success: true,
      blockedUsers: result.recordset
    });
  })
);

module.exports = router;
