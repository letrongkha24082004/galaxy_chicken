const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, superAdminOnly } = require('../middleware/adminAuth');

// Dashboard tổng quan với Real-time Metrics
router.get('/stats', adminAuth, async (req, res) => {
  try {
    const pool = await getConnection();

    // Thống kê tổng quan
    const stats = await pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM Users WHERE IsActive = 1) as totalUsers,
        (SELECT COUNT(*) FROM Users WHERE IsOnline = 1) as onlineUsers,
        (SELECT COUNT(*) FROM Users WHERE CreatedAt >= DATEADD(day, -1, GETDATE())) as newUsersToday,
        (SELECT COUNT(*) FROM Users WHERE CreatedAt >= DATEADD(day, -7, GETDATE())) as newUsersWeek,
        (SELECT COUNT(*) FROM Posts WHERE IsDeleted = 0) as totalPosts,
        (SELECT COUNT(*) FROM Posts WHERE CreatedAt >= DATEADD(day, -1, GETDATE()) AND IsDeleted = 0) as postsToday,
        (SELECT COUNT(*) FROM Reports WHERE Status = 'pending') as pendingReports,
        (SELECT COUNT(*) FROM Users WHERE IsActive = 0) as bannedUsers,
        (SELECT COUNT(*) FROM Users WHERE IsVerified = 1) as verifiedUsers
    `);

    // CCU (Concurrent Users) - người dùng online
    const ccu = await pool.request().query(`
      SELECT COUNT(*) as count FROM Users WHERE IsOnline = 1
    `);

    // Thống kê theo giờ trong ngày (cho biểu đồ)
    const hourlyStats = await pool.request().query(`
      SELECT 
        DATEPART(hour, CreatedAt) as hour,
        COUNT(*) as count
      FROM Posts 
      WHERE CreatedAt >= DATEADD(day, -1, GETDATE()) AND IsDeleted = 0
      GROUP BY DATEPART(hour, CreatedAt)
      ORDER BY hour
    `);

    res.json({
      success: true,
      stats: stats.recordset[0],
      ccu: ccu.recordset[0].count,
      hourlyActivity: hourlyStats.recordset
    });
  } catch (error) {
    console.error('Dashboard stats error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Growth Charts - DAU/MAU
router.get('/growth', adminAuth, async (req, res) => {
  try {
    const period = Math.min(Math.max(Number.parseInt(req.query.period, 10) || 30, 1), 365);
    const pool = await getConnection();

    // Tăng trưởng người dùng theo ngày
    const userGrowth = await pool.request()
      .input('days', sql.Int, period)
      .query(`
        SELECT 
          CAST(CreatedAt as DATE) as date,
          COUNT(*) as newUsers
        FROM Users
        WHERE CreatedAt >= DATEADD(day, -@days, GETDATE())
        GROUP BY CAST(CreatedAt as DATE)
        ORDER BY date
      `);

    // DAU (Daily Active Users) - users có hoạt động trong ngày
    const dauData = await pool.request()
      .input('days', sql.Int, period)
      .query(`
        SELECT 
          CAST(CreatedAt as DATE) as date,
          COUNT(DISTINCT UserId) as activeUsers
        FROM Posts
        WHERE CreatedAt >= DATEADD(day, -@days, GETDATE()) AND IsDeleted = 0
        GROUP BY CAST(CreatedAt as DATE)
        ORDER BY date
      `);

    // Tổng users theo thời gian (cumulative)
    const totalUsersOverTime = await pool.request()
      .input('days', sql.Int, period)
      .query(`
        SELECT 
          CAST(CreatedAt as DATE) as date,
          (SELECT COUNT(*) FROM Users WHERE CreatedAt <= u.CreatedAt) as totalUsers
        FROM Users u
        WHERE CreatedAt >= DATEADD(day, -@days, GETDATE())
        GROUP BY CAST(CreatedAt as DATE), CreatedAt
        ORDER BY date
      `);

    // Retention rate (users quay lại sau 7 ngày)
    const retention = await pool.request().query(`
      SELECT 
        CAST(100.0 * COUNT(DISTINCT p2.UserId) / NULLIF(COUNT(DISTINCT p1.UserId), 0) as DECIMAL(5,2)) as retentionRate
      FROM Posts p1
      LEFT JOIN Posts p2 ON p1.UserId = p2.UserId 
        AND p2.CreatedAt >= DATEADD(day, 7, p1.CreatedAt)
        AND p2.CreatedAt < DATEADD(day, 14, p1.CreatedAt)
      WHERE p1.CreatedAt >= DATEADD(day, -30, GETDATE())
        AND p1.CreatedAt < DATEADD(day, -7, GETDATE())
    `);

    res.json({
      success: true,
      userGrowth: userGrowth.recordset,
      dauData: dauData.recordset,
      retentionRate: retention.recordset[0]?.retentionRate || 0
    });
  } catch (error) {
    console.error('Growth stats error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Audit Logs - Lịch sử thao tác admin
router.get('/audit-logs', adminAuth, superAdminOnly, async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const adminId = req.query.adminId ? Number(req.query.adminId) : null;
    const action = typeof req.query.action === 'string' && req.query.action.trim()
      ? `%${req.query.action.trim().slice(0, 100)}%`
      : null;
    const offset = (page - 1) * limit;
    const pool = await getConnection();

    if (adminId !== null && (!Number.isInteger(adminId) || adminId <= 0)) {
      return res.status(400).json({ success: false, message: 'adminId không hợp lệ' });
    }

    const result = await pool.request()
      .input('adminId', sql.Int, adminId)
      .input('action', sql.NVarChar(102), action)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
      SELECT a.*, u.FullName as AdminName, u.Email as AdminEmail
      FROM AuditLog a
      LEFT JOIN AdminUsers au ON a.AdminId = au.AdminId
      LEFT JOIN Users u ON au.UserId = u.UserId
      WHERE (@adminId IS NULL OR a.AdminId = @adminId)
        AND (@action IS NULL OR a.Action LIKE @action)
      ORDER BY a.CreatedAt DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const countResult = await pool.request()
      .input('adminId', sql.Int, adminId)
      .input('action', sql.NVarChar(102), action)
      .query(`
        SELECT COUNT(*) as total
        FROM AuditLog a
        WHERE (@adminId IS NULL OR a.AdminId = @adminId)
          AND (@action IS NULL OR a.Action LIKE @action)
      `);

    res.json({
      success: true,
      logs: result.recordset,
      pagination: {
        page,
        limit,
        total: countResult.recordset[0].total
      }
    });
  } catch (error) {
    console.error('Audit logs error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Recent Activities
router.get('/recent-activities', adminAuth, async (req, res) => {
  try {
    const pool = await getConnection();

    // Recent reports
    const recentReports = await pool.request().query(`
      SELECT TOP 5 r.*, u.FullName as ReporterName
      FROM Reports r
      LEFT JOIN Users u ON r.ReporterId = u.UserId
      WHERE r.Status = 'pending'
      ORDER BY r.CreatedAt DESC
    `);

    // Recent bans
    const recentBans = await pool.request().query(`
      SELECT TOP 5 v.*, u.FullName, u.Email, admin.FullName as AdminName
      FROM UserViolations v
      LEFT JOIN Users u ON v.UserId = u.UserId
      LEFT JOIN Users admin ON v.IssuedBy = admin.UserId
      WHERE v.ViolationType = 'ban'
      ORDER BY v.CreatedAt DESC
    `);

    // Recent new users
    const recentUsers = await pool.request().query(`
      SELECT TOP 5 UserId, FullName, Email, Avatar, CreatedAt
      FROM Users ORDER BY CreatedAt DESC
    `);

    res.json({
      success: true,
      recentReports: recentReports.recordset,
      recentBans: recentBans.recordset,
      recentUsers: recentUsers.recordset
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
