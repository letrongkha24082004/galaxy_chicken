const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission } = require('../middleware/adminAuth');

function parsePositiveId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 && String(id) === String(value) ? id : null;
}

router.get('/', adminAuth, requirePermission('delete_posts'), async (req, res) => {
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
  const offset = (page - 1) * limit;
  const search = String(req.query.search || '').trim().slice(0, 1000);
  const status = ['active', 'deleted'].includes(req.query.status) ? req.query.status : null;
  const userId = req.query.userId === undefined ? null : parsePositiveId(String(req.query.userId));
  if (req.query.userId !== undefined && userId === null) {
    return res.status(400).json({ success: false, message: 'User ID không hợp lệ' });
  }

  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('limit', sql.Int, limit)
      .input('offset', sql.Int, offset)
      .input('search', sql.NVarChar(1002), search ? `%${search}%` : null)
      .input('status', sql.NVarChar(20), status)
      .input('userId', sql.Int, userId)
      .query(`
        SELECT p.PostId, p.Content, p.Privacy, p.IsDeleted, p.CreatedAt,
          u.UserId, u.FullName, u.Username, u.Avatar,
          (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) AS ReactionCount,
          (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId) AS CommentCount,
          (SELECT COUNT(*) FROM Reports WHERE PostId = p.PostId) AS ReportCount,
          (SELECT TOP 1 MediaUrl FROM PostMedia WHERE PostId = p.PostId ORDER BY SortOrder) AS MediaUrl
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        WHERE (@search IS NULL OR p.Content LIKE @search)
          AND (
            @status IS NULL
            OR (@status = 'active' AND p.IsDeleted = 0)
            OR (@status = 'deleted' AND p.IsDeleted = 1)
          )
          AND (@userId IS NULL OR p.UserId = @userId)
        ORDER BY p.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    const countResult = await pool.request()
      .input('search', sql.NVarChar(1002), search ? `%${search}%` : null)
      .input('status', sql.NVarChar(20), status)
      .input('userId', sql.Int, userId)
      .query(`
        SELECT COUNT(*) AS Total
        FROM Posts p
        WHERE (@search IS NULL OR p.Content LIKE @search)
          AND (
            @status IS NULL
            OR (@status = 'active' AND p.IsDeleted = 0)
            OR (@status = 'deleted' AND p.IsDeleted = 1)
          )
          AND (@userId IS NULL OR p.UserId = @userId)
      `);
    res.json({
      success: true,
      posts: result.recordset,
      pagination: { page, limit, total: countResult.recordset[0].Total }
    });
  } catch (error) {
    console.error('Get posts error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/:id/comments', adminAuth, requirePermission('delete_comments'), async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    return res.status(400).json({ success: false, message: 'Post ID không hợp lệ' });
  }
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
  const offset = (page - 1) * limit;
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('postId', sql.Int, postId)
      .input('limit', sql.Int, limit)
      .input('offset', sql.Int, offset)
      .query(`
        SELECT c.CommentId, c.PostId, c.UserId, c.Content, c.IsDeleted, c.CreatedAt,
          u.FullName, u.Username, u.Avatar
        FROM Comments c
        INNER JOIN Users u ON c.UserId = u.UserId
        WHERE c.PostId = @postId
        ORDER BY c.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    res.json({ success: true, comments: result.recordset, pagination: { page, limit } });
  } catch (error) {
    console.error('Get post comments error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/:id', adminAuth, requirePermission('delete_posts'), async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    return res.status(400).json({ success: false, message: 'Post ID không hợp lệ' });
  }
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('postId', sql.Int, postId)
      .query(`
        SELECT p.PostId, p.UserId AS AuthorId, p.Content, p.Privacy, p.IsDeleted, p.CreatedAt,
          u.FullName, u.Username, u.Avatar, u.Email,
          (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) AS ReactionCount,
          (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId) AS CommentCount
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        WHERE p.PostId = @postId
      `);
    if (!result.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Post không tồn tại' });
    }
    const [media, reports] = await Promise.all([
      pool.request()
        .input('postId', sql.Int, postId)
        .query(`
          SELECT MediaId, PostId, MediaUrl, MediaType, SortOrder
          FROM PostMedia
          WHERE PostId = @postId
          ORDER BY SortOrder
        `),
      pool.request()
        .input('postId', sql.Int, postId)
        .query(`
          SELECT r.ReportId, r.ReporterId, r.Reason, r.Status, r.CreatedAt,
            u.FullName AS ReporterName
          FROM Reports r
          INNER JOIN Users u ON r.ReporterId = u.UserId
          WHERE r.PostId = @postId
          ORDER BY r.CreatedAt DESC
        `)
    ]);
    res.json({
      success: true,
      post: result.recordset[0],
      media: media.recordset,
      reports: reports.recordset
    });
  } catch (error) {
    console.error('Get post detail error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.delete('/comments/:id', adminAuth, requirePermission('delete_comments'), async (req, res) => {
  const commentId = parsePositiveId(req.params.id);
  const reason = String(req.body?.reason || '').trim().slice(0, 1000);
  if (!commentId) {
    return res.status(400).json({ success: false, message: 'Comment ID không hợp lệ' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const updated = await transaction.request()
      .input('commentId', sql.Int, commentId)
      .query(`
        UPDATE Comments SET IsDeleted = 1
        WHERE CommentId = @commentId AND IsDeleted = 0;
        SELECT @@ROWCOUNT AS Updated;
      `);
    if (!updated.recordset[0].Updated) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Bình luận không tồn tại hoặc đã bị xóa' });
    }
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, commentId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ reason }))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'DELETE_COMMENT', 'comment', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã xóa bình luận' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Delete comment error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.delete('/:id', adminAuth, requirePermission('delete_posts'), async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  const reason = String(req.body?.reason || '').trim();
  if (!postId) {
    return res.status(400).json({ success: false, message: 'Post ID không hợp lệ' });
  }
  if (!reason || reason.length > 1000) {
    return res.status(400).json({ success: false, message: 'Lý do phải dài từ 1 đến 1000 ký tự' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const updated = await transaction.request()
      .input('postId', sql.Int, postId)
      .query(`
        UPDATE Posts SET IsDeleted = 1
        WHERE PostId = @postId AND IsDeleted = 0;
        SELECT @@ROWCOUNT AS Updated;
      `);
    if (!updated.recordset[0].Updated) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Bài viết không tồn tại hoặc đã bị xóa' });
    }
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, postId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ reason }))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'DELETE_POST', 'post', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã xóa bài viết' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Delete post error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/:id/restore', adminAuth, requirePermission('delete_posts'), async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) {
    return res.status(400).json({ success: false, message: 'Post ID không hợp lệ' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const updated = await transaction.request()
      .input('postId', sql.Int, postId)
      .query(`
        UPDATE Posts SET IsDeleted = 0
        WHERE PostId = @postId AND IsDeleted = 1;
        SELECT @@ROWCOUNT AS Updated;
      `);
    if (!updated.recordset[0].Updated) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Bài viết không tồn tại hoặc chưa bị xóa' });
    }
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, postId)
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, 'RESTORE_POST', 'post', @entityId, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã khôi phục bài viết' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Restore post error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
