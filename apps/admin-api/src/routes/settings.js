const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission, superAdminOnly } = require('../middleware/adminAuth');
const { validateSystemNotification } = require('../services/notificationValidation');
const { normalizeSystemSetting } = require('../services/systemSettingValidation');

const ALLOWED_ADMIN_ROLES = new Set(['moderator', 'admin']);
const ALLOWED_ADMIN_PERMISSIONS = new Set([
  'manage_users',
  'manage_reports',
  'manage_ads',
  'manage_finance',
  'manage_settings',
  'delete_posts',
  'delete_comments',
  'send_notifications'
]);
const ALLOWED_SETTING_KEYS = new Set([
  'app_name',
  'app_version',
  'max_post_length',
  'max_comment_length',
  'max_file_size',
  'story_duration_hours',
  'allowed_image_types',
  'allowed_video_types',
  'maintenance_mode'
]);

router.get('/', adminAuth, requirePermission('manage_settings'), async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request().query(`
      SELECT SettingKey, SettingValue
      FROM SystemSettings
    `);
    const settings = {};
    result.recordset.forEach(setting => {
      if (ALLOWED_SETTING_KEYS.has(setting.SettingKey)) {
        settings[setting.SettingKey] = setting.SettingValue;
      }
    });
    res.json({ success: true, settings });
  } catch (error) {
    console.error('Get settings error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.put('/', adminAuth, requirePermission('manage_settings'), async (req, res) => {
  const settings = req.body?.settings;
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    return res.status(400).json({ success: false, message: 'Cài đặt không hợp lệ' });
  }

  const entries = Object.entries(settings);
  if (entries.length === 0 || entries.length > ALLOWED_SETTING_KEYS.size) {
    return res.status(400).json({ success: false, message: 'Số lượng cài đặt không hợp lệ' });
  }
  const normalizedEntries = [];
  for (const [key, value] of entries) {
    const normalizedValue = value == null ? null : normalizeSystemSetting(key, value);
    if (!ALLOWED_SETTING_KEYS.has(key) || normalizedValue == null) {
      return res.status(400).json({ success: false, message: `Cài đặt không hợp lệ: ${key}` });
    }
    normalizedEntries.push([key, normalizedValue]);
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    for (const [key, value] of normalizedEntries) {
      await transaction.request()
        .input('key', sql.NVarChar(100), key)
        .input('value', sql.NVarChar(sql.MAX), String(value))
        .input('updatedBy', sql.Int, req.userId)
        .query(`
          IF EXISTS (SELECT 1 FROM SystemSettings WITH (UPDLOCK, HOLDLOCK) WHERE SettingKey = @key)
            UPDATE SystemSettings
            SET SettingValue = @value, UpdatedBy = @updatedBy, UpdatedAt = GETDATE()
            WHERE SettingKey = @key
          ELSE
            INSERT INTO SystemSettings (SettingKey, SettingValue, UpdatedBy)
            VALUES (@key, @value, @updatedBy)
        `);
    }

    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify(
        Object.fromEntries(normalizedEntries)
      ))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, NewValue, IpAddress)
        VALUES (@adminId, 'UPDATE_SETTINGS', @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã cập nhật cài đặt' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Update settings error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/banned-words', adminAuth, requirePermission('manage_settings'), async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request().query(`
      SELECT SettingValue
      FROM SystemSettings
      WHERE SettingKey = 'banned_words'
    `);
    let bannedWords = [];
    if (result.recordset[0]?.SettingValue) {
      try {
        const parsed = JSON.parse(result.recordset[0].SettingValue);
        bannedWords = Array.isArray(parsed) ? parsed : [];
      } catch {
        bannedWords = [];
      }
    }
    res.json({ success: true, bannedWords });
  } catch (error) {
    console.error('Get banned words error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.put('/banned-words', adminAuth, requirePermission('manage_settings'), async (req, res) => {
  if (!Array.isArray(req.body?.words) || req.body.words.length > 500) {
    return res.status(400).json({ success: false, message: 'Danh sách từ khóa không hợp lệ' });
  }
  const words = [...new Set(req.body.words.map(word => String(word).trim().toLowerCase()))];
  if (words.some(word => !word || word.length > 100)) {
    return res.status(400).json({ success: false, message: 'Mỗi từ khóa phải dài từ 1 đến 100 ký tự' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    await transaction.request()
      .input('value', sql.NVarChar(sql.MAX), JSON.stringify(words))
      .input('updatedBy', sql.Int, req.userId)
      .query(`
        IF EXISTS (SELECT 1 FROM SystemSettings WITH (UPDLOCK, HOLDLOCK) WHERE SettingKey = 'banned_words')
          UPDATE SystemSettings
          SET SettingValue = @value, UpdatedBy = @updatedBy, UpdatedAt = GETDATE()
          WHERE SettingKey = 'banned_words'
        ELSE
          INSERT INTO SystemSettings (SettingKey, SettingValue, Description, UpdatedBy)
          VALUES ('banned_words', @value, N'Danh sách từ khóa cấm', @updatedBy)
      `);
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify(words))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, NewValue, IpAddress)
        VALUES (@adminId, 'UPDATE_BANNED_WORDS', 'system_setting', @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã cập nhật từ khóa cấm' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Update banned words error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/send-notification', adminAuth, requirePermission('send_notifications'), async (req, res) => {
  const validated = validateSystemNotification(req.body);
  const { title, content, targetType, notificationContent } = validated;
  if (validated.error) {
    return res.status(400).json({ success: false, message: validated.error });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const notificationResult = await transaction.request()
      .input('targetType', sql.NVarChar(20), targetType)
      .input('content', sql.NVarChar(500), notificationContent)
      .query(`
        INSERT INTO Notifications (UserId, Type, Content, EntityType, CreatedAt)
        SELECT UserId, 'system', @content, 'system', GETDATE()
        FROM Users
        WHERE IsActive = 1
          AND (@targetType = 'all' OR (@targetType = 'active' AND IsOnline = 1));
        SELECT @@ROWCOUNT AS UserCount;
      `);
    const userCount = notificationResult.recordset[0].UserCount;
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ title, content, targetType, userCount }))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, NewValue, IpAddress)
        VALUES (@adminId, 'SEND_GLOBAL_NOTIFICATION', @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: `Đã gửi thông báo đến ${userCount} người dùng` });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Send notification error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/admins', adminAuth, superAdminOnly, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request().query(`
      SELECT a.AdminId, a.Role, a.Permissions, a.CreatedAt,
        u.UserId, u.FullName, u.Email, u.Avatar
      FROM AdminUsers a
      INNER JOIN Users u ON a.UserId = u.UserId
      WHERE a.IsActive = 1
      ORDER BY a.CreatedAt DESC
    `);
    res.json({ success: true, admins: result.recordset });
  } catch (error) {
    console.error('List admins error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/admins', adminAuth, superAdminOnly, async (req, res) => {
  const userId = Number.parseInt(req.body?.userId, 10);
  const role = String(req.body?.role || 'moderator').trim().toLowerCase();
  const requestedPermissions = req.body?.permissions ?? [];
  if (!Number.isInteger(userId) || userId <= 0 || !ALLOWED_ADMIN_ROLES.has(role)) {
    return res.status(400).json({ success: false, message: 'User hoặc vai trò không hợp lệ' });
  }
  if (!Array.isArray(requestedPermissions)) {
    return res.status(400).json({ success: false, message: 'Danh sách quyền không hợp lệ' });
  }
  const permissions = [...new Set(requestedPermissions.map(permission => String(permission).trim()))];
  if (permissions.length > ALLOWED_ADMIN_PERMISSIONS.size ||
      permissions.some(permission => !ALLOWED_ADMIN_PERMISSIONS.has(permission))) {
    return res.status(400).json({ success: false, message: 'Có quyền quản trị không được hỗ trợ' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const user = await transaction.request()
      .input('userId', sql.Int, userId)
      .query('SELECT UserId, IsActive FROM Users WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');
    if (!user.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'User không tồn tại' });
    }
    if (!user.recordset[0].IsActive) {
      await transaction.rollback();
      return res.status(400).json({ success: false, message: 'Không thể cấp quyền cho tài khoản bị vô hiệu hóa' });
    }

    const existing = await transaction.request()
      .input('userId', sql.Int, userId)
      .query('SELECT AdminId, IsActive FROM AdminUsers WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');
    if (existing.recordset[0]?.IsActive) {
      await transaction.rollback();
      return res.status(409).json({ success: false, message: 'User đã là admin' });
    }

    const inserted = await transaction.request()
      .input('userId', sql.Int, userId)
      .input('role', sql.NVarChar(50), role)
      .input('permissions', sql.NVarChar(sql.MAX), JSON.stringify(permissions))
      .input('createdBy', sql.Int, req.userId)
      .query(`
        UPDATE AdminUsers
        SET Role = @role,
            Permissions = @permissions,
            CreatedBy = @createdBy,
            IsActive = 1,
            RevokedAt = NULL
        WHERE UserId = @userId AND IsActive = 0;

        IF @@ROWCOUNT = 0
          INSERT INTO AdminUsers (UserId, Role, Permissions, CreatedBy, IsActive)
          VALUES (@userId, @role, @permissions, @createdBy, 1);

        SELECT AdminId FROM AdminUsers WHERE UserId = @userId;
      `);
    const adminId = inserted.recordset[0].AdminId;
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, adminId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ userId, role, permissions }))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'GRANT_ADMIN', 'admin', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã thêm admin mới' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Add admin error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.delete('/admins/:adminId', adminAuth, superAdminOnly, async (req, res) => {
  const adminId = Number.parseInt(req.params.adminId, 10);
  if (!Number.isInteger(adminId) || adminId <= 0) {
    return res.status(400).json({ success: false, message: 'Admin không hợp lệ' });
  }
  if (adminId === req.adminId) {
    return res.status(400).json({ success: false, message: 'Không thể xóa chính mình' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const target = await transaction.request()
      .input('adminId', sql.Int, adminId)
      .query(`
        SELECT AdminId, UserId, Role, Permissions
        FROM AdminUsers WITH (UPDLOCK, HOLDLOCK)
        WHERE AdminId = @adminId
          AND IsActive = 1
      `);
    if (!target.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Admin không tồn tại' });
    }

    if (target.recordset[0].Role === 'super_admin') {
      const superAdmins = await transaction.request().query(`
        SELECT COUNT(*) AS Total
        FROM AdminUsers WITH (UPDLOCK, HOLDLOCK)
        WHERE Role = 'super_admin' AND IsActive = 1
      `);
      if (superAdmins.recordset[0].Total <= 1) {
        await transaction.rollback();
        return res.status(409).json({ success: false, message: 'Không thể xóa super admin cuối cùng' });
      }
    }

    await transaction.request()
      .input('userId', sql.Int, target.recordset[0].UserId)
      .query('UPDATE Users SET TokenVersion = ISNULL(TokenVersion, 0) + 1 WHERE UserId = @userId');
    await transaction.request()
      .input('adminId', sql.Int, adminId)
      .query(`
        UPDATE AdminUsers
        SET IsActive = 0, RevokedAt = GETDATE()
        WHERE AdminId = @adminId AND IsActive = 1
      `);
    await transaction.request()
      .input('actorAdminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, adminId)
      .input('oldValue', sql.NVarChar(sql.MAX), JSON.stringify(target.recordset[0]))
      .input('ip', sql.NVarChar(50), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, OldValue, IpAddress)
        VALUES (@actorAdminId, 'REVOKE_ADMIN', 'admin', @entityId, @oldValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã xóa quyền admin' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Remove admin error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
