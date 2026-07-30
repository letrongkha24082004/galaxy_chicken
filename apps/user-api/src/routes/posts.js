const express = require('express');
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');
const {
  blockPredicate,
  getAccessiblePost,
  postAccessPredicate
} = require('../services/contentAccess');
const { containsBannedWord } = require('../services/systemSettings');

const router = express.Router();
const POST_REACTION_TYPES = new Set(['like', 'love', 'haha', 'wow', 'sad', 'angry']);
const pageParams = (query, defaultLimit = 10) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || defaultLimit, 1), 50);
  return { page, limit, offset: (page - 1) * limit };
};

const loadMediaForPosts = async (pool, postIds) => {
  const ids = [...new Set(postIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  const mediaMap = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return mediaMap;
  const request = pool.request();
  const placeholders = ids.map((id, index) => {
    request.input(`postId${index}`, sql.Int, id);
    return `@postId${index}`;
  });
  const result = await request.query(`
    SELECT PostId, MediaId, MediaType, MediaUrl, FileName
    FROM PostMedia
    WHERE PostId IN (${placeholders.join(', ')})
    ORDER BY PostId, SortOrder
  `);
  for (const item of result.recordset) {
    mediaMap.get(item.PostId)?.push(item);
  }
  return mediaMap;
};

const loadAccessibleOriginalPosts = async (pool, postIds, viewerId) => {
  const ids = [...new Set(postIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  if (!ids.length) return new Map();
  const request = pool.request().input('viewerId', sql.Int, viewerId);
  const placeholders = ids.map((id, index) => {
    request.input(`originalId${index}`, sql.Int, id);
    return `@originalId${index}`;
  });
  const result = await request.query(`
    SELECT p.PostId, p.Content, p.Privacy, p.CreatedAt,
           u.UserId, u.FullName, u.Avatar
    FROM Posts p
    INNER JOIN Users u ON u.UserId = p.UserId
    WHERE p.PostId IN (${placeholders.join(', ')})
      AND ${postAccessPredicate('p', 'viewerId')}
  `);
  return new Map(result.recordset.map((post) => [post.PostId, post]));
};

const emitPostCreated = async (req, pool, post) => {
  const io = req.app.get('io');
  if (!io) return;
  const audience = await pool.request()
    .input('postId', sql.Int, post.PostId)
    .query(`
      SELECT viewer.UserId
      FROM Users viewer
      INNER JOIN Posts p ON p.PostId = @postId
      WHERE viewer.IsActive = 1
        AND NOT EXISTS (
          SELECT 1 FROM BlockedUsers blocked
          WHERE
            (blocked.UserId = viewer.UserId AND blocked.BlockedUserId = p.UserId)
            OR
            (blocked.UserId = p.UserId AND blocked.BlockedUserId = viewer.UserId)
        )
        AND (
          viewer.UserId = p.UserId
          OR p.Privacy = 'public'
          OR (
            p.Privacy = 'friends'
            AND EXISTS (
              SELECT 1 FROM Friendships friendship
              WHERE friendship.Status = 'accepted'
                AND (
                  (friendship.RequesterId = viewer.UserId AND friendship.AddresseeId = p.UserId)
                  OR
                  (friendship.RequesterId = p.UserId AND friendship.AddresseeId = viewer.UserId)
                )
            )
          )
        )
    `);
  for (const viewer of audience.recordset) {
    io.to(`user:${viewer.UserId}`).emit('post_created', { post });
  }
};

for (const parameter of ['postId', 'userId']) {
  router.param(parameter, (req, res, next, rawValue) => {
    const value = Number(rawValue);
    if (!Number.isInteger(value) || value <= 0) {
      return res.status(400).json({ message: `${parameter} không hợp lệ` });
    }
    req.params[parameter] = value;
    next();
  });
}

// Lấy danh sách bài viết (News Feed)
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { limit, offset } = pageParams(req.query);

    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('limit', sql.Int, limit)
      .input('offset', sql.Int, offset)
      .query(`
        SELECT p.PostId, p.Content, p.Privacy, p.CreatedAt, p.UpdatedAt,
               p.OriginalPostId, p.ShareCount,
               u.UserId, u.FullName, u.Username, u.Avatar,
               CASE WHEN boost.BoostId IS NULL THEN 0 ELSE 1 END AS IsBoosted,
               (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
               (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount,
               (SELECT TOP 1 ReactionType FROM Reactions WHERE PostId = p.PostId AND UserId = @userId) as UserReaction
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        OUTER APPLY (
          SELECT TOP 1 b.BoostId
          FROM BoostedPosts b
          WHERE b.PostId = p.PostId
            AND b.Status = 'active'
            AND b.EndTime > GETDATE()
          ORDER BY b.CreatedAt DESC
        ) boost
        WHERE p.IsDeleted = 0
          AND (
            p.UserId = @userId
            OR p.Privacy = 'public'
            OR (p.Privacy = 'friends' AND EXISTS(
              SELECT 1 FROM Friendships 
              WHERE Status = 'accepted' 
              AND ((RequesterId = @userId AND AddresseeId = p.UserId)
                  OR (RequesterId = p.UserId AND AddresseeId = @userId))
            ))
          )
          AND ${blockPredicate('p.UserId', 'userId')}
        ORDER BY CASE WHEN boost.BoostId IS NULL THEN 1 ELSE 0 END, p.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    const mediaByPost = await loadMediaForPosts(
      pool,
      result.recordset.map((post) => post.PostId)
    );
    const originalById = await loadAccessibleOriginalPosts(
      pool,
      result.recordset.map((post) => post.OriginalPostId),
      req.user.userId
    );
    const originalMediaByPost = await loadMediaForPosts(pool, [...originalById.keys()]);

    for (const post of result.recordset) {
      post.Media = mediaByPost.get(post.PostId) || [];
      post.IsLiked = post.UserReaction ? 1 : 0;

      const originalPost = originalById.get(post.OriginalPostId);
      if (originalPost) {
        post.OriginalPost = {
          ...originalPost,
          Media: originalMediaByPost.get(originalPost.PostId) || []
        };
      }
    }

    // Kiểm tra còn bài viết không
    const countResult = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT COUNT(*) as Total FROM Posts p
        WHERE p.IsDeleted = 0
          AND (p.UserId = @userId OR p.Privacy = 'public'
            OR (p.Privacy = 'friends' AND EXISTS(
              SELECT 1 FROM Friendships 
              WHERE Status = 'accepted' 
              AND ((RequesterId = @userId AND AddresseeId = p.UserId)
                  OR (RequesterId = p.UserId AND AddresseeId = @userId))
            )))
          AND ${blockPredicate('p.UserId', 'userId')}
      `);

    res.json({
      posts: result.recordset,
      hasMore: offset + limit < countResult.recordset[0].Total,
      total: countResult.recordset[0].Total
    });
  } catch (error) {
    console.error('Lỗi lấy bài viết:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Tạo bài viết mới
router.post('/', authMiddleware, createRateLimiter('createPost'), validate('createPost'), async (req, res) => {
  let transaction;
  try {
    const { content, media, privacy } = req.body;
    const normalizedPrivacy = privacy === 'only_me' ? 'private' : privacy;
    const normalizedMedia = Array.isArray(media) ? media : [];
    
    if (!content && (!media || media.length === 0)) {
      return res.status(400).json({ message: 'Nội dung bài viết không được trống' });
    }

    // Validate content length
    const maxPostLength = req.systemSettings?.maxPostLength || 5000;
    if (content && content.length > maxPostLength) {
      return res.status(400).json({
        message: `Nội dung bài viết quá dài (tối đa ${maxPostLength} ký tự)`
      });
    }

    if (normalizedMedia.length > 10) {
      return res.status(400).json({ message: 'Một bài viết chỉ được đính kèm tối đa 10 file' });
    }

    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    for (const item of normalizedMedia) {
      const owned = await transaction.request()
        .input('userId', sql.Int, req.user.userId)
        .input('fileUrl', sql.NVarChar(500), String(item?.url || '').slice(0, 500))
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

    const result = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(sql.MAX), content || '')
      .input('privacy', sql.NVarChar, normalizedPrivacy || 'public')
      .query(`
        INSERT INTO Posts (UserId, Content, Privacy)
        OUTPUT INSERTED.PostId, INSERTED.Content, INSERTED.Privacy, INSERTED.CreatedAt
        VALUES (@userId, @content, @privacy)
      `);

    const post = result.recordset[0];

    // Thêm media nếu có
    if (normalizedMedia.length > 0) {
      for (let i = 0; i < normalizedMedia.length; i++) {
        const item = normalizedMedia[i];
        await transaction.request()
          .input('postId', sql.Int, post.PostId)
          .input('mediaType', sql.NVarChar, item.type || 'image')
          .input('mediaUrl', sql.NVarChar, item.url)
          .input('fileName', sql.NVarChar, item.fileName || '')
          .input('sortOrder', sql.Int, i)
          .query(`
            INSERT INTO PostMedia (PostId, MediaType, MediaUrl, FileName, SortOrder)
            VALUES (@postId, @mediaType, @mediaUrl, @fileName, @sortOrder)
          `);
      }
    }

    // Lấy thông tin user để trả về
    const userResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT UserId, FullName, Username, Avatar FROM Users WHERE UserId = @userId');

    const newPost = {
      ...post,
      UserId: req.user.userId,
      FullName: userResult.recordset[0].FullName,
      Username: userResult.recordset[0].Username,
      Avatar: userResult.recordset[0].Avatar,
      Media: normalizedMedia,
      ReactionCount: 0,
      CommentCount: 0,
      IsLiked: 0
    };

    // Emit socket event for real-time update
    await transaction.commit();
    transaction = null;
    void emitPostCreated(req, pool, newPost).catch((error) => {
      console.error('Unable to emit post_created:', error.message);
    });

    res.status(201).json({ 
      success: true, 
      post: newPost
    });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi tạo bài viết:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy bài viết của user
router.get('/user/:userId', authMiddleware, async (req, res) => {
  try {
    const targetUserId = req.params.userId;
    const { limit, offset } = pageParams(req.query);

    const pool = await getConnection();

    const result = await pool.request()
      .input('targetUserId', sql.Int, targetUserId)
      .input('userId', sql.Int, req.user.userId)
      .input('limit', sql.Int, limit)
      .input('offset', sql.Int, offset)
      .query(`
        SELECT p.PostId, p.Content, p.Privacy, p.CreatedAt, p.UpdatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
               (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount,
               (SELECT TOP 1 ReactionType FROM Reactions WHERE PostId = p.PostId AND UserId = @userId) as UserReaction
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        WHERE p.UserId = @targetUserId
          AND ${postAccessPredicate('p', 'userId')}
        ORDER BY p.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    const mediaByPost = await loadMediaForPosts(
      pool,
      result.recordset.map((post) => post.PostId)
    );
    for (const post of result.recordset) {
      post.Media = mediaByPost.get(post.PostId) || [];
      post.IsLiked = post.UserReaction ? 1 : 0;
    }

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy bài viết user:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy chi tiết bài viết
router.get('/:postId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('postId', sql.Int, parseInt(req.params.postId))
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT p.PostId, p.Content, p.Privacy, p.CreatedAt, p.UpdatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
               (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount,
               (SELECT TOP 1 ReactionType FROM Reactions WHERE PostId = p.PostId AND UserId = @userId) as UserReaction
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        WHERE p.PostId = @postId
          AND ${postAccessPredicate('p', 'userId')}
      `);

    if (result.recordset.length === 0) {
      return res.status(404).json({ message: 'Bài viết không tồn tại' });
    }

    const post = result.recordset[0];
    
    // Lấy media
    const media = await pool.request()
      .input('postId', sql.Int, post.PostId)
      .query('SELECT MediaId, MediaType, MediaUrl, FileName FROM PostMedia WHERE PostId = @postId ORDER BY SortOrder');
    post.Media = media.recordset;
    post.IsLiked = post.UserReaction ? 1 : 0;

    res.json(post);
  } catch (error) {
    console.error('Lỗi lấy bài viết:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Like/Unlike bài viết
router.post('/:postId/like', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const pool = await getConnection();
    const postId = parseInt(req.params.postId);
    const reactionType = String(req.body.reactionType || 'like').trim().toLowerCase();
    if (!POST_REACTION_TYPES.has(reactionType)) {
      return res.status(400).json({ message: 'Loại cảm xúc không hợp lệ' });
    }

    // Kiểm tra bài viết tồn tại
    const accessiblePost = await getAccessiblePost(pool, postId, req.user.userId);
    
    if (!accessiblePost) {
      return res.status(404).json({ message: 'Bài viết không tồn tại' });
    }

    const toggle = await pool.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .input('reactionType', sql.NVarChar(20), reactionType)
      .input('postOwnerId', sql.Int, accessiblePost.UserId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;

        DECLARE @liked BIT;
        IF EXISTS (
          SELECT 1
          FROM Reactions WITH (UPDLOCK, HOLDLOCK)
          WHERE PostId = @postId AND UserId = @userId
        )
        BEGIN
          DELETE FROM Reactions WHERE PostId = @postId AND UserId = @userId;
          SET @liked = 0;
        END
        ELSE
        BEGIN
          INSERT INTO Reactions (PostId, UserId, ReactionType)
          VALUES (@postId, @userId, @reactionType);
          SET @liked = 1;

          IF @postOwnerId <> @userId
             AND ISNULL((
               SELECT NotifyLikes FROM UserSettings WHERE UserId = @postOwnerId
             ), 1) = 1
          BEGIN
            INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
            VALUES (
              @postOwnerId, @userId, N'like', N'post', @postId,
              N'đã thích bài viết của bạn'
            );
          END
        END

        SELECT @liked AS Liked,
               (SELECT COUNT(*) FROM Reactions WHERE PostId = @postId) AS ReactionCount;
        COMMIT TRANSACTION;
      `);
    const liked = Boolean(toggle.recordset[0].Liked);

    res.json({ 
      liked, 
      likesCount: toggle.recordset[0].ReactionCount,
      reactionType: liked ? reactionType : null
    });
  } catch (error) {
    console.error('Lỗi like:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Lấy comments của bài viết
router.get('/:postId/comments', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = pageParams(req.query, 50);
    if (!await getAccessiblePost(pool, req.params.postId, req.user.userId)) {
      return res.status(404).json({ message: 'Bài viết không tồn tại hoặc bạn không có quyền xem' });
    }
    const result = await pool.request()
      .input('postId', sql.Int, parseInt(req.params.postId))
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT c.CommentId, c.Content, c.CreatedAt, c.ParentCommentId,
               u.UserId, u.FullName, u.Avatar
        FROM Comments c
        INNER JOIN Users u ON c.UserId = u.UserId
        WHERE c.PostId = @postId AND c.IsDeleted = 0
        ORDER BY c.CreatedAt ASC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy comments:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Thêm comment
router.post('/:postId/comments', authMiddleware, createRateLimiter('createComment'), validate('createComment'), async (req, res) => {
  let transaction;
  let comment;
  try {
    const { content, parentCommentId } = req.body;
    const postId = parseInt(req.params.postId);
    const normalizedParentCommentId = parentCommentId == null
      ? null
      : Number(parentCommentId);
    
    if (!content || !content.trim()) {
      return res.status(400).json({ message: 'Nội dung comment không được trống' });
    }
    if (
      normalizedParentCommentId !== null &&
      (!Number.isInteger(normalizedParentCommentId) || normalizedParentCommentId <= 0)
    ) {
      return res.status(400).json({ message: 'Bình luận cha không hợp lệ' });
    }

    const maxCommentLength = req.systemSettings?.maxCommentLength || 2000;
    if (content.length > maxCommentLength) {
      return res.status(400).json({
        message: `Comment quá dài (tối đa ${maxCommentLength} ký tự)`
      });
    }

    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Re-check access while holding the post row until the comment is committed.
    const accessiblePostResult = await transaction.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT p.PostId, p.UserId
        FROM Posts p WITH (UPDLOCK, HOLDLOCK)
        WHERE p.PostId = @postId
          AND ${postAccessPredicate('p', 'userId')}
      `);
    const accessiblePost = accessiblePostResult.recordset[0];
    if (!accessiblePost) {
      const error = new Error('Bài viết không tồn tại hoặc bạn không có quyền bình luận');
      error.statusCode = 404;
      throw error;
    }

    if (normalizedParentCommentId !== null) {
      const parent = await transaction.request()
        .input('postId', sql.Int, postId)
        .input('parentCommentId', sql.Int, normalizedParentCommentId)
        .query(`
          SELECT CommentId
          FROM Comments WITH (UPDLOCK, HOLDLOCK)
          WHERE CommentId = @parentCommentId
            AND PostId = @postId
            AND IsDeleted = 0
        `);
      if (!parent.recordset[0]) {
        const error = new Error('Bình luận cha không thuộc bài viết này hoặc đã bị xóa');
        error.statusCode = 400;
        throw error;
      }
    }

    const result = await transaction.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(2000), content.trim())
      .input('parentCommentId', sql.Int, normalizedParentCommentId)
      .input('postOwnerId', sql.Int, accessiblePost.UserId)
      .query(`
        DECLARE @commentId INT;

        INSERT INTO Comments (PostId, UserId, Content, ParentCommentId)
        VALUES (@postId, @userId, @content, @parentCommentId);

        SET @commentId = CONVERT(INT, SCOPE_IDENTITY());

        IF @postOwnerId <> @userId
           AND ISNULL((
             SELECT NotifyComments
             FROM UserSettings WITH (HOLDLOCK)
             WHERE UserId = @postOwnerId
           ), 1) = 1
        BEGIN
          INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
          VALUES (
            @postOwnerId, @userId, N'comment', N'post', @postId,
            N'đã bình luận: ' + LEFT(@content, 100)
          );
        END;

        SELECT c.CommentId, c.Content, c.CreatedAt, c.ParentCommentId,
               u.UserId, u.FullName, u.Avatar
        FROM Comments c
        INNER JOIN Users u ON u.UserId = c.UserId
        WHERE c.CommentId = @commentId;
      `);

    comment = result.recordset[0];
    if (!comment) {
      throw new Error('Không thể đọc lại bình luận vừa tạo');
    }

    await transaction.commit();
    transaction = null;
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    if (error.statusCode) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error('Lỗi thêm comment:', error);
    return res.status(500).json({ message: 'Lỗi server' });
  }

  return res.status(201).json(comment);
});

// Xóa bài viết
router.delete('/:postId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('postId', sql.Int, parseInt(req.params.postId))
      .input('userId', sql.Int, req.user.userId)
      .query('UPDATE Posts SET IsDeleted = 1, UpdatedAt = GETDATE() WHERE PostId = @postId AND UserId = @userId');

    res.json({ success: true, message: 'Xóa bài viết thành công' });
  } catch (error) {
    console.error('Lỗi xóa bài viết:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Cập nhật bài viết
router.put('/:postId', authMiddleware, validate('createPost'), async (req, res) => {
  try {
    const { content, privacy } = req.body;
    const postId = parseInt(req.params.postId);
    const pool = await getConnection();

    // Kiểm tra bài viết thuộc về user
    const check = await pool.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT PostId FROM Posts WHERE PostId = @postId AND UserId = @userId AND IsDeleted = 0');

    if (check.recordset.length === 0) {
      return res.status(403).json({ message: 'Bạn không có quyền chỉnh sửa bài viết này' });
    }

    await pool.request()
      .input('postId', sql.Int, postId)
      .input('content', sql.NVarChar(sql.MAX), content)
      .input('privacy', sql.NVarChar, privacy || 'public')
      .query(`
        UPDATE Posts 
        SET Content = @content, Privacy = @privacy, UpdatedAt = GETDATE() 
        WHERE PostId = @postId
      `);

    res.json({ success: true, message: 'Cập nhật bài viết thành công' });
  } catch (error) {
    console.error('Lỗi cập nhật bài viết:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Share bài viết
router.post('/:postId/share', authMiddleware, async (req, res) => {
  let transaction;
  try {
    const { caption, privacy } = req.body;
    const normalizedCaption = String(caption || '').trim();
    const normalizedPrivacy = privacy === 'only_me' ? 'private' : String(privacy || 'public');
    const maxPostLength = req.systemSettings?.maxPostLength || 5000;
    if (normalizedCaption.length > maxPostLength) {
      return res.status(400).json({
        message: `Nội dung chia sẻ quá dài (tối đa ${maxPostLength} ký tự)`
      });
    }
    if (containsBannedWord(normalizedCaption, req.systemSettings?.bannedWords || [])) {
      return res.status(422).json({ message: 'Nội dung chia sẻ chứa từ khóa không được phép' });
    }
    if (!['public', 'friends', 'private'].includes(normalizedPrivacy)) {
      return res.status(400).json({ message: 'Quyền riêng tư không hợp lệ' });
    }
    const originalPostId = parseInt(req.params.postId);
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    // Kiểm tra bài viết gốc tồn tại và không phải private
    const originalPost = await transaction.request()
      .input('postId', sql.Int, originalPostId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT p.PostId, p.UserId, p.Content, p.Privacy, u.FullName
        FROM Posts p WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN Users u ON p.UserId = u.UserId
        WHERE p.PostId = @postId
          AND ${postAccessPredicate('p', 'userId')}
      `);

    if (originalPost.recordset.length === 0) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ message: 'Bài viết không tồn tại' });
    }

    const original = originalPost.recordset[0];

    // Không cho share bài private
    if (original.Privacy === 'private') {
      await transaction.rollback();
      transaction = null;
      return res.status(403).json({ message: 'Không thể chia sẻ bài viết riêng tư' });
    }

    // Tạo bài share mới
    const result = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(sql.MAX), normalizedCaption)
      .input('privacy', sql.NVarChar, normalizedPrivacy)
      .input('originalPostId', sql.Int, originalPostId)
      .query(`
        INSERT INTO Posts (UserId, Content, Privacy, OriginalPostId)
        VALUES (@userId, @content, @privacy, @originalPostId);
        
        SELECT PostId, Content, Privacy, CreatedAt FROM Posts WHERE PostId = SCOPE_IDENTITY()
      `);

    const sharedPost = result.recordset[0];

    // Tăng ShareCount của bài gốc
    await transaction.request()
      .input('postId', sql.Int, originalPostId)
      .query('UPDATE Posts SET ShareCount = ShareCount + 1 WHERE PostId = @postId');

    // Lấy thông tin user
    const userResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT UserId, FullName, Username, Avatar FROM Users WHERE UserId = @userId');

    // Tạo thông báo cho chủ bài gốc (nếu không phải mình)
    if (original.UserId !== req.user.userId) {
      await transaction.request()
        .input('userId', sql.Int, original.UserId)
        .input('actorId', sql.Int, req.user.userId)
        .input('type', sql.NVarChar, 'share')
        .input('entityType', sql.NVarChar, 'post')
        .input('entityId', sql.Int, originalPostId)
        .query(`
          INSERT INTO Notifications (UserId, ActorId, Type, EntityType, EntityId, Content)
          SELECT @userId, @actorId, @type, @entityType, @entityId, N'đã chia sẻ bài viết của bạn'
          WHERE ISNULL((
            SELECT NotifyMentions FROM UserSettings WHERE UserId = @userId
          ), 1) = 1
        `);
    }

    // Lấy media của bài gốc
    const mediaResult = await transaction.request()
      .input('postId', sql.Int, originalPostId)
      .query('SELECT MediaId, MediaType, MediaUrl, FileName FROM PostMedia WHERE PostId = @postId ORDER BY SortOrder');

    await transaction.commit();
    transaction = null;
    res.status(201).json({
      success: true,
      post: {
        ...sharedPost,
        UserId: req.user.userId,
        FullName: userResult.recordset[0].FullName,
        Username: userResult.recordset[0].Username,
        Avatar: userResult.recordset[0].Avatar,
        OriginalPostId: originalPostId,
        OriginalPost: {
          PostId: original.PostId,
          Content: original.Content,
          UserId: original.UserId,
          FullName: original.FullName,
          Media: mediaResult.recordset
        },
        Media: [],
        ReactionCount: 0,
        CommentCount: 0,
        ShareCount: 0,
        IsLiked: 0
      }
    });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    console.error('Lỗi share bài viết:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

module.exports = router;
