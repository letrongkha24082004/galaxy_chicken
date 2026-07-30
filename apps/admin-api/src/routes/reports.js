const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission } = require('../middleware/adminAuth');

// Lấy hàng đợi báo cáo (Report Queue)
router.get('/', adminAuth, requirePermission('manage_reports'), async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const status = String(req.query.status || 'pending').slice(0, 20);
    const type = req.query.type ? String(req.query.type).slice(0, 50) : null;
    const offset = (page - 1) * limit;
    const pool = await getConnection();

    const result = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .input('type', sql.NVarChar(50), type)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
      SELECT r.*,
        reporter.FullName as ReporterName, reporter.Avatar as ReporterAvatar,
        reported.FullName as ReportedUserName, reported.Avatar as ReportedUserAvatar,
        p.Content as PostContent,
        c.Content as CommentContent
      FROM Reports r
      LEFT JOIN Users reporter ON r.ReporterId = reporter.UserId
      LEFT JOIN Users reported ON r.ReportedUserId = reported.UserId
      LEFT JOIN Posts p ON r.PostId = p.PostId
      LEFT JOIN Comments c ON r.CommentId = c.CommentId
      WHERE r.Status = @status AND (@type IS NULL OR r.ReportType = @type)
      ORDER BY r.CreatedAt DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const countResult = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .input('type', sql.NVarChar(50), type)
      .query(`
        SELECT COUNT(*) as total
        FROM Reports r
        WHERE r.Status = @status AND (@type IS NULL OR r.ReportType = @type)
      `);

    // Thống kê theo loại
    const stats = await pool.request().query(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN Status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN Status = 'resolved' THEN 1 ELSE 0 END) as resolved,
        SUM(CASE WHEN Status = 'rejected' THEN 1 ELSE 0 END) as rejected
      FROM Reports
    `);

    res.json({
      success: true,
      reports: result.recordset,
      stats: stats.recordset[0],
      pagination: {
        page,
        limit,
        total: countResult.recordset[0].total
      }
    });
  } catch (error) {
    console.error('Get reports error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xem chi tiết report (Review Interface)
router.get('/:id', adminAuth, requirePermission('manage_reports'), async (req, res) => {
  try {
    const { id } = req.params;
    const pool = await getConnection();

    const report = await pool.request()
      .input('reportId', id)
      .query(`
        SELECT r.*,
          reporter.FullName as ReporterName, reporter.Email as ReporterEmail,
          reported.FullName as ReportedUserName, reported.Email as ReportedUserEmail,
          reviewer.FullName as ReviewerName
        FROM Reports r
        LEFT JOIN Users reporter ON r.ReporterId = reporter.UserId
        LEFT JOIN Users reported ON r.ReportedUserId = reported.UserId
        LEFT JOIN Users reviewer ON r.ReviewedBy = reviewer.UserId
        WHERE r.ReportId = @reportId
      `);

    if (!report.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Report không tồn tại' });
    }

    // Lấy nội dung bị report
    let content = null;
    const r = report.recordset[0];

    if (r.PostId) {
      const post = await pool.request()
        .input('postId', r.PostId)
        .query(`
          SELECT p.*, u.FullName, u.Avatar
          FROM Posts p
          LEFT JOIN Users u ON p.UserId = u.UserId
          WHERE p.PostId = @postId
        `);
      const media = await pool.request()
        .input('postId', sql.Int, r.PostId)
        .query('SELECT MediaUrl FROM PostMedia WHERE PostId = @postId ORDER BY MediaId');
      content = {
        type: 'post',
        data: post.recordset[0]
          ? { ...post.recordset[0], Media: media.recordset }
          : null
      };
    } else if (r.CommentId) {
      const comment = await pool.request()
        .input('commentId', r.CommentId)
        .query(`
          SELECT c.*, u.FullName, u.Avatar
          FROM Comments c
          LEFT JOIN Users u ON c.UserId = u.UserId
          WHERE c.CommentId = @commentId
        `);
      content = { type: 'comment', data: comment.recordset[0] };
    } else if (r.MessageId) {
      const message = await pool.request()
        .input('messageId', sql.Int, r.MessageId)
        .query(`
          SELECT m.MessageId, m.Content, m.MessageType, m.CreatedAt, m.IsDeleted,
                 u.UserId, u.FullName, u.Avatar
          FROM Messages m
          INNER JOIN Users u ON u.UserId = m.SenderId
          WHERE m.MessageId = @messageId
        `);
      const media = await pool.request()
        .input('messageId', sql.Int, r.MessageId)
        .query('SELECT MediaUrl, MediaType FROM MessageMedia WHERE MessageId = @messageId');
      content = {
        type: 'message',
        data: message.recordset[0]
          ? { ...message.recordset[0], Media: media.recordset }
          : null
      };
    } else if (r.StoryId) {
      const story = await pool.request()
        .input('storyId', sql.Int, r.StoryId)
        .query(`
          SELECT s.StoryId, s.Caption AS Content, s.MediaUrl, s.MediaType,
                 s.CreatedAt, s.ExpiresAt, s.IsDeleted,
                 u.UserId, u.FullName, u.Avatar
          FROM Stories s
          INNER JOIN Users u ON u.UserId = s.UserId
          WHERE s.StoryId = @storyId
        `);
      content = { type: 'story', data: story.recordset[0] };
    }

    // Lịch sử vi phạm của user bị report
    const violations = await pool.request()
      .input('userId', r.ReportedUserId)
      .query(`
        SELECT TOP 5 * FROM UserViolations 
        WHERE UserId = @userId ORDER BY CreatedAt DESC
      `);

    res.json({
      success: true,
      report: r,
      content,
      userViolations: violations.recordset
    });
  } catch (error) {
    console.error('Get report detail error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xử lý report (Giữ/Xóa/Làm mờ)
router.post('/:id/resolve', adminAuth, requirePermission('manage_reports'), async (req, res) => {
  const reportId = Number(req.params.id);
  const action = String(req.body.action || '');
  const resolution = typeof req.body.resolution === 'string'
    ? req.body.resolution.trim().slice(0, 500)
    : '';
  const penaltyType = req.body.penaltyType ? String(req.body.penaltyType).slice(0, 50) : null;
  const penaltyDuration = Number(req.body.penaltyDuration);
  if (!Number.isInteger(reportId) || reportId <= 0 || !['keep', 'delete', 'reject'].includes(action)) {
    return res.status(400).json({ success: false, message: 'Yêu cầu xử lý không hợp lệ' });
  }
  if (penaltyType && !['warning', 'ban'].includes(penaltyType)) {
    return res.status(400).json({ success: false, message: 'Hình thức xử phạt không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const report = await transaction.request()
      .input('reportId', sql.Int, reportId)
      .query(`
        SELECT * FROM Reports WITH (UPDLOCK, HOLDLOCK)
        WHERE ReportId = @reportId AND Status = 'pending'
      `);

    if (!report.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Report không tồn tại' });
    }

    const r = report.recordset[0];

    if (action === 'delete' && penaltyType === 'ban' && r.ReportedUserId) {
      const protectedAdmin = await transaction.request()
        .input('userId', sql.Int, r.ReportedUserId)
        .query(`
          SELECT a.AdminId, a.Role
          FROM AdminUsers a WITH (UPDLOCK, HOLDLOCK)
          WHERE a.UserId = @userId
            AND a.IsActive = 1
        `);
      if (protectedAdmin.recordset[0]) {
        await transaction.rollback();
        return res.status(409).json({
          success: false,
          message: 'Phải thu hồi quyền admin trước khi khóa tài khoản này'
        });
      }
    }

    // Thực hiện action
    if (action === 'delete') {
      if (r.PostId) {
        await transaction.request()
          .input('postId', sql.Int, r.PostId)
          .query('UPDATE Posts SET IsDeleted = 1 WHERE PostId = @postId');
      } else if (r.CommentId) {
        await transaction.request()
          .input('commentId', sql.Int, r.CommentId)
          .query('UPDATE Comments SET IsDeleted = 1 WHERE CommentId = @commentId');
      } else if (r.MessageId) {
        await transaction.request()
          .input('messageId', sql.Int, r.MessageId)
          .query(`
            UPDATE Messages
            SET IsDeleted = 1, DeletedAt = GETDATE()
            WHERE MessageId = @messageId
          `);
      } else if (r.StoryId) {
        await transaction.request()
          .input('storyId', sql.Int, r.StoryId)
          .query('UPDATE Stories SET IsDeleted = 1 WHERE StoryId = @storyId');
      }

      // Ghi vi phạm cho user
      if (penaltyType && r.ReportedUserId) {
        const validDuration = Number.isFinite(penaltyDuration) && penaltyDuration > 0
          ? Math.min(penaltyDuration, 3650)
          : null;
        const expiresAt = validDuration ? new Date(Date.now() + validDuration * 24 * 60 * 60 * 1000) : null;
        await transaction.request()
          .input('userId', sql.Int, r.ReportedUserId)
          .input('type', sql.NVarChar(50), penaltyType)
          .input('desc', sql.NVarChar(500), resolution || r.Reason)
          .input('penalty', sql.NVarChar(255), penaltyType === 'ban' ? `Ban ${validDuration || 'vĩnh viễn'} ngày` : 'Cảnh cáo')
          .input('expiresAt', sql.DateTime, expiresAt)
          .input('issuedBy', sql.Int, req.userId)
          .query(`
            INSERT INTO UserViolations (UserId, ViolationType, Description, Penalty, PenaltyExpiresAt, IssuedBy)
            VALUES (@userId, @type, @desc, @penalty, @expiresAt, @issuedBy)
          `);

        // Nếu ban thì khóa tài khoản
        if (penaltyType === 'ban') {
          await transaction.request()
            .input('userId', sql.Int, r.ReportedUserId)
            .input('suspendedUntil', sql.DateTime, expiresAt)
            .query(`
              UPDATE Users
              SET IsActive = 0, IsOnline = 0, TokenVersion = TokenVersion + 1,
                  SuspendedUntil = @suspendedUntil, UpdatedAt = GETDATE()
              WHERE UserId = @userId
            `);
        }
      }
    }

    // Cập nhật report status
    await transaction.request()
      .input('reportId', sql.Int, reportId)
      .input('status', sql.NVarChar(20), action === 'reject' ? 'rejected' : 'resolved')
      .input('resolution', sql.NVarChar(500), resolution || `Action: ${action}`)
      .input('reviewedBy', sql.Int, req.userId)
      .query(`
        UPDATE Reports 
        SET Status = @status, Resolution = @resolution, ReviewedBy = @reviewedBy, ReviewedAt = GETDATE()
        WHERE ReportId = @reportId
      `);

    // Audit log
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, reportId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ action, resolution, penaltyType }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'RESOLVE_REPORT', 'Report', @entityId, @newValue, @ip)
      `);

    await transaction.commit();
    res.json({ success: true, message: 'Đã xử lý báo cáo' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Resolve report error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xóa hàng loạt (Mass Action)
router.post('/mass-action', adminAuth, requirePermission('manage_reports'), async (req, res) => {
  let transaction;
  try {
    const action = String(req.body.action || '');
    const reportIds = [...new Set((Array.isArray(req.body.reportIds) ? req.body.reportIds : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0))];
    if (!['resolve', 'reject'].includes(action) || reportIds.length === 0 || reportIds.length > 100) {
      return res.status(400).json({ success: false, message: 'Danh sách báo cáo không hợp lệ' });
    }
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const request = transaction.request()
      .input('status', sql.NVarChar(20), action === 'reject' ? 'rejected' : 'resolved')
      .input('resolution', sql.NVarChar(500), `Mass action: ${action}`)
      .input('reviewedBy', sql.Int, req.userId);
    const reportPlaceholders = reportIds.map((reportId, index) => {
      const parameterName = `reportId${index}`;
      request.input(parameterName, sql.Int, reportId);
      return `@${parameterName}`;
    });
    const result = await request.query(`
        UPDATE Reports
        SET Status = @status, Resolution = @resolution,
            ReviewedBy = @reviewedBy, ReviewedAt = GETDATE()
        WHERE Status = 'pending'
          AND ReportId IN (${reportPlaceholders.join(', ')})
      `);

    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ action, reportIds }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, NewValue, IpAddress)
        VALUES (@adminId, 'MASS_RESOLVE_REPORTS', 'Report', @newValue, @ip)
      `);
    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: `Đã xử lý ${result.rowsAffected[0]} báo cáo` });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
