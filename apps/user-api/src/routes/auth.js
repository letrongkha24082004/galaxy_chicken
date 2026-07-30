const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { getConnection, sql } = require('../config/database');
const {
  EMAIL_PATTERN,
  generateOTP,
  sendVerificationOTP,
  sendPasswordResetOTP,
  sendChangeEmailOTP
} = require('../config/email');
const auth = require('../middleware/auth');
const { getEnv } = require('../config/env');
const { createRateLimiter } = require('../middleware/rateLimit');
const {
  LOGIN_HISTORY_INSERT_SQL,
  recordLoginHistory,
  withLoginHistoryInputs
} = require('../../../common/loginHistory');
const {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie
} = require('../security/sessionCookie');
const {
  deleteChallenge,
  getChallenge,
  storeChallenge,
  verifyChallenge
} = require('../services/otpChallengeStore');

const router = express.Router();
const dummyPasswordHash = bcrypt.hashSync('not-a-real-user-password-42', 12);

const normalizeEmail = (value) => String(value || '').trim().toLowerCase();
const normalizeUsername = (value) => String(value || '').trim().replace(/^@+/, '');
const isStrongPassword = (value) => (
  typeof value === 'string' &&
  value.length >= 12 &&
  value.length <= 128 &&
  /[A-Za-z]/.test(value) &&
  /\d/.test(value)
);

// ==================== ĐĂNG KÝ ====================

// Gửi OTP đăng ký
router.post('/send-otp', createRateLimiter('register'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const fullName = String(req.body.fullName || '').trim();
    const username = normalizeUsername(req.body.username);
    const password = String(req.body.password || '');
    if (!EMAIL_PATTERN.test(email) || !fullName || fullName.length > 100 ||
        !/^[a-zA-Z0-9_.]{3,30}$/.test(username) ||
        !isStrongPassword(password)) {
      return res.status(400).json({ message: 'Thông tin đăng ký không hợp lệ' });
    }
    const pool = await getConnection();

    // Kiểm tra email/username tồn tại
    const check = await pool.request()
      .input('email', sql.NVarChar, email)
      .input('username', sql.NVarChar, username)
      .query('SELECT UserId FROM Users WHERE Email = @email OR Username = @username');

    if (check.recordset.length > 0) {
      return res.status(400).json({ message: 'Email hoặc tên người dùng đã tồn tại' });
    }

    const otp = generateOTP();
    const passwordHash = await bcrypt.hash(password, 12);
    const result = await sendVerificationOTP(email, otp, fullName);
    if (!result.success) {
      return res.status(503).json({
        success: false,
        message: 'Không thể gửi email xác minh. Vui lòng thử lại sau.'
      });
    }

    await storeChallenge(email, {
      otp,
      expiresAt: Date.now() + 5 * 60 * 1000,
      fullName,
      username,
      passwordHash
    });
    res.json({
      success: true,
      message: 'Đã gửi mã xác minh',
      expiresInSeconds: 300,
      resendAfterSeconds: 60
    });
  } catch (error) {
    console.error('send-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xác minh OTP và tạo tài khoản
router.post('/verify-otp', createRateLimiter('otp'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const verification = await verifyChallenge(email, req.body.otp);
    if (verification.error) return res.status(400).json({ message: verification.error });
    const stored = verification.stored;

    const pool = await getConnection();

    const result = await pool.request()
      .input('email', sql.NVarChar, email)
      .input('passwordHash', sql.NVarChar, stored.passwordHash)
      .input('fullName', sql.NVarChar, stored.fullName)
      .input('username', sql.NVarChar, stored.username)
      .query(`INSERT INTO Users (Email, PasswordHash, FullName, Username, IsVerified)
              OUTPUT INSERTED.UserId, INSERTED.Email, INSERTED.FullName, INSERTED.Username,
                     INSERTED.Avatar, INSERTED.TokenVersion
              VALUES (@email, @passwordHash, @fullName, @username, 1)`);

    const user = result.recordset[0];
    const token = jwt.sign(
      { userId: Number(user.UserId), tokenVersion: Number(user.TokenVersion || 0) },
      getEnv().jwtSecret,
      { expiresIn: getEnv().jwtExpiresIn }
    );
    delete user.TokenVersion;

    setSessionCookie(res, token);
    res.status(201).json({ success: true, message: 'Đăng ký thành công', user });
  } catch (error) {
    console.error('verify-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Gửi lại OTP
router.post('/resend-otp', createRateLimiter('register'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const stored = await getChallenge(email);

    if (!stored) {
      return res.status(400).json({ message: 'Vui lòng đăng ký lại' });
    }

    const nextOtp = generateOTP();
    const result = await sendVerificationOTP(email, nextOtp, stored.fullName);
    if (!result.success) {
      return res.status(503).json({
        success: false,
        message: 'Không thể gửi lại email xác minh. Vui lòng thử lại sau.'
      });
    }

    await storeChallenge(email, {
      ...stored,
      otp: nextOtp,
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    res.json({
      success: true,
      message: 'Đã gửi lại mã',
      expiresInSeconds: 300,
      resendAfterSeconds: 60
    });
  } catch (error) {
    console.error('resend-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// ==================== ĐĂNG NHẬP/XUẤT ====================

router.post('/login', createRateLimiter('login'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');
    const pool = await getConnection();

    const result = await pool.request()
      .input('email', sql.NVarChar, email)
      .query(`
        SELECT UserId, Email, PasswordHash, FullName, Username, Avatar, CoverImage,
               Bio, Location, DateOfBirth, Gender, Phone, Workplace, Education,
               IsVerified, IsOnline, IsActive, LastSeen, CreatedAt, TokenVersion,
               MustResetPassword
        FROM Users
        WHERE Email = @email
      `);

    const user = result.recordset[0];
    const passwordMatches = await bcrypt.compare(password, user?.PasswordHash || dummyPasswordHash);
    if (!user || !passwordMatches || !user.IsActive) {
      if (user) {
        await recordLoginHistory(pool, sql, {
          userId: user.UserId,
          status: 'failed',
          request: req
        });
      }
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng' });
    }
    if (user.MustResetPassword) {
      await recordLoginHistory(pool, sql, {
        userId: user.UserId,
        status: 'failed',
        request: req
      });
      return res.status(403).json({
        code: 'PASSWORD_RESET_REQUIRED',
        message: 'Tài khoản cần đặt lại mật khẩu qua email trước khi đăng nhập'
      });
    }

    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin();
      const loginRequest = transaction.request()
        .input('userId', sql.Int, user.UserId);
      withLoginHistoryInputs(loginRequest, sql, {
        userId: user.UserId,
        status: 'success',
        request: req
      });
      await loginRequest.query(`
        UPDATE Users
        SET IsOnline = 1, LastSeen = GETDATE()
        WHERE UserId = @userId;
        ${LOGIN_HISTORY_INSERT_SQL}
      `);
      await transaction.commit();
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }

    const token = jwt.sign(
      { userId: Number(user.UserId), tokenVersion: Number(user.TokenVersion || 0) },
      getEnv().jwtSecret,
      { expiresIn: getEnv().jwtExpiresIn }
    );
    delete user.PasswordHash;
    delete user.TokenVersion;
    delete user.MustResetPassword;
    delete user.IsActive;

    setSessionCookie(res, token);
    res.json({ user });
  } catch (error) {
    console.error('login error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    const token = readSessionToken(req);
    if (token) {
      const decoded = jwt.verify(token, getEnv().jwtSecret);
      const pool = await getConnection();
      await pool.request()
        .input('userId', sql.Int, decoded.userId)
        .query(`
          UPDATE Users
          SET IsOnline = 0, LastSeen = GETDATE(), TokenVersion = TokenVersion + 1
          WHERE UserId = @userId
        `);
    }
    clearSessionCookie(res);
    res.json({ message: 'Đăng xuất thành công' });
  } catch {
    clearSessionCookie(res);
    res.json({ message: 'Đăng xuất thành công' });
  }
});

// ==================== QUÊN MẬT KHẨU ====================

router.post('/forgot-password', createRateLimiter('forgotPassword'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const pool = await getConnection();

    const result = await pool.request()
      .input('email', sql.NVarChar, email)
      .query('SELECT UserId, FullName FROM Users WHERE Email = @email AND IsActive = 1');

    const user = result.recordset[0];
    if (user) {
      const otp = generateOTP();
      const emailResult = await sendPasswordResetOTP(email, otp, user.FullName);
      if (!emailResult.success) {
        return res.status(503).json({ message: 'Dịch vụ email tạm thời không khả dụng' });
      }
      await storeChallenge(`reset_${email}`, {
        otp,
        expiresAt: Date.now() + 10 * 60 * 1000,
        userId: user.UserId
      });
    }
    // Không tiết lộ email có tồn tại hay không.
    res.json({ success: true, message: 'Nếu email tồn tại, mã xác minh đã được gửi' });
  } catch (error) {
    console.error('forgot-password error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

router.post('/verify-reset-otp', createRateLimiter('otp'), async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const key = `reset_${email}`;
    const verification = await verifyChallenge(key, req.body.otp);
    if (verification.error) return res.status(400).json({ message: verification.error });
    const stored = verification.stored;

    const tokenId = crypto.randomUUID();
    const resetToken = jwt.sign(
      { userId: stored.userId, email, purpose: 'password_reset', jti: tokenId },
      getEnv().jwtSecret,
      { expiresIn: '15m' }
    );
    const pool = await getConnection();
    const resetTokenHash = crypto.createHash('sha256').update(tokenId).digest('hex');
    await pool.request()
      .input('userId', sql.Int, stored.userId)
      .input('resetToken', sql.NVarChar(255), resetTokenHash)
      .input('expiresAt', sql.DateTime, new Date(Date.now() + 15 * 60 * 1000))
      .query(`
        UPDATE PasswordResets
        SET IsUsed = 1
        WHERE UserId = @userId AND IsUsed = 0;

        INSERT INTO PasswordResets (UserId, ResetToken, ExpiresAt, IsUsed)
        VALUES (@userId, @resetToken, @expiresAt, 0);
      `);
    res.json({ success: true, resetToken });
  } catch (error) {
    console.error('verify-reset-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

router.post('/reset-password', createRateLimiter('otp'), async (req, res) => {
  try {
    const { resetToken } = req.body;
    const newPassword = String(req.body.newPassword || '');
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ message: 'Mật khẩu cần 12-128 ký tự, gồm chữ và số' });
    }
    const decoded = jwt.verify(resetToken, getEnv().jwtSecret);
    if (decoded.purpose !== 'password_reset' || !decoded.jti) {
      return res.status(400).json({ message: 'Token không hợp lệ' });
    }
    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
      const resetTokenHash = crypto.createHash('sha256').update(decoded.jti).digest('hex');
      const consumed = await transaction.request()
        .input('userId', sql.Int, decoded.userId)
        .input('resetToken', sql.NVarChar(255), resetTokenHash)
        .query(`
          UPDATE PasswordResets WITH (UPDLOCK, HOLDLOCK)
          SET IsUsed = 1
          WHERE UserId = @userId
            AND ResetToken = @resetToken
            AND IsUsed = 0
            AND ExpiresAt > GETDATE()
        `);
      if (!consumed.rowsAffected[0]) {
        await transaction.rollback();
        return res.status(400).json({ message: 'Token không hợp lệ hoặc đã được sử dụng' });
      }

      await transaction.request()
        .input('userId', sql.Int, decoded.userId)
        .input('passwordHash', sql.NVarChar, await bcrypt.hash(newPassword, 12))
        .query(`
          UPDATE Users
          SET PasswordHash = @passwordHash,
              MustResetPassword = 0,
              TokenVersion = TokenVersion + 1,
              UpdatedAt = GETDATE()
          WHERE UserId = @userId
        `);
      await transaction.request()
        .input('userId', sql.Int, decoded.userId)
        .query('DELETE FROM RefreshTokens WHERE UserId = @userId');
      await transaction.commit();
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }
    res.json({ success: true, message: 'Đặt lại mật khẩu thành công' });
  } catch (error) {
    console.error('reset-password error:', error);
    res.status(500).json({ message: 'Token không hợp lệ' });
  }
});

// ==================== ĐỔI MẬT KHẨU (đã đăng nhập) ====================

// Đổi mật khẩu đơn giản - chỉ cần mật khẩu cũ + mật khẩu mới
router.post('/change-password', auth, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Vui lòng nhập đầy đủ thông tin' });
    }
    
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ message: 'Mật khẩu mới cần 12-128 ký tự, gồm chữ và số' });
    }

    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT PasswordHash FROM Users WHERE UserId = @userId');

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy user' });
    }

    if (!await bcrypt.compare(currentPassword, result.recordset[0].PasswordHash)) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không đúng' });
    }

    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('passwordHash', sql.NVarChar, await bcrypt.hash(newPassword, 12))
      .query(`
        UPDATE Users
        SET PasswordHash = @passwordHash,
            MustResetPassword = 0,
            TokenVersion = TokenVersion + 1,
            UpdatedAt = GETDATE()
        WHERE UserId = @userId
      `);

    const refreshed = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT TokenVersion FROM Users WHERE UserId = @userId');
    const token = jwt.sign(
      {
        userId: Number(req.user.userId),
        tokenVersion: Number(refreshed.recordset[0].TokenVersion || 0)
      },
      getEnv().jwtSecret,
      { expiresIn: getEnv().jwtExpiresIn }
    );
    setSessionCookie(res, token);

    res.json({ success: true, message: 'Đổi mật khẩu thành công' });
  } catch (error) {
    console.error('change-password error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// ==================== ĐỔI EMAIL (3 bước) ====================

// Bước 1: Xác minh mật khẩu và gửi OTP đến email cũ
router.post('/change-email/verify-password', auth, async (req, res) => {
  try {
    const { password } = req.body;
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT Email, FullName, PasswordHash FROM Users WHERE UserId = @userId');

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Không tìm thấy user' });
    }

    const user = result.recordset[0];
    if (!await bcrypt.compare(password, user.PasswordHash)) {
      return res.status(400).json({ message: 'Mật khẩu không đúng' });
    }

    const otp = generateOTP();
    const emailResult = await sendChangeEmailOTP(user.Email, otp, user.FullName);
    if (!emailResult.success) {
      return res.status(503).json({ success: false, message: 'Không thể gửi email xác minh' });
    }

    await storeChallenge(`email_old_${req.user.userId}`, {
      otp,
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    res.json({ success: true, message: 'Đã gửi mã xác minh đến email hiện tại' });
  } catch (error) {
    console.error('change-email/verify-password error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Bước 2: Xác minh OTP email cũ
router.post('/change-email/verify-old-otp', auth, async (req, res) => {
  try {
    const key = `email_old_${req.user.userId}`;
    const verification = await verifyChallenge(key, req.body.otp);
    if (verification.error) return res.status(400).json({ message: verification.error });

    // Đánh dấu đã xác minh email cũ
    await storeChallenge(`email_verified_${req.user.userId}`, {
      verified: true,
      expiresAt: Date.now() + 10 * 60 * 1000
    });

    res.json({ success: true, message: 'Xác minh thành công. Vui lòng nhập email mới.' });
  } catch (error) {
    console.error('change-email/verify-old-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Bước 3: Gửi OTP đến email mới
router.post('/change-email/send-new-otp', auth, async (req, res) => {
  try {
    const newEmail = normalizeEmail(req.body.newEmail);
    if (!EMAIL_PATTERN.test(newEmail)) {
      return res.status(400).json({ message: 'Địa chỉ email mới không hợp lệ' });
    }
    
    // Kiểm tra đã xác minh email cũ chưa
    const verified = await getChallenge(`email_verified_${req.user.userId}`);
    if (!verified?.verified) {
      return res.status(400).json({ message: 'Phiên xác minh đã hết hạn. Vui lòng bắt đầu lại.' });
    }

    const pool = await getConnection();

    // Kiểm tra email mới đã tồn tại chưa
    const checkEmail = await pool.request()
      .input('email', sql.NVarChar, newEmail)
      .query('SELECT UserId FROM Users WHERE Email = @email');

    if (checkEmail.recordset.length > 0) {
      return res.status(400).json({ message: 'Email đã được sử dụng' });
    }

    // Lấy tên user
    const userResult = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT FullName FROM Users WHERE UserId = @userId');

    const otp = generateOTP();
    const emailResult = await sendChangeEmailOTP(newEmail, otp, userResult.recordset[0].FullName);
    if (!emailResult.success) {
      return res.status(503).json({ success: false, message: 'Không thể gửi email xác minh' });
    }

    await storeChallenge(`email_new_${req.user.userId}`, {
      otp,
      newEmail,
      expiresAt: Date.now() + 5 * 60 * 1000
    });
    res.json({ success: true, message: 'Đã gửi mã xác minh đến email mới' });
  } catch (error) {
    console.error('change-email/send-new-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Bước 4: Xác minh OTP email mới và đổi email
router.post('/change-email/verify-new-otp', auth, async (req, res) => {
  try {
    const key = `email_new_${req.user.userId}`;
    const verification = await verifyChallenge(key, req.body.otp);
    if (verification.error) return res.status(400).json({ message: verification.error });
    const stored = verification.stored;

    const pool = await getConnection();
    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('email', sql.NVarChar, stored.newEmail)
      .query('UPDATE Users SET Email = @email WHERE UserId = @userId');

    // Xóa tất cả OTP liên quan
    await deleteChallenge(`email_verified_${req.user.userId}`);

    res.json({ success: true, message: 'Đổi email thành công', newEmail: stored.newEmail });
  } catch (error) {
    console.error('change-email/verify-new-otp error:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Không cho phép tạo tài khoản bỏ qua bước xác minh email.
router.post('/register', createRateLimiter('register'), (req, res) => {
  res.status(410).json({
    success: false,
    message: 'Vui lòng đăng ký bằng mã xác minh email'
  });
});

module.exports = router;
