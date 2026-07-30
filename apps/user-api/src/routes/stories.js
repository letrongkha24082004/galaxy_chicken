const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validate, validatePagination, validateId } = require('../middleware/validate');
const { asyncHandler, NotFoundError, AuthorizationError } = require('../middleware/errorHandler');
const {
  getAccessibleStory,
  storyAccessPredicate
} = require('../services/contentAccess');
const { containsBannedWord } = require('../services/systemSettings');
const {
  createUpload,
  safeUnlink,
  validateUploadedFile
} = require('../services/uploadSecurity');

const upload = createUpload({
  fixedDirectory: 'stories',
  allowedTypes: ['image', 'video']
});

const validateStoryUpload = async (req, res, next) => {
  if (!req.file) return next();
  res.once('finish', () => {
    if (res.statusCode >= 400) void safeUnlink(req.file.path);
  });
  try {
    await validateUploadedFile(req.file, req.systemSettings);
    next();
  } catch (error) {
    await safeUnlink(req.file.path);
    res.status(error.statusCode || 400).json({ success: false, message: error.message });
  }
};

// Tạo story mới
router.post('/', 
  authMiddleware, 
  createRateLimiter('createStory'),
  upload.single('media'),
  validateStoryUpload,
  validate('createStory'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Vui lòng chọn ảnh hoặc video' });
    }

    const { caption, privacy = 'friends', backgroundColor, captionX, captionY, captionRotation } = req.body;
    const mediaUrl = `/uploads/stories/${req.file.filename}`;
    const mediaType = req.file.mimetype.startsWith('video') ? 'video' : 'image';
    
    // Story hết hạn sau 24h
    const durationHours = req.systemSettings?.storyDurationHours || 24;
    const expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000);

    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    let result;
    try {
      await transaction.begin();
      result = await transaction.request()
        .input('userId', req.user.userId)
        .input('mediaUrl', mediaUrl)
        .input('mediaType', mediaType)
        .input('caption', caption || null)
        .input('backgroundColor', backgroundColor || null)
        .input('privacy', privacy)
        .input('expiresAt', expiresAt)
        .input('captionX', captionX ? parseFloat(captionX) : 50)
        .input('captionY', captionY ? parseFloat(captionY) : 80)
        .input('captionRotation', captionRotation ? parseFloat(captionRotation) : 0)
        .query(`
          INSERT INTO Stories (UserId, MediaUrl, MediaType, Caption, BackgroundColor, Privacy, ExpiresAt, CaptionX, CaptionY, CaptionRotation, CreatedAt)
          OUTPUT INSERTED.*
          VALUES (@userId, @mediaUrl, @mediaType, @caption, @backgroundColor, @privacy, @expiresAt, @captionX, @captionY, @captionRotation, GETDATE())
        `);
      await transaction.request()
        .input('userId', sql.Int, req.user.userId)
        .input('fileName', sql.NVarChar(255), req.file.filename)
        .input('originalName', sql.NVarChar(255), String(req.file.originalname || '').slice(0, 255))
        .input('fileType', sql.NVarChar(50), mediaType)
        .input('mimeType', sql.NVarChar(100), req.file.mimetype)
        .input('fileSize', sql.BigInt, req.file.size)
        .input('fileUrl', sql.NVarChar(500), mediaUrl)
        .query(`
          INSERT INTO MediaFiles
            (UserId, FileName, OriginalName, FileType, MimeType, FileSize, FileUrl, IsPublic)
          VALUES
            (@userId, @fileName, @originalName, @fileType, @mimeType, @fileSize, @fileUrl, 0)
        `);
      await transaction.commit();
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }

    res.status(201).json({
      success: true,
      message: 'Đã tạo story',
      story: result.recordset[0]
    });
  })
);

// Lấy stories của bạn bè (feed) - chỉ lấy 1 story mới nhất của mỗi người
router.get('/', 
  authMiddleware, 
  validatePagination,
  asyncHandler(async (req, res) => {
    const pool = await getConnection();
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = (page - 1) * limit;
    
    // Lấy story mới nhất của mỗi user (không giới hạn thời gian)
    const result = await pool.request()
      .input('userId', req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        WITH LatestStories AS (
          SELECT 
            s.StoryId, s.UserId, s.MediaUrl, s.MediaType, s.Caption, 
            s.CaptionX, s.CaptionY, s.CaptionRotation,
            s.Privacy, s.CreatedAt, s.ExpiresAt,
            u.FullName, u.Username, u.Avatar,
            (SELECT COUNT(*) FROM StoryViews sv WHERE sv.StoryId = s.StoryId) as ViewCount,
            CASE WHEN EXISTS(SELECT 1 FROM StoryViews sv2 WHERE sv2.StoryId = s.StoryId AND sv2.UserId = @userId) 
                 THEN 1 ELSE 0 END as HasViewed,
            ROW_NUMBER() OVER (PARTITION BY s.UserId ORDER BY s.CreatedAt DESC) as rn
          FROM Stories s
          INNER JOIN Users u ON s.UserId = u.UserId
          WHERE ${storyAccessPredicate('s', 'userId')}
        )
        SELECT * FROM LatestStories WHERE rn = 1
        ORDER BY 
          CASE WHEN UserId = @userId THEN 0 ELSE 1 END,
          CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    // Mỗi user chỉ có 1 story (mới nhất)
    const storyGroups = result.recordset.map(story => ({
      user: {
        userId: story.UserId,
        fullName: story.FullName,
        username: story.Username,
        avatar: story.Avatar
      },
      stories: [story],
      hasUnviewed: !story.HasViewed
    }));

    res.json({
      success: true,
      storyGroups
    });
  })
);

// Lấy stories của một user (tất cả, không giới hạn thời gian - cho archive)
router.get('/user/:userId', 
  authMiddleware, 
  validateId('userId'),
  asyncHandler(async (req, res) => {
    const { userId } = req.params;
    const pool = await getConnection();
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 50, 1), 100);
    const offset = (page - 1) * limit;
    
    const result = await pool.request()
      .input('userId', userId)
      .input('viewerId', req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT 
          s.*,
          u.FullName, u.Username, u.Avatar,
          (SELECT COUNT(*) FROM StoryViews WHERE StoryId = s.StoryId) as ViewCount,
          CASE WHEN EXISTS(SELECT 1 FROM StoryViews WHERE StoryId = s.StoryId AND UserId = @viewerId) 
               THEN 1 ELSE 0 END as HasViewed
        FROM Stories s
        INNER JOIN Users u ON s.UserId = u.UserId
        WHERE s.UserId = @userId
          AND ${storyAccessPredicate('s', 'viewerId')}
        ORDER BY s.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json({
      success: true,
      stories: result.recordset
    });
  })
);

// Xem story (ghi nhận lượt xem)
router.post('/:id/view', 
  authMiddleware, 
  validateId('id'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const pool = await getConnection();
    
    // Kiểm tra story tồn tại
    const story = await getAccessibleStory(pool, id, req.user.userId);
    
    if (!story) {
      throw new NotFoundError('Story');
    }

    // Ghi nhận lượt xem (nếu chưa xem)
    await pool.request()
      .input('storyId', id)
      .input('userId', req.user.userId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF NOT EXISTS (
          SELECT 1 FROM StoryViews WITH (UPDLOCK, HOLDLOCK)
          WHERE StoryId = @storyId AND UserId = @userId
        )
        BEGIN
          INSERT INTO StoryViews (StoryId, UserId, ViewedAt) VALUES (@storyId, @userId, GETDATE());
          UPDATE Stories SET ViewCount = ViewCount + 1 WHERE StoryId = @storyId;
        END
        COMMIT TRANSACTION;
      `);

    res.json({ success: true });
  })
);

// Lấy danh sách người đã xem story
router.get('/:id/viewers', 
  authMiddleware, 
  validateId('id'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const pool = await getConnection();
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
    const offset = (page - 1) * limit;
    
    // Kiểm tra quyền (chỉ chủ story mới xem được)
    const story = await pool.request()
      .input('storyId', id)
      .input('userId', req.user.userId)
      .query('SELECT * FROM Stories WHERE StoryId = @storyId AND UserId = @userId');
    
    if (!story.recordset[0]) {
      throw new AuthorizationError('Bạn không có quyền xem danh sách này');
    }

    const result = await pool.request()
      .input('storyId', id)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT u.UserId, u.FullName, u.Username, u.Avatar, sv.ViewedAt
        FROM StoryViews sv
        INNER JOIN Users u ON sv.UserId = u.UserId
        WHERE sv.StoryId = @storyId
        ORDER BY sv.ViewedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json({
      success: true,
      viewers: result.recordset
    });
  })
);

// React story (yêu thích)
router.post('/:id/react', 
  authMiddleware, 
  validateId('id'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { reactionType } = req.body;
    
    if (!['like', 'love', 'haha', 'wow', 'sad', 'angry'].includes(reactionType)) {
      return res.status(400).json({ success: false, message: 'Loại reaction không hợp lệ' });
    }

    const pool = await getConnection();
    
    // Lấy thông tin story và chủ story
    const storyInfo = await getAccessibleStory(pool, id, req.user.userId);
    
    if (!storyInfo) {
      return res.status(404).json({ success: false, message: 'Story không tồn tại' });
    }
    
    const storyOwnerId = storyInfo.UserId;
    
    const reactionEmoji = {
      like: '👍',
      love: '❤️',
      haha: '😂',
      wow: '😮',
      sad: '😢',
      angry: '😡'
    };
    const toggled = await pool.request()
      .input('storyId', id)
      .input('userId', req.user.userId)
      .input('storyOwnerId', sql.Int, storyOwnerId)
      .input('reactionType', sql.NVarChar(20), reactionType)
      .input('content', sql.NVarChar(500), `đã ${reactionEmoji[reactionType]} story của bạn`)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        DECLARE @liked BIT;
        IF EXISTS (
          SELECT 1 FROM StoryReactions WITH (UPDLOCK, HOLDLOCK)
          WHERE StoryId = @storyId AND UserId = @userId
        )
        BEGIN
          DELETE FROM StoryReactions
          WHERE StoryId = @storyId AND UserId = @userId;
          SET @liked = 0;
        END
        ELSE
        BEGIN
          INSERT INTO StoryReactions (StoryId, UserId, ReactionType, CreatedAt)
          VALUES (@storyId, @userId, @reactionType, GETDATE());
          SET @liked = 1;

          INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content, IsRead, CreatedAt)
          SELECT @storyOwnerId, @userId, N'story_reaction', N'story',
                 @storyId, @content, 0, GETDATE()
          WHERE @storyOwnerId <> @userId
            AND ISNULL((
              SELECT NotifyLikes FROM UserSettings WHERE UserId = @storyOwnerId
            ), 1) = 1;
        END;
        SELECT @liked AS Liked;
        COMMIT TRANSACTION;
      `);

    const liked = Boolean(toggled.recordset[0].Liked);
    res.json({
      success: true,
      liked,
      message: liked ? 'Đã thích story' : 'Đã bỏ thích'
    });
  })
);

// Kiểm tra đã like story chưa
router.get('/:id/liked', 
  authMiddleware, 
  validateId('id'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const pool = await getConnection();
    if (!await getAccessibleStory(pool, id, req.user.userId)) {
      throw new NotFoundError('Story');
    }
    
    const result = await pool.request()
      .input('storyId', id)
      .input('userId', req.user.userId)
      .query('SELECT * FROM StoryReactions WHERE StoryId = @storyId AND UserId = @userId');

    res.json({ 
      success: true, 
      liked: result.recordset.length > 0,
      reactionType: result.recordset[0]?.ReactionType || null
    });
  })
);

// Reply story (comment) - tự động gửi tin nhắn kèm ảnh story
router.post('/:id/reply', 
  authMiddleware, 
  validateId('id'),
  createRateLimiter('sendMessage'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const message = String(req.body.message || '').trim();
    
    if (!message || message.length > 5000) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập tin nhắn' });
    }
    if (containsBannedWord(message, req.systemSettings?.bannedWords || [])) {
      return res.status(422).json({
        success: false,
        message: 'Nội dung chứa từ khóa không được phép'
      });
    }

    const pool = await getConnection();
    const transaction = new sql.Transaction(pool);
    try {
      await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

      // Lấy thông tin story và chủ story
      const story = await transaction.request()
      .input('storyId', id)
      .input('viewerId', req.user.userId)
      .query(`
        SELECT s.*, u.UserId as OwnerId, u.FullName as OwnerName
        FROM Stories s
        INNER JOIN Users u ON s.UserId = u.UserId
        WHERE s.StoryId = @storyId
          AND u.IsActive = 1
          AND ${storyAccessPredicate('s', 'viewerId')}
      `);
    
      if (!story.recordset[0]) {
        await transaction.rollback();
        return res.status(404).json({ success: false, message: 'Story không tồn tại' });
      }

      const storyData = story.recordset[0];
      const storyOwnerId = storyData.OwnerId;

      // Không cho reply story của chính mình
      if (storyOwnerId === req.user.userId) {
        await transaction.rollback();
        return res.status(400).json({ success: false, message: 'Không thể reply story của chính mình' });
      }

      // Tìm hoặc tạo conversation giữa 2 người
      let conversationId;
      const existingConv = await transaction.request()
      .input('userId1', req.user.userId)
      .input('userId2', storyOwnerId)
      .query(`
        SELECT c.ConversationId FROM Conversations c
        INNER JOIN ConversationParticipants cp1 ON c.ConversationId = cp1.ConversationId AND cp1.UserId = @userId1
        INNER JOIN ConversationParticipants cp2 ON c.ConversationId = cp2.ConversationId AND cp2.UserId = @userId2
        WHERE ISNULL(c.ConversationType, 'private') = 'private'
          AND (
            SELECT COUNT(*)
            FROM ConversationParticipants participant
            WHERE participant.ConversationId = c.ConversationId
          ) = 2
      `);

      if (existingConv.recordset.length > 0) {
        conversationId = existingConv.recordset[0].ConversationId;
        await transaction.request()
          .input('conversationId', sql.Int, conversationId)
          .input('userId1', sql.Int, req.user.userId)
          .input('userId2', sql.Int, storyOwnerId)
          .query(`
            UPDATE ConversationParticipants
            SET LeftAt = NULL
            WHERE ConversationId = @conversationId
              AND UserId IN (@userId1, @userId2)
          `);
      } else {
        // Tạo conversation mới
        const newConv = await transaction.request()
        .query(`
          INSERT INTO Conversations (ConversationType) VALUES ('private');
          SELECT SCOPE_IDENTITY() as ConversationId
        `);
        conversationId = newConv.recordset[0].ConversationId;

        // Thêm participants
        await transaction.request()
        .input('conversationId', conversationId)
        .input('userId1', req.user.userId)
        .input('userId2', storyOwnerId)
        .query(`
          INSERT INTO ConversationParticipants (ConversationId, UserId) VALUES (@conversationId, @userId1);
          INSERT INTO ConversationParticipants (ConversationId, UserId) VALUES (@conversationId, @userId2);
        `);
      }

      // Gửi tin nhắn với nội dung là reply + link ảnh story
      const storyReplyContent = `[Đã trả lời story của bạn]\n${message}`;
    
      // Gửi tin nhắn text
      const msgResult = await transaction.request()
      .input('conversationId', conversationId)
      .input('senderId', req.user.userId)
      .input('content', storyReplyContent)
      .query(`
        INSERT INTO Messages (ConversationId, SenderId, Content, MessageType)
        VALUES (@conversationId, @senderId, @content, 'story_reply');

        SELECT m.MessageId, m.Content, m.MessageType, m.CreatedAt,
               u.UserId, u.FullName, u.Avatar
        FROM Messages m
        INNER JOIN Users u ON u.UserId = m.SenderId
        WHERE m.MessageId = SCOPE_IDENTITY()
      `);

      const createdMessage = msgResult.recordset[0];
      const messageId = createdMessage.MessageId;

      // Thêm media (ảnh story) vào tin nhắn
      await transaction.request()
      .input('messageId', messageId)
      .input('mediaUrl', storyData.MediaUrl)
      .input('mediaType', storyData.MediaType)
      .query(`
        INSERT INTO MessageMedia (MessageId, MediaType, MediaUrl)
        VALUES (@messageId, @mediaType, @mediaUrl)
      `);

      // Cập nhật conversation
      await transaction.request()
      .input('conversationId', conversationId)
      .input('messageId', messageId)
      .query(`
        UPDATE Conversations 
        SET LastMessageId = @messageId, LastMessageAt = GETDATE(), UpdatedAt = GETDATE() 
        WHERE ConversationId = @conversationId
      `);

      // Tạo thông báo cho chủ story
      await transaction.request()
      .input('userId', storyOwnerId)
      .input('actorId', req.user.userId)
      .input('type', sql.NVarChar, 'story_reply')
      .input('entityType', sql.NVarChar, 'story')
      .input('entityId', sql.Int, id)
      .input('content', sql.NVarChar, `đã trả lời story của bạn: "${message.substring(0, 50)}${message.length > 50 ? '...' : ''}"`)
      .query(`
        INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content, IsRead, CreatedAt)
        SELECT @userId, @actorId, @type, @entityType, @entityId, @content, 0, GETDATE()
        WHERE ISNULL((
          SELECT NotifyComments FROM UserSettings WHERE UserId = @userId
        ), 1) = 1
      `);

      await transaction.commit();

      const io = req.app.get('io');
      if (io) {
        try {
          io.to(`user:${storyOwnerId}`).emit('new_message', {
            conversationId,
            message: createdMessage
          });
        } catch (emitError) {
          console.error('Unable to emit story reply:', emitError);
        }
      }

      res.json({ 
        success: true, 
        message: 'Đã gửi reply',
        conversationId 
      });
    } catch (error) {
      try { await transaction.rollback(); } catch {}
      throw error;
    }
  })
);

// Xóa story
router.delete('/:id', 
  authMiddleware, 
  validateId('id'),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const pool = await getConnection();
    
    const result = await pool.request()
      .input('storyId', id)
      .input('userId', req.user.userId)
      .query(`
        UPDATE Stories SET IsDeleted = 1 
        WHERE StoryId = @storyId AND UserId = @userId
      `);

    if (result.rowsAffected[0] === 0) {
      throw new AuthorizationError('Không thể xóa story này');
    }

    res.json({ success: true, message: 'Đã xóa story' });
  })
);

module.exports = router;
