const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getConnection, sql } = require('../config/database');
const { adminAuth, parsePermissions } = require('../middleware/adminAuth');
const { getEnv } = require('../config/env');
const { loginRateLimiter } = require('../middleware/rateLimit');
const { clearSessionCookie, setSessionCookie } = require('../security/sessionCookie');
const {
  LOGIN_HISTORY_INSERT_SQL,
  recordLoginHistory,
  withLoginHistoryInputs
} = require('../../../common/loginHistory');
const dummyPasswordHash = bcrypt.hashSync('not-a-real-admin-password-42', 12);

// Đăng nhập admin
router.post('/login', loginRateLimiter, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập email và mật khẩu' });
    }

    const pool = await getConnection();
    
    // Tìm user và kiểm tra admin
    const result = await pool.request()
      .input('email', email)
      .query(`
        SELECT u.UserId, u.Email, u.PasswordHash, u.FullName, u.Avatar, u.IsActive, u.TokenVersion,
               a.AdminId, a.Role, a.Permissions, a.IsActive AS AdminIsActive
        FROM Users u
        LEFT JOIN AdminUsers a ON u.UserId = a.UserId
        WHERE u.Email = @email
      `);

    const admin = result.recordset[0];
    const isMatch = await bcrypt.compare(password, admin?.PasswordHash || dummyPasswordHash);
    if (!admin || !isMatch || !admin.AdminId || !admin.AdminIsActive) {
      if (admin?.UserId) {
        await recordLoginHistory(pool, sql, {
          userId: admin.UserId,
          status: 'failed',
          request: req
        });
      }
      return res.status(401).json({ success: false, message: 'Email hoặc mật khẩu không đúng' });
    }

    if (!admin.IsActive) {
      await recordLoginHistory(pool, sql, {
        userId: admin.UserId,
        status: 'failed',
        request: req
      });
      return res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa' });
    }

    // Tạo token
    const token = jwt.sign(
      {
        userId: Number(admin.UserId),
        adminId: Number(admin.AdminId),
        role: admin.Role,
        tokenVersion: Number(admin.TokenVersion || 0)
      },
      getEnv().jwtSecret,
      { expiresIn: getEnv().jwtExpiresIn }
    );

    // Ghi cả audit quản trị và lịch sử đăng nhập trong cùng transaction.
    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin();
      const loginRequest = transaction.request()
        .input('adminId', sql.Int, admin.AdminId)
        .input('action', sql.NVarChar(100), 'LOGIN')
        .input('ip', sql.NVarChar(50), String(req.ip || '').slice(0, 50) || null);
      withLoginHistoryInputs(loginRequest, sql, {
        userId: admin.UserId,
        status: 'success',
        request: req
      });
      await loginRequest.query(`
        INSERT INTO AuditLog (AdminId, Action, IpAddress, CreatedAt)
        VALUES (@adminId, @action, @ip, GETDATE());
        ${LOGIN_HISTORY_INSERT_SQL}
      `);
      await transaction.commit();
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }

    setSessionCookie(res, token);
    res.json({
      success: true,
      admin: {
        userId: admin.UserId,
        adminId: admin.AdminId,
        email: admin.Email,
        fullName: admin.FullName,
        avatar: admin.Avatar,
        role: admin.Role,
        permissions: parsePermissions(admin.Permissions)
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Lấy thông tin admin hiện tại
router.get('/me', adminAuth, async (req, res) => {
  try {
    res.json({
      success: true,
      admin: {
        userId: req.admin.UserId,
        adminId: req.admin.AdminId,
        email: req.admin.Email,
        fullName: req.admin.FullName,
        role: req.admin.Role,
        permissions: parsePermissions(req.admin.Permissions)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/logout', adminAuth, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('userId', req.userId)
      .query(`
        UPDATE Users
        SET TokenVersion = TokenVersion + 1, IsOnline = 0, LastSeen = GETDATE()
        WHERE UserId = @userId
      `);
    clearSessionCookie(res);
    res.json({ success: true, message: 'Đã đăng xuất' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Đổi mật khẩu
router.put('/change-password', adminAuth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập đầy đủ thông tin' });
    }

    if (newPassword.length < 12 || newPassword.length > 128 ||
        !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu mới cần 12-128 ký tự, gồm chữ và số'
      });
    }

    const pool = await getConnection();
    
    // Lấy mật khẩu hiện tại
    const user = await pool.request()
      .input('userId', req.userId)
      .query('SELECT PasswordHash FROM Users WHERE UserId = @userId');

    const isMatch = await bcrypt.compare(currentPassword, user.recordset[0].PasswordHash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Mật khẩu hiện tại không đúng' });
    }

    // Hash mật khẩu mới
    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await pool.request()
      .input('userId', req.userId)
      .input('password', hashedPassword)
      .query(`
        UPDATE Users
        SET PasswordHash = @password, TokenVersion = TokenVersion + 1, UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `);

    const tokenVersionResult = await pool.request()
      .input('userId', req.userId)
      .query('SELECT TokenVersion FROM Users WHERE UserId = @userId');
    const token = jwt.sign(
      {
        userId: Number(req.userId),
        adminId: Number(req.adminId),
        role: req.admin.Role,
        tokenVersion: Number(tokenVersionResult.recordset[0].TokenVersion || 0)
      },
      getEnv().jwtSecret,
      { expiresIn: getEnv().jwtExpiresIn }
    );
    setSessionCookie(res, token);

    res.json({ success: true, message: 'Đã đổi mật khẩu thành công' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
