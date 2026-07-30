const express = require('express');
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();
for (const parameter of ['userId', 'friendshipId']) {
  router.param(parameter, (req, res, next, rawValue) => {
    const value = Number(rawValue);
    if (!Number.isInteger(value) || value <= 0) {
      return res.status(400).json({ message: `${parameter} không hợp lệ` });
    }
    req.params[parameter] = value;
    next();
  });
}

// Lấy danh sách bạn bè
router.get('/', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT DISTINCT u.UserId, u.FullName, u.Username, u.Avatar,
               CASE WHEN ISNULL(settings.ShowOnlineStatus, 1) = 1
                 THEN u.IsOnline ELSE CAST(0 AS BIT) END AS IsOnline,
               CASE WHEN ISNULL(settings.ShowOnlineStatus, 1) = 1
                 THEN u.LastSeen ELSE NULL END AS LastSeen,
               u.Bio
        FROM Users u
        INNER JOIN Friendships f ON (f.RequesterId = u.UserId OR f.AddresseeId = u.UserId)
        LEFT JOIN UserSettings settings ON settings.UserId = u.UserId
        WHERE f.Status = 'accepted' 
          AND (f.RequesterId = @userId OR f.AddresseeId = @userId)
          AND u.UserId != @userId
          AND u.IsActive = 1
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = u.UserId)
              OR
              (blocked.UserId = u.UserId AND blocked.BlockedUserId = @userId)
          )
        ORDER BY u.FullName
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy danh sách bạn bè:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Gợi ý kết bạn
router.get('/suggestions', authMiddleware, async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 10, 1), 50);
    const pool = await getConnection();
    
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT TOP (@limit) u.UserId, u.FullName, u.Username, u.Avatar, u.Bio
        FROM Users u
        WHERE u.UserId != @userId 
          AND u.IsActive = 1
          AND u.UserId NOT IN (
            SELECT CASE WHEN RequesterId = @userId THEN AddresseeId ELSE RequesterId END
            FROM Friendships 
            WHERE (RequesterId = @userId OR AddresseeId = @userId)
          )
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = u.UserId)
              OR
              (blocked.UserId = u.UserId AND blocked.BlockedUserId = @userId)
          )
        ORDER BY NEWID()
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi gợi ý bạn bè:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy lời mời kết bạn đã nhận
router.get('/requests', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT f.FriendshipId, u.UserId, u.FullName, u.Username, u.Avatar, u.Bio, f.CreatedAt
        FROM Friendships f
        INNER JOIN Users u ON f.RequesterId = u.UserId
        WHERE f.AddresseeId = @userId
          AND f.Status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = u.UserId)
              OR
              (blocked.UserId = u.UserId AND blocked.BlockedUserId = @userId)
          )
        ORDER BY f.CreatedAt DESC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy lời mời:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy lời mời kết bạn đã gửi
router.get('/requests/sent', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT f.FriendshipId, u.UserId, u.FullName, u.Username, u.Avatar, u.Bio, f.CreatedAt
        FROM Friendships f
        INNER JOIN Users u ON f.AddresseeId = u.UserId
        WHERE f.RequesterId = @userId
          AND f.Status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = u.UserId)
              OR
              (blocked.UserId = u.UserId AND blocked.BlockedUserId = @userId)
          )
        ORDER BY f.CreatedAt DESC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy lời mời đã gửi:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Gửi lời mời kết bạn
router.post('/request/:userId', authMiddleware, createRateLimiter('friendRequest'), async (req, res) => {
  let transaction;
  try {
    const addresseeId = parseInt(req.params.userId);

    if (addresseeId === req.user.userId) {
      return res.status(400).json({ message: 'Không thể kết bạn với chính mình' });
    }
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Kiểm tra user tồn tại
    const userCheck = await transaction.request()
      .input('userId', sql.Int, addresseeId)
      .query('SELECT UserId FROM Users WHERE UserId = @userId AND IsActive = 1');
    
    if (userCheck.recordset.length === 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ message: 'Người dùng không tồn tại' });
    }

    // Kiểm tra đã có quan hệ chưa
    const check = await transaction.request()
      .input('requesterId', sql.Int, req.user.userId)
      .input('addresseeId', sql.Int, addresseeId)
      .query(`
        SELECT FriendshipId, Status FROM Friendships WITH (UPDLOCK, HOLDLOCK)
        WHERE (RequesterId = @requesterId AND AddresseeId = @addresseeId)
           OR (RequesterId = @addresseeId AND AddresseeId = @requesterId)
      `);

    if (check.recordset.length > 0) {
      const status = check.recordset[0].Status;
      if (status === 'accepted') {
        await transaction.rollback();
        transaction = null;
        return res.status(400).json({ message: 'Đã là bạn bè' });
      } else if (status === 'pending') {
        await transaction.rollback();
        transaction = null;
        return res.status(400).json({ message: 'Đã gửi lời mời kết bạn' });
      }
    }

    // Kiểm tra bị chặn
    const blockCheck = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .input('blockedId', sql.Int, addresseeId)
      .query(`
        SELECT BlockId FROM BlockedUsers 
        WHERE (UserId = @userId AND BlockedUserId = @blockedId)
           OR (UserId = @blockedId AND BlockedUserId = @userId)
      `);
    
    if (blockCheck.recordset.length > 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(400).json({ message: 'Không thể gửi lời mời kết bạn' });
    }

    const friendshipRequest = transaction.request()
      .input('requesterId', sql.Int, req.user.userId)
      .input('addresseeId', sql.Int, addresseeId);
    let result;
    if (check.recordset[0]) {
      result = await friendshipRequest
        .input('friendshipId', sql.Int, check.recordset[0].FriendshipId)
        .query(`
          UPDATE Friendships
          SET RequesterId = @requesterId,
              AddresseeId = @addresseeId,
              Status = 'pending',
              UpdatedAt = GETDATE()
          OUTPUT INSERTED.FriendshipId
          WHERE FriendshipId = @friendshipId
        `);
    } else {
      result = await friendshipRequest.query(`
          INSERT INTO Friendships (RequesterId, AddresseeId, Status)
          OUTPUT INSERTED.FriendshipId
          VALUES (@requesterId, @addresseeId, 'pending')
        `);
    }

    // Tạo thông báo
    await transaction.request()
      .input('userId', sql.Int, addresseeId)
      .input('actorId', sql.Int, req.user.userId)
      .input('type', sql.NVarChar, 'friend_request')
      .input('entityType', sql.NVarChar, 'friendship')
      .input('entityId', sql.Int, result.recordset[0].FriendshipId)
      .query(`
        INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
        SELECT @userId, @actorId, @type, @entityType, @entityId, N'đã gửi lời mời kết bạn'
        WHERE ISNULL((
          SELECT NotifyFriendRequests FROM UserSettings WHERE UserId = @userId
        ), 1) = 1
      `);

    await transaction.commit();
    transaction = null;
    res.status(201).json({ 
      message: 'Đã gửi lời mời kết bạn',
      friendshipId: result.recordset[0].FriendshipId
    });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi gửi lời mời:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Chấp nhận lời mời
router.put('/accept/:friendshipId', authMiddleware, async (req, res) => {
  let transaction;
  try {
    const pool = await getConnection();
    const friendshipId = parseInt(req.params.friendshipId);
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Kiểm tra lời mời tồn tại và thuộc về user
    const check = await transaction.request()
      .input('friendshipId', sql.Int, friendshipId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT FriendshipId, RequesterId
        FROM Friendships WITH (UPDLOCK, HOLDLOCK)
        WHERE FriendshipId = @friendshipId
          AND AddresseeId = @userId
          AND Status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @userId AND blocked.BlockedUserId = RequesterId)
              OR
              (blocked.UserId = RequesterId AND blocked.BlockedUserId = @userId)
          )
      `);

    if (check.recordset.length === 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ message: 'Lời mời không tồn tại' });
    }

    await transaction.request()
      .input('friendshipId', sql.Int, friendshipId)
      .query(`
        UPDATE Friendships SET Status = 'accepted', UpdatedAt = GETDATE()
        WHERE FriendshipId = @friendshipId
      `);

    // Tạo thông báo cho người gửi
    const requesterId = check.recordset[0].RequesterId;
    await transaction.request()
      .input('userId', sql.Int, requesterId)
      .input('actorId', sql.Int, req.user.userId)
      .input('type', sql.NVarChar, 'friend_accepted')
      .input('entityType', sql.NVarChar, 'friendship')
      .input('entityId', sql.Int, friendshipId)
      .query(`
        INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
        SELECT @userId, @actorId, @type, @entityType, @entityId, N'đã chấp nhận lời mời kết bạn'
        WHERE ISNULL((
          SELECT NotifyFriendRequests FROM UserSettings WHERE UserId = @userId
        ), 1) = 1
      `);

    await transaction.commit();
    transaction = null;
    res.json({ message: 'Đã chấp nhận lời mời kết bạn' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi chấp nhận:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Từ chối lời mời
router.put('/reject/:friendshipId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const friendshipId = parseInt(req.params.friendshipId);

    // Kiểm tra và xóa lời mời
    const result = await pool.request()
      .input('friendshipId', sql.Int, friendshipId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        DELETE FROM Friendships 
        WHERE FriendshipId = @friendshipId AND AddresseeId = @userId AND Status = 'pending'
      `);

    if (result.rowsAffected[0] === 0) {
      return res.status(404).json({ message: 'Lời mời không tồn tại' });
    }

    res.json({ message: 'Đã từ chối lời mời kết bạn' });
  } catch (error) {
    console.error('Lỗi từ chối:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Hủy lời mời đã gửi
router.delete('/request/:userId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('requesterId', sql.Int, req.user.userId)
      .input('addresseeId', sql.Int, parseInt(req.params.userId))
      .query(`
        DELETE FROM Friendships 
        WHERE RequesterId = @requesterId AND AddresseeId = @addresseeId AND Status = 'pending'
      `);

    res.json({ message: 'Đã hủy lời mời kết bạn' });
  } catch (error) {
    console.error('Lỗi hủy lời mời:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Hủy kết bạn
router.delete('/:userId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('userId1', sql.Int, req.user.userId)
      .input('userId2', sql.Int, req.params.userId)
      .query(`
        DELETE FROM Friendships 
        WHERE (RequesterId = @userId1 AND AddresseeId = @userId2)
           OR (RequesterId = @userId2 AND AddresseeId = @userId1)
      `);

    res.json({ message: 'Đã hủy kết bạn' });
  } catch (error) {
    console.error('Lỗi hủy kết bạn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

module.exports = router;
