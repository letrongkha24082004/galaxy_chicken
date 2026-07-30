const express = require('express');
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');

const router = express.Router();
router.param('notificationId', (req, res, next, rawValue) => {
  const notificationId = Number(rawValue);
  if (!Number.isInteger(notificationId) || notificationId <= 0) {
    return res.status(400).json({ message: 'Mã thông báo không hợp lệ' });
  }
  req.params.notificationId = notificationId;
  next();
});

// Lấy tất cả thông báo
router.get('/', authMiddleware, async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = (page - 1) * limit;
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT n.NotificationId, n.Type, n.EntityType, n.EntityId, n.Content, n.IsRead, n.CreatedAt,
               u.UserId as ActorId, u.FullName as ActorName, u.Avatar as ActorAvatar
        FROM Notifications n
        LEFT JOIN Users u ON n.ActorId = u.UserId
        WHERE n.UserId = @userId
        ORDER BY n.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy thông báo:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Đánh dấu đã đọc một thông báo
router.put('/:notificationId/read', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('notificationId', sql.Int, req.params.notificationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        UPDATE Notifications SET IsRead = 1, ReadAt = GETDATE()
        WHERE NotificationId = @notificationId AND UserId = @userId
      `);

    res.json({ message: 'Đã đánh dấu đã đọc' });
  } catch (error) {
    console.error('Lỗi cập nhật thông báo:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Đánh dấu tất cả đã đọc
router.put('/read-all', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        UPDATE Notifications SET IsRead = 1, ReadAt = GETDATE()
        WHERE UserId = @userId AND IsRead = 0
      `);

    res.json({ message: 'Đã đánh dấu tất cả đã đọc' });
  } catch (error) {
    console.error('Lỗi cập nhật thông báo:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xóa thông báo
router.delete('/:notificationId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('notificationId', sql.Int, req.params.notificationId)
      .input('userId', sql.Int, req.user.userId)
      .query('DELETE FROM Notifications WHERE NotificationId = @notificationId AND UserId = @userId');

    res.json({ message: 'Đã xóa thông báo' });
  } catch (error) {
    console.error('Lỗi xóa thông báo:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Đếm thông báo chưa đọc
router.get('/unread-count', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT COUNT(*) as count FROM Notifications WHERE UserId = @userId AND IsRead = 0');

    res.json({ count: result.recordset[0].count });
  } catch (error) {
    console.error('Lỗi đếm thông báo:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

module.exports = router;
