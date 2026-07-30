const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission } = require('../middleware/adminAuth');

const protectAdminTarget = ({ blockSelf = false, blockAdmins = false } = {}) => async (req, res, next) => {
  try {
    const targetUserId = Number(req.params.id);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ success: false, message: 'UserId không hợp lệ' });
    }
    if (blockSelf && targetUserId === Number(req.userId)) {
      return res.status(403).json({
        success: false,
        message: 'Không thể thực hiện thao tác này trên chính tài khoản quản trị đang đăng nhập'
      });
    }

    const pool = await getConnection();
    const target = await pool.request()
      .input('userId', sql.Int, targetUserId)
      .query(`
        SELECT u.UserId, a.AdminId, a.Role
        FROM Users u
        LEFT JOIN AdminUsers a ON a.UserId = u.UserId AND a.IsActive = 1
        WHERE u.UserId = @userId
      `);
    if (!target.recordset[0]) {
      return res.status(404).json({ success: false, message: 'User không tồn tại' });
    }
    if (target.recordset[0].AdminId && blockAdmins) {
      return res.status(409).json({
        success: false,
        message: 'Phải thu hồi quyền admin trước khi khóa tài khoản này'
      });
    }
    if (target.recordset[0].AdminId && req.admin.Role !== 'super_admin') {
      return res.status(403).json({
        success: false,
        message: 'Chỉ Super Admin mới được thay đổi tài khoản quản trị'
      });
    }
    req.targetUser = target.recordset[0];
    next();
  } catch (error) {
    next(error);
  }
};

// Lấy danh sách users với filter
router.get('/', adminAuth, requirePermission('manage_users'), async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const { search, status } = req.query;
    const allowedSorts = new Set(['CreatedAt', 'FullName', 'Email', 'LastSeen']);
    const sort = allowedSorts.has(req.query.sort) ? req.query.sort : 'CreatedAt';
    const order = String(req.query.order || 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
    const offset = (page - 1) * limit;
    const pool = await getConnection();

    const searchTerm = search ? `%${String(search).trim().slice(0, 255)}%` : null;
    const normalizedStatus = ['active', 'banned', 'verified'].includes(status) ? status : null;

    const result = await pool.request()
      .input('search', sql.NVarChar(257), searchTerm)
      .input('status', sql.NVarChar(20), normalizedStatus)
      .input('sort', sql.NVarChar(20), sort)
      .input('order', sql.NVarChar(4), order)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
      SELECT UserId, Email, FullName, Username, Avatar, Phone, IsActive, IsVerified, IsOnline, LastSeen, CreatedAt,
        (SELECT COUNT(*) FROM Posts WHERE UserId = Users.UserId AND IsDeleted = 0) as PostCount,
        (SELECT COUNT(*) FROM UserViolations WHERE UserId = Users.UserId) as ViolationCount
      FROM Users
      WHERE (@search IS NULL OR FullName LIKE @search OR Email LIKE @search OR Username LIKE @search)
        AND (
          @status IS NULL
          OR (@status = 'active' AND IsActive = 1)
          OR (@status = 'banned' AND IsActive = 0)
          OR (@status = 'verified' AND IsVerified = 1)
        )
      ORDER BY
        CASE WHEN @sort = 'FullName' AND @order = 'ASC' THEN FullName END ASC,
        CASE WHEN @sort = 'FullName' AND @order = 'DESC' THEN FullName END DESC,
        CASE WHEN @sort = 'Email' AND @order = 'ASC' THEN Email END ASC,
        CASE WHEN @sort = 'Email' AND @order = 'DESC' THEN Email END DESC,
        CASE WHEN @sort = 'LastSeen' AND @order = 'ASC' THEN LastSeen END ASC,
        CASE WHEN @sort = 'LastSeen' AND @order = 'DESC' THEN LastSeen END DESC,
        CASE WHEN @sort = 'CreatedAt' AND @order = 'ASC' THEN CreatedAt END ASC,
        CASE WHEN @sort = 'CreatedAt' AND @order = 'DESC' THEN CreatedAt END DESC,
        UserId DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const countResult = await pool.request()
      .input('search', sql.NVarChar(257), searchTerm)
      .input('status', sql.NVarChar(20), normalizedStatus)
      .query(`
        SELECT COUNT(*) as total
        FROM Users
        WHERE (@search IS NULL OR FullName LIKE @search OR Email LIKE @search OR Username LIKE @search)
          AND (
            @status IS NULL
            OR (@status = 'active' AND IsActive = 1)
            OR (@status = 'banned' AND IsActive = 0)
            OR (@status = 'verified' AND IsVerified = 1)
          )
      `);

    res.json({
      success: true,
      users: result.recordset,
      pagination: {
        page,
        limit,
        total: countResult.recordset[0].total
      }
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xem chi tiết user (User Detail View)
router.get('/:id', adminAuth, requirePermission('manage_users'), async (req, res) => {
  try {
    const { id } = req.params;
    const pool = await getConnection();

    // Thông tin cơ bản
    const user = await pool.request()
      .input('userId', id)
      .query(`
        SELECT u.UserId, u.Email, u.FullName, u.Username, u.Avatar, u.CoverImage,
               u.Bio, u.Location, u.DateOfBirth, u.Gender, u.Phone, u.Workplace,
               u.Education, u.IsActive, u.IsVerified, u.IsOnline, u.LastSeen,
               u.LastActivityAt, u.CreatedAt, u.UpdatedAt,
          (SELECT COUNT(*) FROM Posts WHERE UserId = u.UserId AND IsDeleted = 0) as PostCount,
          (SELECT COUNT(*) FROM Friendships WHERE Status = 'accepted' AND (RequesterId = u.UserId OR AddresseeId = u.UserId)) as FriendCount
        FROM Users u WHERE u.UserId = @userId
      `);

    if (!user.recordset[0]) {
      return res.status(404).json({ success: false, message: 'User không tồn tại' });
    }

    // Lịch sử đăng nhập (IP, Device)
    const loginHistory = await pool.request()
      .input('userId', id)
      .query(`
        SELECT TOP 10 IpAddress, DeviceInfo, Location, LoginStatus, CreatedAt
        FROM LoginHistory WHERE UserId = @userId ORDER BY CreatedAt DESC
      `);

    // Lịch sử vi phạm
    const violations = await pool.request()
      .input('userId', id)
      .query(`
        SELECT v.*, u.FullName as IssuedByName
        FROM UserViolations v
        LEFT JOIN Users u ON v.IssuedBy = u.UserId
        WHERE v.UserId = @userId ORDER BY v.CreatedAt DESC
      `);

    // Reports liên quan đến user này
    const reports = await pool.request()
      .input('userId', id)
      .query(`
        SELECT TOP 10 r.*, reporter.FullName as ReporterName
        FROM Reports r
        LEFT JOIN Users reporter ON r.ReporterId = reporter.UserId
        WHERE r.ReportedUserId = @userId
        ORDER BY r.CreatedAt DESC
      `);

    res.json({
      success: true,
      user: user.recordset[0],
      loginHistory: loginHistory.recordset,
      violations: violations.recordset,
      reports: reports.recordset
    });
  } catch (error) {
    console.error('Get user detail error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Khóa tài khoản (Ban)
router.post('/:id/ban', adminAuth, requirePermission('manage_users'), protectAdminTarget({ blockSelf: true, blockAdmins: true }), async (req, res) => {
  let transaction;
  try {
    const { id } = req.params;
    const reason = String(req.body.reason || 'Vi phạm quy định').trim().slice(0, 500);
    const duration = req.body.duration == null || req.body.duration === ''
      ? null
      : Number(req.body.duration);
    if (duration != null && (!Number.isInteger(duration) || duration < 1 || duration > 3650)) {
      return res.status(400).json({ success: false, message: 'Thời hạn khóa phải từ 1 đến 3650 ngày' });
    }
    const expiresAt = duration ? new Date(Date.now() + duration * 24 * 60 * 60 * 1000) : null;
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const target = await transaction.request()
      .input('userId', sql.Int, id)
      .query(`
        SELECT u.UserId, admin.AdminId
        FROM Users u WITH (UPDLOCK, HOLDLOCK)
        LEFT JOIN AdminUsers admin WITH (UPDLOCK, HOLDLOCK)
          ON admin.UserId = u.UserId AND admin.IsActive = 1
        WHERE u.UserId = @userId
      `);
    if (!target.recordset[0]) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ success: false, message: 'User không tồn tại' });
    }
    if (target.recordset[0].AdminId) {
      await transaction.rollback();
      transaction = null;
      return res.status(409).json({
        success: false,
        message: 'Phải thu hồi quyền admin trước khi khóa tài khoản này'
      });
    }

    await transaction.request()
      .input('userId', id)
      .input(
        'suspendedUntil',
        sql.DateTime,
        expiresAt
      )
      .query(`
        UPDATE Users
        SET IsActive = 0, IsOnline = 0, TokenVersion = TokenVersion + 1,
            SuspendedUntil = @suspendedUntil, UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `);

    // Ghi vi phạm
    await transaction.request()
      .input('userId', id)
      .input('type', 'ban')
      .input('desc', reason)
      .input('penalty', duration ? `Ban ${duration} ngày` : 'Ban vĩnh viễn')
      .input('expiresAt', expiresAt)
      .input('issuedBy', req.userId)
      .query(`
        INSERT INTO UserViolations (UserId, ViolationType, Description, Penalty, PenaltyExpiresAt, IssuedBy)
        VALUES (@userId, @type, @desc, @penalty, @expiresAt, @issuedBy)
      `);

    // Audit log
    await transaction.request()
      .input('adminId', req.adminId)
      .input('action', 'BAN_USER')
      .input('entityType', 'User')
      .input('entityId', id)
      .input('newValue', JSON.stringify({ reason, duration }))
      .input('ip', req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, @action, @entityType, @entityId, @newValue, @ip)
      `);

    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: 'Đã khóa tài khoản' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Ban user error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Mở khóa tài khoản (Unban)
router.post('/:id/unban', adminAuth, requirePermission('manage_users'), protectAdminTarget(), async (req, res) => {
  let transaction;
  try {
    const { id } = req.params;
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    await transaction.request()
      .input('userId', id)
      .query(`
        UPDATE Users
        SET IsActive = 1, SuspendedUntil = NULL, UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `);

    // Audit log
    await transaction.request()
      .input('adminId', req.adminId)
      .input('action', 'UNBAN_USER')
      .input('entityType', 'User')
      .input('entityId', id)
      .input('ip', req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, @action, @entityType, @entityId, @ip)
      `);

    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: 'Đã mở khóa tài khoản' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Buộc đăng xuất (Force Logout)
router.post('/:id/force-logout', adminAuth, requirePermission('manage_users'), protectAdminTarget({ blockSelf: true }), async (req, res) => {
  let transaction;
  try {
    const { id } = req.params;
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Xóa tất cả refresh tokens
    await transaction.request()
      .input('userId', id)
      .query('DELETE FROM RefreshTokens WHERE UserId = @userId');

    // Cập nhật trạng thái offline
    await transaction.request()
      .input('userId', id)
      .query(`
        UPDATE Users
        SET IsOnline = 0, LastSeen = GETDATE(), TokenVersion = TokenVersion + 1
        WHERE UserId = @userId
      `);

    // Audit log
    await transaction.request()
      .input('adminId', req.adminId)
      .input('action', 'FORCE_LOGOUT')
      .input('entityType', 'User')
      .input('entityId', id)
      .input('ip', req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, @action, @entityType, @entityId, @ip)
      `);

    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: 'Đã buộc đăng xuất' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Yêu cầu người dùng tự đặt lại mật khẩu qua kênh email đã xác minh.
router.post('/:id/reset-password', adminAuth, requirePermission('manage_users'), protectAdminTarget({ blockSelf: true }), async (req, res) => {
  let transaction;
  try {
    const { id } = req.params;
    const pool = await getConnection();
    if (req.body?.newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Quản trị viên không được đặt hoặc nhận mật khẩu của người dùng'
      });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const updated = await transaction.request()
      .input('userId', id)
      .query(`
        UPDATE Users
        SET MustResetPassword = 1,
            TokenVersion = TokenVersion + 1,
            IsOnline = 0,
            UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `);
    if (!updated.rowsAffected[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'User không tồn tại' });
    }

    // Xóa sessions cũ
    await transaction.request()
      .input('userId', id)
      .query(`
        DELETE FROM RefreshTokens WHERE UserId = @userId;
        UPDATE PasswordResets SET IsUsed = 1 WHERE UserId = @userId AND IsUsed = 0;
      `);

    // Audit log
    await transaction.request()
      .input('adminId', req.adminId)
      .input('action', 'REQUIRE_PASSWORD_RESET')
      .input('entityType', 'User')
      .input('entityId', id)
      .input('ip', req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, @action, @entityType, @entityId, @ip)
      `);

    await transaction.commit();
    transaction = null;
    res.json({
      success: true,
      message: 'Đã khóa phiên đăng nhập; người dùng phải đặt lại mật khẩu qua email đã xác minh'
    });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Cấp/Gỡ tích xanh (Verification)
router.post('/:id/verify', adminAuth, requirePermission('manage_users'), protectAdminTarget(), async (req, res) => {
  let transaction;
  try {
    const { id } = req.params;
    const { verified } = req.body;
    if (typeof verified !== 'boolean') {
      return res.status(400).json({ success: false, message: 'Trạng thái xác minh không hợp lệ' });
    }
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    await transaction.request()
      .input('userId', id)
      .input('verified', verified ? 1 : 0)
      .query('UPDATE Users SET IsVerified = @verified, UpdatedAt = GETDATE() WHERE UserId = @userId');

    // Audit log
    await transaction.request()
      .input('adminId', req.adminId)
      .input('action', verified ? 'VERIFY_USER' : 'UNVERIFY_USER')
      .input('entityType', 'User')
      .input('entityId', id)
      .input('ip', req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, @action, @entityType, @entityId, @ip)
      `);

    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: verified ? 'Đã cấp tích xanh' : 'Đã gỡ tích xanh' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
