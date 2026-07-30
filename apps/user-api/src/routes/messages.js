const express = require('express');
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');
const { containsBannedWord } = require('../services/systemSettings');

const router = express.Router();

async function emitToConversation(req, pool, conversationId, eventName, payload, excludeUserId = null) {
  const io = req.app.get('io');
  if (!io) return;
  const participants = await pool.request()
    .input('conversationId', sql.Int, conversationId)
    .query(`
      SELECT UserId
      FROM ConversationParticipants
      WHERE ConversationId = @conversationId AND LeftAt IS NULL
    `);
  for (const participant of participants.recordset) {
    if (participant.UserId !== excludeUserId) {
      io.to(`user:${participant.UserId}`).emit(eventName, payload);
    }
  }
}

function emitToConversationSafely(
  req,
  pool,
  conversationId,
  eventName,
  payload,
  excludeUserId = null
) {
  void emitToConversation(
    req,
    pool,
    conversationId,
    eventName,
    payload,
    excludeUserId
  ).catch((error) => {
    console.error(`[realtime] Không thể phát ${eventName} cho conversation ${conversationId}:`, error);
  });
}

async function emitReactionUpdate(req, pool, messageId, conversationId) {
  const reactionResult = await pool.request()
    .input('messageId', sql.Int, messageId)
    .query(`
      SELECT ReactionType, UserId
      FROM MessageReactions
      WHERE MessageId = @messageId
      ORDER BY CreatedAt
    `);
  const reactions = reactionResult.recordset
    .map((reaction) => `${reaction.ReactionType}:${reaction.UserId}`)
    .join(',') || null;
  await emitToConversation(req, pool, conversationId, 'reaction_update', {
    messageId,
    reactions,
    changedBy: req.user.userId
  }, req.user.userId);
}

function emitReactionUpdateSafely(req, pool, messageId, conversationId) {
  void emitReactionUpdate(req, pool, messageId, conversationId).catch((error) => {
    console.error(`[realtime] Không thể phát reaction cho message ${messageId}:`, error);
  });
}

// Mọi thao tác nhắn tin đều cần đăng nhập. Param guards bên dưới bảo đảm
// người dùng không thể đọc hoặc sửa dữ liệu của cuộc trò chuyện khác.
router.use(authMiddleware);

router.param('conversationId', async (req, res, next, rawConversationId) => {
  try {
    const conversationId = Number(rawConversationId);
    if (!Number.isInteger(conversationId) || conversationId <= 0) {
      return res.status(400).json({ message: 'Mã cuộc trò chuyện không hợp lệ' });
    }

    const pool = await getConnection();
    const access = await pool.request()
      .input('conversationId', sql.Int, conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT cp.Role, c.ConversationType
        FROM ConversationParticipants cp
        INNER JOIN Conversations c ON c.ConversationId = cp.ConversationId
        WHERE cp.ConversationId = @conversationId
          AND cp.UserId = @userId
          AND cp.LeftAt IS NULL
      `);

    if (!access.recordset[0]) {
      return res.status(403).json({ message: 'Bạn không có quyền truy cập cuộc trò chuyện này' });
    }

    req.conversationAccess = access.recordset[0];
    next();
  } catch (error) {
    next(error);
  }
});

router.param('messageId', async (req, res, next, rawMessageId) => {
  try {
    const messageId = Number(rawMessageId);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ message: 'Mã tin nhắn không hợp lệ' });
    }

    const pool = await getConnection();
    const access = await pool.request()
      .input('messageId', sql.Int, messageId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT m.ConversationId, m.SenderId, m.CreatedAt
        FROM Messages m
        INNER JOIN ConversationParticipants cp
          ON cp.ConversationId = m.ConversationId
         AND cp.UserId = @userId
         AND cp.LeftAt IS NULL
        WHERE m.MessageId = @messageId
      `);

    if (!access.recordset[0]) {
      return res.status(404).json({ message: 'Tin nhắn không tồn tại hoặc bạn không có quyền truy cập' });
    }

    req.messageAccess = access.recordset[0];
    next();
  } catch (error) {
    next(error);
  }
});

router.param('userId', (req, res, next, rawUserId) => {
  const userId = Number(rawUserId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: 'Mã người dùng không hợp lệ' });
  }
  req.params.userId = userId;
  next();
});

// Lấy danh sách cuộc trò chuyện (cả private và group)
router.get('/conversations', async (req, res) => {
  try {
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
    const offset = (page - 1) * limit;
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT
          c.ConversationId, 
          ISNULL(c.ConversationType, 'private') as ConversationType,
          c.GroupName,
          c.GroupAvatar,
          CASE 
            WHEN ISNULL(c.ConversationType, 'private') = 'group' THEN NULL
            ELSE otherUser.UserId
          END as UserId,
          CASE 
            WHEN ISNULL(c.ConversationType, 'private') = 'group' THEN c.GroupName
            ELSE otherUser.FullName
          END as FullName,
          CASE 
            WHEN ISNULL(c.ConversationType, 'private') = 'group' THEN c.GroupAvatar
            ELSE otherUser.Avatar
          END as Avatar,
          CASE 
            WHEN ISNULL(c.ConversationType, 'private') = 'group' THEN 1
            ELSE ISNULL(otherUser.IsOnline, 0)
          END as IsOnline,
          cp.Nickname,
          lastMessage.Content as LastMessage,
          COALESCE(c.LastMessageAt, lastMessage.CreatedAt) as LastMessageTime,
          unreadStats.UnreadCount,
          memberStats.MemberCount
        FROM Conversations c
        INNER JOIN ConversationParticipants cp ON c.ConversationId = cp.ConversationId AND cp.UserId = @userId
        OUTER APPLY (
          SELECT TOP 1 u2.UserId, u2.FullName, u2.Avatar,
                 CASE WHEN ISNULL(settings.ShowOnlineStatus, 1) = 1
                   THEN u2.IsOnline ELSE CAST(0 AS BIT) END AS IsOnline
          FROM ConversationParticipants cp3
          INNER JOIN Users u2 ON cp3.UserId = u2.UserId
          LEFT JOIN UserSettings settings ON settings.UserId = u2.UserId
          WHERE cp3.ConversationId = c.ConversationId
            AND cp3.UserId <> @userId
            AND cp3.LeftAt IS NULL
          ORDER BY cp3.ParticipantId
        ) otherUser
        OUTER APPLY (
          SELECT TOP 1 message.Content, message.CreatedAt
          FROM Messages message
          WHERE message.ConversationId = c.ConversationId
            AND message.IsDeleted = 0
          ORDER BY message.CreatedAt DESC, message.MessageId DESC
        ) lastMessage
        OUTER APPLY (
          SELECT COUNT(*) AS UnreadCount
          FROM Messages unread
          WHERE unread.ConversationId = c.ConversationId
            AND unread.MessageId > ISNULL(cp.LastReadMessageId, 0)
            AND unread.SenderId <> @userId
            AND unread.IsDeleted = 0
        ) unreadStats
        OUTER APPLY (
          SELECT COUNT(*) AS MemberCount
          FROM ConversationParticipants member
          WHERE member.ConversationId = c.ConversationId
            AND member.LeftAt IS NULL
        ) memberStats
        WHERE cp.LeftAt IS NULL
        ORDER BY LastMessageTime DESC, c.ConversationId DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy conversations:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tạo nhóm chat mới
router.post('/conversations/group', createRateLimiter('createConversation'), async (req, res) => {
  const groupName = String(req.body.groupName || '').trim().slice(0, 100);
  const memberIds = [...new Set((Array.isArray(req.body.memberIds) ? req.body.memberIds : [])
    .map(Number)
    .filter((id) => Number.isInteger(id) && id > 0 && id !== req.user.userId))];
  if (!groupName || memberIds.length < 2 || memberIds.length > 100) {
    return res.status(400).json({ message: 'Cần tên nhóm và từ 2 đến 100 thành viên hợp lệ' });
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const validUsersRequest = transaction.request();
    validUsersRequest.input('createdBy', sql.Int, req.user.userId);
    const memberPlaceholders = memberIds.map((memberId, index) => {
      const parameterName = `memberId${index}`;
      validUsersRequest.input(parameterName, sql.Int, memberId);
      return `@${parameterName}`;
    });
    const validUsers = await validUsersRequest.query(`
        SELECT UserId FROM Users
        WHERE IsActive = 1
          AND UserId IN (${memberPlaceholders.join(', ')})
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @createdBy AND blocked.BlockedUserId = Users.UserId)
              OR
              (blocked.UserId = Users.UserId AND blocked.BlockedUserId = @createdBy)
          )
      `);
    if (validUsers.recordset.length !== memberIds.length) {
      await transaction.rollback();
      return res.status(400).json({ message: 'Một hoặc nhiều thành viên không tồn tại' });
    }

    const newConv = await transaction.request()
      .input('groupName', sql.NVarChar(100), groupName)
      .input('createdBy', sql.Int, req.user.userId)
      .query(`
        INSERT INTO Conversations (ConversationType, GroupName, CreatedBy)
        VALUES ('group', @groupName, @createdBy);
        SELECT SCOPE_IDENTITY() as ConversationId
      `);
    
    const conversationId = newConv.recordset[0].ConversationId;

    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        INSERT INTO ConversationParticipants (ConversationId, UserId, Role)
        VALUES (@conversationId, @userId, 'admin')
      `);

    for (const memberId of memberIds) {
      await transaction.request()
        .input('conversationId', sql.Int, conversationId)
        .input('userId', sql.Int, memberId)
        .query(`
          INSERT INTO ConversationParticipants (ConversationId, UserId, Role)
          VALUES (@conversationId, @userId, 'member')
        `);
    }

    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('senderId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(500), `đã tạo nhóm "${groupName}"`)
      .query(`
        INSERT INTO Messages (ConversationId, SenderId, Content, MessageType)
        VALUES (@conversationId, @senderId, @content, 'system')
      `);

    await transaction.commit();
    res.status(201).json({ conversationId, message: 'Tạo nhóm thành công' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Lỗi tạo nhóm:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy thành viên nhóm
router.get('/conversations/:conversationId/members', async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .query(`
        SELECT u.UserId, u.FullName, u.Avatar,
               CASE WHEN ISNULL(settings.ShowOnlineStatus, 1) = 1
                 THEN u.IsOnline ELSE CAST(0 AS BIT) END AS IsOnline,
               cp.Role, cp.JoinedAt
        FROM ConversationParticipants cp
        INNER JOIN Users u ON cp.UserId = u.UserId
        LEFT JOIN UserSettings settings ON settings.UserId = u.UserId
        WHERE cp.ConversationId = @conversationId AND cp.LeftAt IS NULL
        ORDER BY cp.Role DESC, cp.JoinedAt ASC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy thành viên:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Thêm thành viên vào nhóm
router.post('/conversations/:conversationId/members', async (req, res) => {
  let transaction;
  try {
    const { userIds } = req.body;
    const conversationId = Number(req.params.conversationId);
    const pool = await getConnection();

    const memberIds = [...new Set((Array.isArray(userIds) ? userIds : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0 && id !== req.user.userId))];
    if (memberIds.length === 0 || memberIds.length > 100) {
      return res.status(400).json({ message: 'Danh sách thành viên không hợp lệ' });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const access = await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('adminId', sql.Int, req.user.userId)
      .query(`
        SELECT c.ConversationType, participant.Role
        FROM Conversations c WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN ConversationParticipants participant WITH (UPDLOCK, HOLDLOCK)
          ON participant.ConversationId = c.ConversationId
         AND participant.UserId = @adminId
         AND participant.LeftAt IS NULL
        WHERE c.ConversationId = @conversationId
      `);
    if (
      access.recordset[0]?.ConversationType !== 'group' ||
      access.recordset[0]?.Role !== 'admin'
    ) {
      await transaction.rollback();
      transaction = null;
      return res.status(403).json({ message: 'Chỉ quản trị viên nhóm mới được thêm thành viên' });
    }

    const validUsersRequest = transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('adminId', sql.Int, req.user.userId);
    const placeholders = memberIds.map((userId, index) => {
      const parameter = `memberId${index}`;
      validUsersRequest.input(parameter, sql.Int, userId);
      return `@${parameter}`;
    });
    const validUsers = await validUsersRequest.query(`
      SELECT userAccount.UserId,
             CASE
               WHEN participant.ParticipantId IS NULL OR participant.LeftAt IS NOT NULL
               THEN 1 ELSE 0
             END AS WillAdd
      FROM Users userAccount
      LEFT JOIN ConversationParticipants participant WITH (UPDLOCK, HOLDLOCK)
        ON participant.ConversationId = @conversationId
       AND participant.UserId = userAccount.UserId
      WHERE userAccount.UserId IN (${placeholders.join(', ')})
        AND userAccount.IsActive = 1
        AND NOT EXISTS (
          SELECT 1
          FROM BlockedUsers blocked
          WHERE
            (blocked.UserId = @adminId AND blocked.BlockedUserId = userAccount.UserId)
            OR
            (blocked.UserId = userAccount.UserId AND blocked.BlockedUserId = @adminId)
        )
    `);
    if (validUsers.recordset.length !== memberIds.length) {
      await transaction.rollback();
      transaction = null;
      return res.status(400).json({
        message: 'Một hoặc nhiều thành viên không hoạt động, không tồn tại hoặc đã chặn bạn'
      });
    }

    const memberCount = await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .query(`
        SELECT COUNT(*) AS MemberCount
        FROM ConversationParticipants WITH (UPDLOCK, HOLDLOCK)
        WHERE ConversationId = @conversationId AND LeftAt IS NULL
      `);
    const additions = validUsers.recordset.filter((row) => row.WillAdd).length;
    if (memberCount.recordset[0].MemberCount + additions > 101) {
      await transaction.rollback();
      transaction = null;
      return res.status(409).json({ message: 'Nhóm đã đạt giới hạn 101 thành viên' });
    }

    for (const userId of memberIds) {
      await transaction.request()
        .input('conversationId', sql.Int, conversationId)
        .input('userId', sql.Int, userId)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM ConversationParticipants WHERE ConversationId = @conversationId AND UserId = @userId)
          INSERT INTO ConversationParticipants (ConversationId, UserId, Role)
          VALUES (@conversationId, @userId, 'member')
          ELSE IF EXISTS (
            SELECT 1
            FROM ConversationParticipants
            WHERE ConversationId = @conversationId
              AND UserId = @userId
              AND LeftAt IS NOT NULL
          )
          UPDATE ConversationParticipants
          SET LeftAt = NULL, Role = 'member'
          WHERE ConversationId = @conversationId AND UserId = @userId
        `);
    }

    await transaction.commit();
    transaction = null;
    res.json({ message: 'Đã thêm thành viên' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi thêm thành viên:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tắt/bật thông báo conversation
router.put('/conversations/:conversationId/mute', async (req, res) => {
  try {
    const { muted } = req.body;
    const pool = await getConnection();
    
    await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .input('isMuted', sql.Bit, muted ? 1 : 0)
      .query(`
        UPDATE ConversationParticipants 
        SET IsMuted = @isMuted 
        WHERE ConversationId = @conversationId AND UserId = @userId
      `);

    res.json({ message: muted ? 'Đã tắt thông báo' : 'Đã bật thông báo', muted });
  } catch (error) {
    console.error('Lỗi mute:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Rời nhóm
router.delete('/conversations/:conversationId/leave', async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        UPDATE ConversationParticipants 
        SET LeftAt = GETDATE() 
        WHERE ConversationId = @conversationId AND UserId = @userId
      `);

    res.json({ message: 'Đã rời nhóm' });
  } catch (error) {
    console.error('Lỗi rời nhóm:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy tin nhắn của cuộc trò chuyện
router.get('/conversations/:conversationId', async (req, res) => {
  try {
    const pool = await getConnection();
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const result = await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT TOP (@limit)
               m.MessageId, m.Content, m.MessageType, m.CreatedAt,
               CASE
                 WHEN m.SenderId = @userId OR EXISTS (
                   SELECT 1 FROM MessageReadStatus readStatus
                   WHERE readStatus.MessageId = m.MessageId
                     AND readStatus.UserId = @userId
                 ) THEN 1 ELSE 0
               END AS IsRead,
               ISNULL(m.IsEdited, 0) as IsEdited,
               m.ReplyToMessageId, m.ForwardedFromMessageId,
               u.UserId, u.FullName, u.Avatar,
               rm.Content as ReplyToContent, ru.FullName as ReplyToUser
        FROM Messages m
        INNER JOIN Users u ON m.SenderId = u.UserId
        LEFT JOIN Messages rm ON m.ReplyToMessageId = rm.MessageId
        LEFT JOIN Users ru ON rm.SenderId = ru.UserId
        WHERE m.ConversationId = @conversationId 
          AND m.IsDeleted = 0
          AND NOT EXISTS (SELECT 1 FROM MessageDeletedFor mdf WHERE mdf.MessageId = m.MessageId AND mdf.UserId = @userId)
        ORDER BY m.CreatedAt DESC, m.MessageId DESC
      `);
    result.recordset.reverse();

    // Chỉ lấy reaction của trang tin nhắn hiện tại, không quét toàn bộ lịch sử.
    let reactionRows = [];
    let mediaRows = [];
    if (result.recordset.length > 0) {
      const reactionRequest = pool.request();
      const placeholders = result.recordset.map((message, index) => {
        reactionRequest.input(`messageId${index}`, sql.Int, message.MessageId);
        return `@messageId${index}`;
      });
      const reactions = await reactionRequest.query(`
        SELECT MessageId, ReactionType, UserId
        FROM MessageReactions
        WHERE MessageId IN (${placeholders.join(', ')})
      `);
      reactionRows = reactions.recordset;

      const mediaRequest = pool.request();
      const mediaPlaceholders = result.recordset.map((message, index) => {
        mediaRequest.input(`mediaMessageId${index}`, sql.Int, message.MessageId);
        return `@mediaMessageId${index}`;
      });
      const media = await mediaRequest.query(`
        SELECT MediaId, MessageId, MediaType, MediaUrl, FileName
        FROM MessageMedia
        WHERE MessageId IN (${mediaPlaceholders.join(', ')})
        ORDER BY MediaId
      `);
      mediaRows = media.recordset;
    }

    // Map reactions vào messages
    const reactionMap = {};
    reactionRows.forEach(r => {
      if (!reactionMap[r.MessageId]) reactionMap[r.MessageId] = [];
      reactionMap[r.MessageId].push(`${r.ReactionType}:${r.UserId}`);
    });
    const mediaMap = {};
    mediaRows.forEach((media) => {
      if (!mediaMap[media.MessageId]) mediaMap[media.MessageId] = [];
      mediaMap[media.MessageId].push(media);
    });

    const messagesWithReactions = result.recordset.map(msg => ({
      ...msg,
      Reactions: reactionMap[msg.MessageId]?.join(',') || null,
      Media: mediaMap[msg.MessageId] || []
    }));

    // Con trỏ đọc giúp việc đếm unread là truy vấn range trên index thay vì
    // NOT EXISTS qua toàn bộ MessageReadStatus.
    const lastReadMessageId = result.recordset.length > 0
      ? Math.max(...result.recordset.map(message => message.MessageId))
      : null;
    await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .input('lastReadMessageId', sql.Int, lastReadMessageId)
      .query(`
        UPDATE ConversationParticipants
        SET LastReadMessageId = CASE
          WHEN @lastReadMessageId IS NOT NULL
            AND @lastReadMessageId > ISNULL(LastReadMessageId, 0)
          THEN @lastReadMessageId
          ELSE LastReadMessageId
        END
        WHERE ConversationId = @conversationId
          AND UserId = @userId;

        INSERT INTO MessageReadStatus (MessageId, UserId, ReadAt)
        SELECT message.MessageId, @userId, GETDATE()
        FROM Messages message
        WHERE message.ConversationId = @conversationId
          AND message.SenderId <> @userId
          AND message.MessageId <= @lastReadMessageId
          AND NOT EXISTS (
            SELECT 1 FROM MessageReadStatus readStatus WITH (UPDLOCK, HOLDLOCK)
            WHERE readStatus.MessageId = message.MessageId
              AND readStatus.UserId = @userId
          )
      `);

    res.json(messagesWithReactions);
  } catch (error) {
    console.error('Lỗi lấy messages:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tạo hoặc lấy cuộc trò chuyện với user
router.post('/conversations/user/:userId', createRateLimiter('createConversation'), async (req, res) => {
  const otherUserId = req.params.userId;
  if (otherUserId === req.user.userId) {
    return res.status(400).json({ message: 'Không thể tạo cuộc trò chuyện với chính mình' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const targetUser = await transaction.request()
      .input('userId', sql.Int, otherUserId)
      .input('requesterId', sql.Int, req.user.userId)
      .query(`
        SELECT UserId
        FROM Users WITH (HOLDLOCK)
        WHERE UserId = @userId
          AND IsActive = 1
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @requesterId AND blocked.BlockedUserId = @userId)
              OR
              (blocked.UserId = @userId AND blocked.BlockedUserId = @requesterId)
          )
          AND (
            ISNULL((
              SELECT settings.AllowMessagesFrom
              FROM UserSettings settings
              WHERE settings.UserId = @userId
            ), 'everyone') = 'everyone'
            OR (
              ISNULL((
                SELECT settings.AllowMessagesFrom
                FROM UserSettings settings
                WHERE settings.UserId = @userId
              ), 'everyone') = 'friends'
              AND EXISTS (
                SELECT 1
                FROM Friendships friendship
                WHERE friendship.Status = 'accepted'
                  AND (
                    (friendship.RequesterId = @requesterId AND friendship.AddresseeId = @userId)
                    OR
                    (friendship.RequesterId = @userId AND friendship.AddresseeId = @requesterId)
                  )
              )
            )
          )
      `);
    if (!targetUser.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ message: 'Người dùng không tồn tại' });
    }

    const existing = await transaction.request()
      .input('userId1', sql.Int, req.user.userId)
      .input('userId2', sql.Int, otherUserId)
      .query(`
        SELECT c.ConversationId FROM Conversations c
        INNER JOIN ConversationParticipants cp1 ON c.ConversationId = cp1.ConversationId AND cp1.UserId = @userId1
        INNER JOIN ConversationParticipants cp2 ON c.ConversationId = cp2.ConversationId AND cp2.UserId = @userId2
        WHERE ISNULL(c.ConversationType, 'private') = 'private'
          AND (SELECT COUNT(*) FROM ConversationParticipants cp
               WHERE cp.ConversationId = c.ConversationId) = 2
      `);

    if (existing.recordset.length > 0) {
      const conversationId = existing.recordset[0].ConversationId;
      await transaction.request()
        .input('conversationId', sql.Int, conversationId)
        .input('userId1', sql.Int, req.user.userId)
        .input('userId2', sql.Int, otherUserId)
        .query(`
          UPDATE ConversationParticipants
          SET LeftAt = NULL
          WHERE ConversationId = @conversationId AND UserId IN (@userId1, @userId2)
        `);
      await transaction.commit();
      return res.json({ conversationId: existing.recordset[0].ConversationId });
    }

    const newConv = await transaction.request()
      .query(`
        INSERT INTO Conversations (ConversationType) VALUES ('private');
        SELECT SCOPE_IDENTITY() as ConversationId
      `);
    
    const conversationId = newConv.recordset[0].ConversationId;

    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('userId1', sql.Int, req.user.userId)
      .input('userId2', sql.Int, otherUserId)
      .query(`
        INSERT INTO ConversationParticipants (ConversationId, UserId) VALUES (@conversationId, @userId1);
        INSERT INTO ConversationParticipants (ConversationId, UserId) VALUES (@conversationId, @userId2);
      `);

    await transaction.commit();
    res.status(201).json({ conversationId });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Lỗi tạo conversation:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Gửi tin nhắn
router.post(
  '/conversations/:conversationId/messages',
  createRateLimiter('sendMessage'),
  validate('sendMessage'),
  async (req, res) => {
  let transaction;
  try {
    const { content, messageType, media } = req.body;
    const conversationId = parseInt(req.params.conversationId);
    const pool = await getConnection();
    const allowedMessageTypes = new Set(['text', 'image', 'video', 'file', 'voice']);
    if (!allowedMessageTypes.has(messageType || 'text')) {
      return res.status(400).json({ message: 'Loại tin nhắn không hợp lệ' });
    }
    if (!String(content || '').trim() && (!Array.isArray(media) || media.length === 0)) {
      return res.status(400).json({ message: 'Tin nhắn không được để trống' });
    }
    if (media != null && !Array.isArray(media)) {
      return res.status(400).json({ message: 'Danh sách file đính kèm không hợp lệ' });
    }
    if (Array.isArray(media) && media.length > 5) {
      return res.status(400).json({ message: 'Một tin nhắn chỉ được đính kèm tối đa 5 file' });
    }
    if (
      Array.isArray(media) &&
      media.some((item) => (
        !item ||
        !['image', 'video', 'file', 'voice'].includes(item.type) ||
        typeof item.url !== 'string' ||
        item.url.length === 0 ||
        item.url.length > 500 ||
        (item.fileName != null && String(item.fileName).length > 255)
      ))
    ) {
      return res.status(400).json({ message: 'Dữ liệu file đính kèm không hợp lệ' });
    }

    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Recheck membership while holding the participant row until the message commits.
    const checkParticipant = await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT participant.ParticipantId
        FROM ConversationParticipants participant WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN Conversations conversation
          ON conversation.ConversationId = participant.ConversationId
        WHERE participant.ConversationId = @conversationId
          AND participant.UserId = @userId
          AND participant.LeftAt IS NULL
          AND (
            conversation.ConversationType = 'group'
            OR (
              NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants otherParticipant
                INNER JOIN BlockedUsers blocked
                  ON (
                    blocked.UserId = @userId
                    AND blocked.BlockedUserId = otherParticipant.UserId
                  )
                  OR (
                    blocked.UserId = otherParticipant.UserId
                    AND blocked.BlockedUserId = @userId
                  )
                WHERE otherParticipant.ConversationId = @conversationId
                  AND otherParticipant.UserId <> @userId
                  AND otherParticipant.LeftAt IS NULL
              )
              AND NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants recipient
                LEFT JOIN UserSettings settings ON settings.UserId = recipient.UserId
                WHERE recipient.ConversationId = @conversationId
                  AND recipient.UserId <> @userId
                  AND recipient.LeftAt IS NULL
                  AND (
                    ISNULL(settings.AllowMessagesFrom, 'everyone') = 'none'
                    OR (
                      settings.AllowMessagesFrom = 'friends'
                      AND NOT EXISTS (
                        SELECT 1
                        FROM Friendships friendship
                        WHERE friendship.Status = 'accepted'
                          AND (
                            (friendship.RequesterId = @userId
                              AND friendship.AddresseeId = recipient.UserId)
                            OR
                            (friendship.RequesterId = recipient.UserId
                              AND friendship.AddresseeId = @userId)
                          )
                      )
                    )
                  )
              )
            )
          )
      `);

    if (checkParticipant.recordset.length === 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(403).json({ message: 'Bạn không có quyền gửi tin nhắn trong cuộc trò chuyện này' });
    }

    const attachmentUrls = [
      ...(Array.isArray(media) ? media.map((item) => item?.url) : []),
      ...((messageType || 'text') !== 'text' ? [content] : [])
    ].filter(Boolean);
    for (const attachmentUrl of attachmentUrls) {
      const owned = await transaction.request()
        .input('userId', sql.Int, req.user.userId)
        .input('fileUrl', sql.NVarChar(500), String(attachmentUrl).slice(0, 500))
        .query(`
          SELECT FileId FROM MediaFiles WITH (HOLDLOCK)
          WHERE UserId = @userId AND FileUrl = @fileUrl
        `);
      if (!owned.recordset[0]) {
        await transaction.rollback();
        transaction = null;
        return res.status(403).json({ message: 'Bạn không sở hữu một file đính kèm' });
      }
    }

    // Insert message và lấy ID bằng SCOPE_IDENTITY (tránh OUTPUT với trigger)
    const result = await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('senderId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(sql.MAX), content)
      .input('messageType', sql.NVarChar, messageType || 'text')
      .query(`
        INSERT INTO Messages (ConversationId, SenderId, Content, MessageType)
        VALUES (@conversationId, @senderId, @content, @messageType);
        
        SELECT m.MessageId, m.Content, m.MessageType, m.CreatedAt,
               u.UserId, u.FullName, u.Avatar
        FROM Messages m
        INNER JOIN Users u ON u.UserId = m.SenderId
        WHERE m.MessageId = SCOPE_IDENTITY();
      `);

    const message = result.recordset[0];
    message.Media = [];

    // Thêm media nếu có
    if (media && media.length > 0) {
      for (const item of media) {
        const savedMedia = await transaction.request()
          .input('messageId', sql.Int, message.MessageId)
          .input('mediaType', sql.NVarChar, item.type)
          .input('mediaUrl', sql.NVarChar, item.url)
          .input('fileName', sql.NVarChar, item.fileName)
          .query(`
            INSERT INTO MessageMedia (MessageId, MediaType, MediaUrl, FileName)
            OUTPUT INSERTED.MediaId, INSERTED.MessageId, INSERTED.MediaType,
                   INSERTED.MediaUrl, INSERTED.FileName
            VALUES (@messageId, @mediaType, @mediaUrl, @fileName)
          `);
        message.Media.push(savedMedia.recordset[0]);
      }
    }

    // Cập nhật LastMessageId và thời gian conversation
    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('messageId', sql.Int, message.MessageId)
      .query(`
        UPDATE Conversations 
        SET LastMessageId = @messageId, LastMessageAt = GETDATE(), UpdatedAt = GETDATE() 
        WHERE ConversationId = @conversationId
      `);

    await transaction.commit();
    transaction = null;
    emitToConversationSafely(
      req,
      pool,
      conversationId,
      'new_message',
      { conversationId, message },
      req.user.userId
    );
    res.status(201).json(message);
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi gửi tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Đặt biệt danh
router.put('/conversations/:conversationId/nickname', async (req, res) => {
  try {
    const { nickname, targetUserId } = req.body;
    const pool = await getConnection();

    await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, targetUserId)
      .input('nickname', sql.NVarChar, nickname)
      .query('UPDATE ConversationParticipants SET Nickname = @nickname WHERE ConversationId = @conversationId AND UserId = @userId');

    res.json({ message: 'Đã cập nhật biệt danh' });
  } catch (error) {
    console.error('Lỗi đặt biệt danh:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xóa đoạn chat
router.delete('/conversations/:conversationId', async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        INSERT INTO MessageDeletedFor (MessageId, UserId)
        SELECT m.MessageId, @userId
        FROM Messages m
        WHERE m.ConversationId = @conversationId
          AND NOT EXISTS (
            SELECT 1 FROM MessageDeletedFor d
            WHERE d.MessageId = m.MessageId AND d.UserId = @userId
          )
      `);

    res.json({ message: 'Đã xóa đoạn chat khỏi tài khoản của bạn' });
  } catch (error) {
    console.error('Lỗi xóa chat:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Chặn người dùng
router.put('/conversations/:conversationId/block', createRateLimiter('block'), async (req, res) => {
  try {
    const pool = await getConnection();
    if (req.conversationAccess.ConversationType !== 'private') {
      return res.status(400).json({ message: 'Chỉ có thể chặn trong cuộc trò chuyện riêng' });
    }
    const target = await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT TOP 1 UserId
        FROM ConversationParticipants
        WHERE ConversationId = @conversationId
          AND UserId <> @userId
          AND LeftAt IS NULL
      `);
    if (!target.recordset[0]) {
      return res.status(404).json({ message: 'Không tìm thấy người dùng cần chặn' });
    }
    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('blockedUserId', sql.Int, target.recordset[0].UserId)
      .query(`
        IF NOT EXISTS (
          SELECT 1 FROM BlockedUsers
          WHERE UserId = @userId AND BlockedUserId = @blockedUserId
        )
        INSERT INTO BlockedUsers (UserId, BlockedUserId)
        VALUES (@userId, @blockedUserId)
      `);

    res.json({ message: 'Đã chặn người dùng' });
  } catch (error) {
    console.error('Lỗi chặn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy media đã chia sẻ
router.get('/conversations/:conversationId/media', async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
    const pool = await getConnection();
    const result = await pool.request()
      .input('conversationId', sql.Int, req.params.conversationId)
      .input('userId', sql.Int, req.user.userId)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT TOP (@limit)
          shared.MediaId,
          shared.MediaType,
          shared.MediaUrl,
          shared.FileName,
          shared.CreatedAt
        FROM (
          SELECT
            messageMedia.MediaId,
            messageMedia.MediaType,
            messageMedia.MediaUrl,
            messageMedia.FileName,
            message.CreatedAt
          FROM MessageMedia messageMedia
          INNER JOIN Messages message ON message.MessageId = messageMedia.MessageId
          WHERE message.ConversationId = @conversationId
            AND ISNULL(message.IsDeleted, 0) = 0
            AND NOT EXISTS (
              SELECT 1
              FROM MessageDeletedFor deleted
              WHERE deleted.MessageId = message.MessageId
                AND deleted.UserId = @userId
            )

          UNION ALL

          SELECT
            -message.MessageId AS MediaId,
            message.MessageType AS MediaType,
            message.Content AS MediaUrl,
            message.Content AS FileName,
            message.CreatedAt
          FROM Messages message
          WHERE message.ConversationId = @conversationId
            AND ISNULL(message.IsDeleted, 0) = 0
            AND NOT EXISTS (
              SELECT 1
              FROM MessageDeletedFor deleted
              WHERE deleted.MessageId = message.MessageId
                AND deleted.UserId = @userId
            )
            AND message.MessageType IN ('image', 'video', 'file')
            AND NOT EXISTS (
              SELECT 1
              FROM MessageMedia messageMedia
              WHERE messageMedia.MessageId = message.MessageId
                AND messageMedia.MediaUrl = message.Content
            )
        ) shared
        ORDER BY shared.CreatedAt DESC, shared.MediaId DESC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy media:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Reply tin nhắn
router.post('/messages/:messageId/reply', createRateLimiter('sendMessage'), async (req, res) => {
  let transaction;
  try {
    const content = String(req.body.content || '').trim();
    const messageType = String(req.body.messageType || 'text');
    if (!content || content.length > 5000 || messageType !== 'text') {
      return res.status(400).json({ message: 'Nội dung reply không hợp lệ' });
    }
    if (containsBannedWord(content, req.systemSettings?.bannedWords || [])) {
      return res.status(422).json({ message: 'Nội dung chứa từ khóa không được phép' });
    }
    const replyToMessageId = parseInt(req.params.messageId);
    const pool = await getConnection();
    const conversationId = req.messageAccess.ConversationId;
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const replyAccess = await transaction.request()
      .input('replyToMessageId', sql.Int, replyToMessageId)
      .input('conversationId', sql.Int, conversationId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT target.MessageId
        FROM Messages target WITH (HOLDLOCK)
        INNER JOIN Conversations conversation
          ON conversation.ConversationId = target.ConversationId
        INNER JOIN ConversationParticipants participant WITH (UPDLOCK, HOLDLOCK)
          ON participant.ConversationId = target.ConversationId
         AND participant.UserId = @userId
         AND participant.LeftAt IS NULL
        WHERE target.MessageId = @replyToMessageId
          AND target.ConversationId = @conversationId
          AND target.IsDeleted = 0
          AND (
            conversation.ConversationType = 'group'
            OR (
              NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants otherParticipant
                INNER JOIN BlockedUsers blocked
                  ON (
                    blocked.UserId = @userId
                    AND blocked.BlockedUserId = otherParticipant.UserId
                  )
                  OR (
                    blocked.UserId = otherParticipant.UserId
                    AND blocked.BlockedUserId = @userId
                  )
                WHERE otherParticipant.ConversationId = @conversationId
                  AND otherParticipant.UserId <> @userId
                  AND otherParticipant.LeftAt IS NULL
              )
              AND NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants recipient
                LEFT JOIN UserSettings settings ON settings.UserId = recipient.UserId
                WHERE recipient.ConversationId = @conversationId
                  AND recipient.UserId <> @userId
                  AND recipient.LeftAt IS NULL
                  AND (
                    ISNULL(settings.AllowMessagesFrom, 'everyone') = 'none'
                    OR (
                      settings.AllowMessagesFrom = 'friends'
                      AND NOT EXISTS (
                        SELECT 1 FROM Friendships friendship
                        WHERE friendship.Status = 'accepted'
                          AND (
                            (friendship.RequesterId = @userId
                              AND friendship.AddresseeId = recipient.UserId)
                            OR
                            (friendship.RequesterId = recipient.UserId
                              AND friendship.AddresseeId = @userId)
                          )
                      )
                    )
                  )
              )
            )
          )
      `);
    if (!replyAccess.recordset[0]) {
      await transaction.rollback();
      transaction = null;
      return res.status(403).json({
        message: 'Bạn không còn quyền trả lời tin nhắn này'
      });
    }

    // Gửi tin nhắn reply
    const result = await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('senderId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(sql.MAX), content)
      .input('messageType', sql.NVarChar(20), messageType)
      .input('replyToMessageId', sql.Int, replyToMessageId)
      .query(`
        INSERT INTO Messages (ConversationId, SenderId, Content, MessageType, ReplyToMessageId)
        VALUES (@conversationId, @senderId, @content, @messageType, @replyToMessageId);
        
        SELECT m.MessageId, m.Content, m.MessageType, m.CreatedAt, m.ReplyToMessageId,
               sender.UserId, sender.FullName, sender.Avatar,
               rm.Content as ReplyToContent, ru.FullName as ReplyToUser
        FROM Messages m
        INNER JOIN Users sender ON sender.UserId = m.SenderId
        LEFT JOIN Messages rm ON m.ReplyToMessageId = rm.MessageId
        LEFT JOIN Users ru ON rm.SenderId = ru.UserId
        WHERE m.MessageId = SCOPE_IDENTITY();
      `);

    // Cập nhật conversation
    await transaction.request()
      .input('conversationId', sql.Int, conversationId)
      .input('messageId', sql.Int, result.recordset[0].MessageId)
      .query(`
        UPDATE Conversations 
        SET LastMessageId = @messageId, LastMessageAt = GETDATE() 
        WHERE ConversationId = @conversationId
      `);

    await transaction.commit();
    transaction = null;
    const replyMessage = result.recordset[0];
    emitToConversationSafely(
      req,
      pool,
      conversationId,
      'new_message',
      { conversationId, message: replyMessage },
      req.user.userId
    );
    res.status(201).json(replyMessage);
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi reply tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// React tin nhắn
router.post('/messages/:messageId/react', createRateLimiter('createReaction'), async (req, res) => {
  try {
    const reactionType = String(req.body.reactionType || '').toLowerCase();
    if (!['like', 'love', 'haha', 'wow', 'sad', 'angry'].includes(reactionType)) {
      return res.status(400).json({ message: 'Reaction không hợp lệ' });
    }
    const messageId = parseInt(req.params.messageId);
    const pool = await getConnection();

    const result = await pool.request()
      .input('messageId', sql.Int, messageId)
      .input('userId', sql.Int, req.user.userId)
      .input('reactionType', sql.NVarChar(20), reactionType)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @currentType NVARCHAR(20);
        SELECT @currentType = ReactionType
        FROM MessageReactions WITH (UPDLOCK, HOLDLOCK)
        WHERE MessageId = @messageId AND UserId = @userId;

        IF @currentType = @reactionType
        BEGIN
          DELETE FROM MessageReactions WHERE MessageId = @messageId AND UserId = @userId;
          SELECT N'removed' AS Action;
        END
        ELSE IF @currentType IS NOT NULL
        BEGIN
          UPDATE MessageReactions
          SET ReactionType = @reactionType
          WHERE MessageId = @messageId AND UserId = @userId;
          SELECT N'updated' AS Action;
        END
        ELSE
        BEGIN
          INSERT INTO MessageReactions (MessageId, UserId, ReactionType)
          VALUES (@messageId, @userId, @reactionType);
          SELECT N'added' AS Action;
        END
        COMMIT TRANSACTION;
      `);

    emitReactionUpdateSafely(req, pool, messageId, req.messageAccess.ConversationId);
    const action = result.recordset[0].Action;
    res.status(action === 'added' ? 201 : 200).json({
      [action]: true,
      reactionType
    });
  } catch (error) {
    console.error('Lỗi react tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy reactions của tin nhắn
router.get('/messages/:messageId/reactions', async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('messageId', sql.Int, req.params.messageId)
      .query(`
        SELECT mr.ReactionType, mr.CreatedAt, u.UserId, u.FullName, u.Avatar
        FROM MessageReactions mr
        INNER JOIN Users u ON mr.UserId = u.UserId
        WHERE mr.MessageId = @messageId
        ORDER BY mr.CreatedAt DESC
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy reactions:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xóa tin nhắn
router.delete('/messages/:messageId', async (req, res) => {
  try {
    const { deleteForEveryone } = req.query;
    const messageId = Number(req.params.messageId);
    const pool = await getConnection();

    if (deleteForEveryone === 'true') {
      // Chỉ người gửi mới được xóa cho mọi người
      if (req.messageAccess.SenderId !== req.user.userId) {
        return res.status(403).json({ message: 'Bạn không có quyền xóa tin nhắn này' });
      }
      
      await pool.request()
        .input('messageId', sql.Int, messageId)
        .query(`
          SET XACT_ABORT ON;
          BEGIN TRANSACTION;

          DECLARE @conversationId INT = (
            SELECT ConversationId
            FROM Messages WITH (UPDLOCK, HOLDLOCK)
            WHERE MessageId = @messageId
          );

          UPDATE Messages
          SET IsDeleted = 1, DeletedAt = GETDATE()
          WHERE MessageId = @messageId;

          DECLARE @lastMessageId INT = NULL;
          DECLARE @lastMessageAt DATETIME2 = NULL;
          SELECT TOP 1
            @lastMessageId = MessageId,
            @lastMessageAt = CreatedAt
          FROM Messages WITH (HOLDLOCK)
          WHERE ConversationId = @conversationId AND IsDeleted = 0
          ORDER BY CreatedAt DESC, MessageId DESC;

          UPDATE Conversations
          SET LastMessageId = @lastMessageId,
              LastMessageAt = @lastMessageAt,
              UpdatedAt = GETDATE()
          WHERE ConversationId = @conversationId;

          COMMIT TRANSACTION;
        `);
    } else {
      // Xóa chỉ cho mình (soft delete)
      await pool.request()
        .input('messageId', sql.Int, messageId)
        .input('userId', sql.Int, req.user.userId)
        .query(`
          IF NOT EXISTS (SELECT 1 FROM MessageDeletedFor WHERE MessageId = @messageId AND UserId = @userId)
          INSERT INTO MessageDeletedFor (MessageId, UserId) VALUES (@messageId, @userId)
        `);
    }

    if (deleteForEveryone === 'true') {
      emitToConversationSafely(req, pool, req.messageAccess.ConversationId, 'message_deleted', {
        messageId,
        deleteForEveryone: true
      }, req.user.userId);
    }
    res.json({ message: 'Đã xóa tin nhắn' });
  } catch (error) {
    console.error('Lỗi xóa tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Sửa tin nhắn (trong vòng 15 phút)
router.put('/messages/:messageId', createRateLimiter('sendMessage'), async (req, res) => {
  try {
    const content = String(req.body.content || '').trim();
    if (!content || content.length > 5000) {
      return res.status(400).json({ message: 'Nội dung tin nhắn không hợp lệ' });
    }
    if (containsBannedWord(content, req.systemSettings?.bannedWords || [])) {
      return res.status(422).json({ message: 'Nội dung chứa từ khóa không được phép' });
    }
    const messageId = parseInt(req.params.messageId);
    const pool = await getConnection();

    // Kiểm tra quyền sửa và thời gian
    const msg = await pool.request()
      .input('messageId', sql.Int, messageId)
      .query(`
        SELECT SenderId, CreatedAt, MessageType, IsDeleted
        FROM Messages
        WHERE MessageId = @messageId
      `);

    if (msg.recordset.length === 0) {
      return res.status(404).json({ message: 'Tin nhắn không tồn tại' });
    }

    if (msg.recordset[0].SenderId !== req.user.userId) {
      return res.status(403).json({ message: 'Bạn không có quyền sửa tin nhắn này' });
    }
    if (msg.recordset[0].MessageType !== 'text' || msg.recordset[0].IsDeleted) {
      return res.status(400).json({ message: 'Chỉ có thể sửa tin nhắn văn bản còn hiệu lực' });
    }

    // Kiểm tra thời gian (15 phút)
    const createdAt = new Date(msg.recordset[0].CreatedAt);
    const now = new Date();
    const diffMinutes = (now - createdAt) / (1000 * 60);
    
    if (diffMinutes > 15) {
      return res.status(400).json({ message: 'Chỉ có thể sửa tin nhắn trong vòng 15 phút' });
    }

    await pool.request()
      .input('messageId', sql.Int, messageId)
      .input('content', sql.NVarChar(sql.MAX), content)
      .query('UPDATE Messages SET Content = @content, IsEdited = 1, UpdatedAt = GETDATE() WHERE MessageId = @messageId');

    emitToConversationSafely(req, pool, req.messageAccess.ConversationId, 'message_edited', {
      messageId,
      content
    }, req.user.userId);
    res.json({ message: 'Đã sửa tin nhắn', content });
  } catch (error) {
    console.error('Lỗi sửa tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Forward tin nhắn
router.post('/messages/:messageId/forward', createRateLimiter('sendMessage'), async (req, res) => {
  let transaction;
  try {
    const { conversationIds } = req.body;
    const messageId = parseInt(req.params.messageId);
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Lấy tin nhắn gốc
    const originalMsg = await transaction.request()
      .input('messageId', sql.Int, messageId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT original.Content, original.MessageType
        FROM Messages original WITH (HOLDLOCK)
        INNER JOIN ConversationParticipants participant WITH (UPDLOCK, HOLDLOCK)
          ON participant.ConversationId = original.ConversationId
         AND participant.UserId = @userId
         AND participant.LeftAt IS NULL
        WHERE original.MessageId = @messageId AND original.IsDeleted = 0
      `);

    if (originalMsg.recordset.length === 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ message: 'Tin nhắn không tồn tại' });
    }

    const { Content, MessageType } = originalMsg.recordset[0];
    const originalMedia = await transaction.request()
      .input('messageId', sql.Int, messageId)
      .query(`
        SELECT MediaType, MediaUrl, ThumbnailUrl, FileName,
               FileSize, Width, Height, Duration
        FROM MessageMedia WITH (HOLDLOCK)
        WHERE MessageId = @messageId
        ORDER BY MediaId
      `);

    const targetIds = [...new Set((Array.isArray(conversationIds) ? conversationIds : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0))];
    if (targetIds.length === 0 || targetIds.length > 20) {
      await transaction.rollback();
      transaction = null;
      return res.status(400).json({ message: 'Danh sách cuộc trò chuyện không hợp lệ' });
    }

    const allowedTargets = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT cp.ConversationId
        FROM ConversationParticipants cp
        INNER JOIN Conversations c ON c.ConversationId = cp.ConversationId
        WHERE cp.UserId = @userId
          AND cp.LeftAt IS NULL
          AND (
            c.ConversationType <> 'private'
            OR (
              NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants other
                INNER JOIN BlockedUsers blocked
                  ON (
                    (blocked.UserId = @userId AND blocked.BlockedUserId = other.UserId)
                    OR
                    (blocked.UserId = other.UserId AND blocked.BlockedUserId = @userId)
                  )
                WHERE other.ConversationId = cp.ConversationId
                  AND other.UserId <> @userId
                  AND other.LeftAt IS NULL
              )
              AND NOT EXISTS (
                SELECT 1
                FROM ConversationParticipants recipient
                LEFT JOIN UserSettings settings ON settings.UserId = recipient.UserId
                WHERE recipient.ConversationId = cp.ConversationId
                  AND recipient.UserId <> @userId
                  AND recipient.LeftAt IS NULL
                  AND (
                    ISNULL(settings.AllowMessagesFrom, 'everyone') = 'none'
                    OR (
                      settings.AllowMessagesFrom = 'friends'
                      AND NOT EXISTS (
                        SELECT 1 FROM Friendships friendship
                        WHERE friendship.Status = 'accepted'
                          AND (
                            (friendship.RequesterId = @userId
                              AND friendship.AddresseeId = recipient.UserId)
                            OR
                            (friendship.RequesterId = recipient.UserId
                              AND friendship.AddresseeId = @userId)
                          )
                      )
                    )
                  )
              )
            )
          )
      `);
    const allowedIds = new Set(allowedTargets.recordset.map((row) => row.ConversationId));
    if (targetIds.some((id) => !allowedIds.has(id))) {
      await transaction.rollback();
      transaction = null;
      return res.status(403).json({ message: 'Bạn không có quyền gửi đến một trong các cuộc trò chuyện' });
    }

    const forwardedMessages = [];
    for (const convId of targetIds) {
      const inserted = await transaction.request()
        .input('conversationId', sql.Int, convId)
        .input('senderId', sql.Int, req.user.userId)
        .input('content', sql.NVarChar(sql.MAX), Content)
        .input('messageType', sql.NVarChar, MessageType)
        .input('forwardedFromMessageId', sql.Int, messageId)
        .query(`
          INSERT INTO Messages (ConversationId, SenderId, Content, MessageType, ForwardedFromMessageId)
          VALUES (@conversationId, @senderId, @content, @messageType, @forwardedFromMessageId);

          SELECT MessageId, ConversationId, SenderId, Content, MessageType,
                 CreatedAt, ForwardedFromMessageId
          FROM Messages
          WHERE MessageId = SCOPE_IDENTITY();
        `);
      const forwarded = inserted.recordset[0];
      const copiedMedia = await transaction.request()
        .input('forwardedMessageId', sql.Int, forwarded.MessageId)
        .input('originalMessageId', sql.Int, messageId)
        .query(`
          INSERT INTO MessageMedia (
            MessageId, MediaType, MediaUrl, ThumbnailUrl, FileName,
            FileSize, Width, Height, Duration
          )
          OUTPUT INSERTED.MediaId, INSERTED.MessageId, INSERTED.MediaType,
                 INSERTED.MediaUrl, INSERTED.ThumbnailUrl, INSERTED.FileName,
                 INSERTED.FileSize, INSERTED.Width, INSERTED.Height, INSERTED.Duration
          SELECT @forwardedMessageId, MediaType, MediaUrl, ThumbnailUrl, FileName,
                 FileSize, Width, Height, Duration
          FROM MessageMedia
          WHERE MessageId = @originalMessageId
        `);
      forwarded.Media = copiedMedia.recordset.length > 0
        ? copiedMedia.recordset
        : originalMedia.recordset.map((media) => ({ ...media }));
      forwardedMessages.push(forwarded);
      await transaction.request()
        .input('conversationId', sql.Int, convId)
        .input('messageId', sql.Int, forwarded.MessageId)
        .query(`
          UPDATE Conversations
          SET LastMessageId = @messageId, LastMessageAt = GETDATE()
          WHERE ConversationId = @conversationId
        `);
    }

    await transaction.commit();
    transaction = null;
    for (const forwarded of forwardedMessages) {
      emitToConversationSafely(
        req,
        pool,
        forwarded.ConversationId,
        'new_message',
        { conversationId: forwarded.ConversationId, message: forwarded },
        req.user.userId
      );
    }
    res.json({ message: `Đã chuyển tiếp đến ${targetIds.length} cuộc trò chuyện` });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi forward tin nhắn:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

module.exports = router;
