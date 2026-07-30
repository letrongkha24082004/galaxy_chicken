const express = require('express');
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validate } = require('../middleware/validate');
const { blockPredicate } = require('../services/contentAccess');

const router = express.Router();
const getPage = (query, defaultLimit = 20) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || defaultLimit, 1), 50);
  return { limit, offset: (page - 1) * limit };
};
const getVisibleVideo = async (pool, videoId, viewerId) => {
  const result = await pool.request()
    .input('videoId', sql.Int, videoId)
    .input('userId', sql.Int, viewerId)
    .query(`
      SELECT v.VideoId, v.UserId
      FROM Videos v
      WHERE v.VideoId = @videoId
        AND v.IsActive = 1
        AND ${blockPredicate('v.UserId', 'userId')}
    `);
  return result.recordset[0] || null;
};

router.param('videoId', (req, res, next, rawValue) => {
  const value = Number(rawValue);
  if (!Number.isInteger(value) || value <= 0) {
    return res.status(400).json({ message: 'videoId không hợp lệ' });
  }
  req.params.videoId = value;
  next();
});
router.param('userId', (req, res, next, rawValue) => {
  if (rawValue === 'me') return next();
  const value = Number(rawValue);
  if (!Number.isInteger(value) || value <= 0) {
    return res.status(400).json({ message: 'userId không hợp lệ' });
  }
  req.params.userId = value;
  next();
});

// Lấy danh sách video (feed) - For You hoặc Following
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { limit, offset } = getPage(req.query, 10);
    const type = req.query.type === 'following' ? 'following' : 'foryou';
    const pool = await getConnection();
    
    let query = '';
    
    if (type === 'following') {
      // Lấy video từ những người đang follow (dùng bảng Followers có sẵn)
      query = `
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               CASE WHEN EXISTS(SELECT 1 FROM VideoLikes WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsLiked,
               CASE WHEN EXISTS(SELECT 1 FROM VideoSaves WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsSaved,
               1 as IsFollowing
        FROM Videos v
        INNER JOIN Users u ON v.UserId = u.UserId
        INNER JOIN Followers f ON f.FollowingId = v.UserId AND f.FollowerId = @userId
        WHERE v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
        ORDER BY v.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `;
    } else {
      // For You - tất cả video
      query = `
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               CASE WHEN EXISTS(SELECT 1 FROM VideoLikes WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsLiked,
               CASE WHEN EXISTS(SELECT 1 FROM VideoSaves WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsSaved,
               CASE WHEN EXISTS(SELECT 1 FROM Followers WHERE FollowerId = @userId AND FollowingId = v.UserId) THEN 1 ELSE 0 END as IsFollowing
        FROM Videos v
        INNER JOIN Users u ON v.UserId = u.UserId
        WHERE v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
        ORDER BY v.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `;
    }
    
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, parseInt(limit))
      .query(query);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy videos:', error);
    res.status(500).json({ message: 'Lỗi server', error: error.message });
  }
});

// Lấy video của user
router.get('/user/:userId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query);
    const targetUserId = req.params.userId === 'me' ? req.user.userId : parseInt(req.params.userId);
    
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('targetUserId', sql.Int, targetUserId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               CASE WHEN EXISTS(SELECT 1 FROM VideoLikes WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsLiked,
               CASE WHEN EXISTS(SELECT 1 FROM VideoSaves WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsSaved
        FROM Videos v
        INNER JOIN Users u ON v.UserId = u.UserId
        WHERE v.UserId = @targetUserId
          AND v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
        ORDER BY v.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy videos user:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy video đã lưu
router.get('/saved', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query);
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.ShareCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               CASE WHEN EXISTS(SELECT 1 FROM VideoLikes WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsLiked,
               1 as IsSaved,
               CASE WHEN EXISTS(SELECT 1 FROM Followers WHERE FollowerId = @userId AND FollowingId = v.UserId) THEN 1 ELSE 0 END as IsFollowing
        FROM VideoSaves s
        INNER JOIN Videos v ON v.VideoId = s.VideoId
        INNER JOIN Users u ON u.UserId = v.UserId
        WHERE s.UserId = @userId
          AND v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
        ORDER BY s.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy saved videos:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy video đã thích
router.get('/liked', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query);
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               1 as IsLiked,
               CASE WHEN EXISTS(SELECT 1 FROM VideoSaves WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsSaved
        FROM Videos v
        INNER JOIN Users u ON v.UserId = u.UserId
        INNER JOIN VideoLikes l ON l.VideoId = v.VideoId AND l.UserId = @userId
        WHERE v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
        ORDER BY l.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy liked videos:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tìm kiếm video
router.get('/search', authMiddleware, createRateLimiter('search'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (!q) return res.json([]);
    const { limit, offset } = getPage(req.query);
    
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('query', sql.NVarChar, `%${q}%`)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) as LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) as CommentCount,
               CASE WHEN EXISTS(SELECT 1 FROM VideoLikes WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsLiked,
               CASE WHEN EXISTS(SELECT 1 FROM VideoSaves WHERE VideoId = v.VideoId AND UserId = @userId) THEN 1 ELSE 0 END as IsSaved
        FROM Videos v
        INNER JOIN Users u ON v.UserId = u.UserId
        WHERE v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
          AND (v.Caption LIKE @query OR u.FullName LIKE @query OR u.Username LIKE @query)
        ORDER BY v.ViewCount DESC, v.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi tìm kiếm videos:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Đăng video mới
router.post('/', authMiddleware, createRateLimiter('createVideo'), validate('createVideo'), async (req, res) => {
  try {
    const { videoUrl, caption, musicName } = req.body;
    const normalizedVideoUrl = String(videoUrl || '').trim().slice(0, 500);
    const normalizedCaption = String(caption || '').trim().slice(0, 500);
    const normalizedMusicName = String(musicName || 'Nhạc gốc').trim().slice(0, 200);
    if (!normalizedVideoUrl) {
      return res.status(400).json({ message: 'Thiếu video đã tải lên' });
    }
    const pool = await getConnection();
    const media = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('videoUrl', sql.NVarChar(500), normalizedVideoUrl)
      .query(`
        SELECT FileId
        FROM MediaFiles
        WHERE UserId = @userId
          AND FileUrl = @videoUrl
          AND MimeType LIKE 'video/%'
      `);
    if (!media.recordset[0]) {
      return res.status(403).json({ message: 'Video không thuộc sở hữu của bạn' });
    }

    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('videoUrl', sql.NVarChar(500), normalizedVideoUrl)
      .input('caption', sql.NVarChar(500), normalizedCaption)
      .input('musicName', sql.NVarChar(200), normalizedMusicName)
      .query(`
        INSERT INTO Videos (UserId, VideoUrl, Caption, MusicName)
        OUTPUT INSERTED.VideoId
        VALUES (@userId, @videoUrl, @caption, @musicName)
      `);

    res.status(201).json({ 
      success: true,
      message: 'Đăng video thành công',
      videoId: result.recordset[0].VideoId
    });
  } catch (error) {
    console.error('Lỗi đăng video:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xóa video
router.delete('/:videoId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const videoId = req.params.videoId;

    // Kiểm tra quyền sở hữu
    const video = await pool.request()
      .input('videoId', sql.Int, videoId)
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT VideoId FROM Videos WHERE VideoId = @videoId AND UserId = @userId');

    if (video.recordset.length === 0) {
      return res.status(403).json({ message: 'Không có quyền xóa video này' });
    }

    // Soft delete
    await pool.request()
      .input('videoId', sql.Int, videoId)
      .query('UPDATE Videos SET IsActive = 0 WHERE VideoId = @videoId');

    res.json({ success: true, message: 'Đã xóa video' });
  } catch (error) {
    console.error('Lỗi xóa video:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Like/Unlike video
router.post('/:videoId/like', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const pool = await getConnection();
    const videoId = req.params.videoId;
    if (!await getVisibleVideo(pool, videoId, req.user.userId)) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }

    const result = await pool.request()
      .input('videoId', sql.Int, videoId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF EXISTS (
          SELECT 1 FROM VideoLikes WITH (UPDLOCK, HOLDLOCK)
          WHERE VideoId = @videoId AND UserId = @userId
        )
        BEGIN
          DELETE FROM VideoLikes WHERE VideoId = @videoId AND UserId = @userId;
          SELECT CAST(0 AS BIT) AS Liked;
        END
        ELSE
        BEGIN
          INSERT INTO VideoLikes (VideoId, UserId) VALUES (@videoId, @userId);
          SELECT CAST(1 AS BIT) AS Liked;
        END
        COMMIT TRANSACTION;
      `);
    res.json({ liked: Boolean(result.recordset[0].Liked) });
  } catch (error) {
    console.error('Lỗi like video:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Save/Unsave video
router.post('/:videoId/save', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const pool = await getConnection();
    const videoId = Number(req.params.videoId);
    if (!Number.isInteger(videoId) || videoId <= 0) {
      return res.status(400).json({ message: 'Video không hợp lệ' });
    }
    if (!await getVisibleVideo(pool, videoId, req.user.userId)) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }

    const result = await pool.request()
      .input('videoId', sql.Int, videoId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF EXISTS (
          SELECT 1 FROM VideoSaves WITH (UPDLOCK, HOLDLOCK)
          WHERE VideoId = @videoId AND UserId = @userId
        )
        BEGIN
          DELETE FROM VideoSaves WHERE VideoId = @videoId AND UserId = @userId;
          SELECT CAST(0 AS BIT) AS Saved;
        END
        ELSE
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM Videos WHERE VideoId = @videoId AND IsActive = 1)
            THROW 50001, N'Video không tồn tại', 1;
          INSERT INTO VideoSaves (VideoId, UserId) VALUES (@videoId, @userId);
          SELECT CAST(1 AS BIT) AS Saved;
        END
        COMMIT TRANSACTION;
      `);
    res.json({ saved: Boolean(result.recordset[0].Saved) });
  } catch (error) {
    console.error('Lỗi save video:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy comments của video
// Numeric constraint prevents this deep-link route from shadowing static routes.
router.get('/:videoId(\\d+)', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('videoId', sql.Int, req.params.videoId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT v.VideoId, v.VideoUrl, v.Caption, v.MusicName, v.ViewCount,
               ISNULL(v.ShareCount, 0) AS ShareCount, v.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar,
               (SELECT COUNT(*) FROM VideoLikes WHERE VideoId = v.VideoId) AS LikeCount,
               (SELECT COUNT(*) FROM VideoComments WHERE VideoId = v.VideoId) AS CommentCount,
               CASE WHEN EXISTS (
                 SELECT 1 FROM VideoLikes
                 WHERE VideoId = v.VideoId AND UserId = @userId
               ) THEN 1 ELSE 0 END AS IsLiked,
               CASE WHEN EXISTS (
                 SELECT 1 FROM VideoSaves
                 WHERE VideoId = v.VideoId AND UserId = @userId
               ) THEN 1 ELSE 0 END AS IsSaved,
               CASE WHEN EXISTS (
                 SELECT 1 FROM Followers
                 WHERE FollowerId = @userId AND FollowingId = v.UserId
               ) THEN 1 ELSE 0 END AS IsFollowing
        FROM Videos v
        INNER JOIN Users u ON u.UserId = v.UserId
        WHERE v.VideoId = @videoId
          AND v.IsActive = 1
          AND u.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
      `);

    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }
    res.json(result.recordset[0]);
  } catch (error) {
    console.error('Lỗi lấy video:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

router.get('/:videoId/comments', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query, 50);
    const result = await pool.request()
      .input('videoId', sql.Int, req.params.videoId)
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT c.CommentId, c.Content, c.CreatedAt,
               u.UserId, u.FullName, u.Username, u.Avatar
        FROM VideoComments c
        INNER JOIN Videos v ON v.VideoId = c.VideoId
        INNER JOIN Users u ON c.UserId = u.UserId
        WHERE c.VideoId = @videoId
          AND v.IsActive = 1
          AND ${blockPredicate('v.UserId', 'userId')}
          AND ${blockPredicate('c.UserId', 'userId')}
        ORDER BY c.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy comments:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Thêm comment
router.post('/:videoId/comments', authMiddleware, createRateLimiter('createComment'), validate('createComment'), async (req, res) => {
  try {
    const { content } = req.body;
    const normalizedContent = String(content || '').trim();
    if (!normalizedContent || normalizedContent.length > 500) {
      return res.status(400).json({ message: 'Nội dung không được trống' });
    }
    
    const pool = await getConnection();
    if (!await getVisibleVideo(pool, req.params.videoId, req.user.userId)) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }

    const result = await pool.request()
      .input('videoId', sql.Int, req.params.videoId)
      .input('userId', sql.Int, req.user.userId)
      .input('content', sql.NVarChar(500), normalizedContent)
      .query(`
        INSERT INTO VideoComments (VideoId, UserId, Content)
        OUTPUT INSERTED.CommentId
        VALUES (@videoId, @userId, @content)
      `);

    res.status(201).json({ 
      success: true,
      commentId: result.recordset[0].CommentId
    });
  } catch (error) {
    console.error('Lỗi thêm comment:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Xóa comment
router.delete('/comments/:commentId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    
    await pool.request()
      .input('commentId', sql.Int, req.params.commentId)
      .input('userId', sql.Int, req.user.userId)
      .query('DELETE FROM VideoComments WHERE CommentId = @commentId AND UserId = @userId');

    res.json({ success: true });
  } catch (error) {
    console.error('Lỗi xóa comment:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tăng view count
router.post('/:videoId/view', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const pool = await getConnection();
    if (!await getVisibleVideo(pool, req.params.videoId, req.user.userId)) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }
    const result = await pool.request()
      .input('videoId', sql.Int, req.params.videoId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF NOT EXISTS (
          SELECT 1
          FROM VideoViewDedup WITH (UPDLOCK, HOLDLOCK)
          WHERE VideoId = @videoId
            AND UserId = @userId
            AND ViewDate = CAST(GETDATE() AS DATE)
        )
        BEGIN
          INSERT INTO VideoViewDedup (VideoId, UserId, ViewDate)
          VALUES (@videoId, @userId, CAST(GETDATE() AS DATE));
          UPDATE Videos
          SET ViewCount = ViewCount + 1
          WHERE VideoId = @videoId AND IsActive = 1;
          SELECT CAST(1 AS BIT) AS Counted;
        END
        ELSE
          SELECT CAST(0 AS BIT) AS Counted;
        COMMIT TRANSACTION;
      `);

    res.json({ success: true, counted: Boolean(result.recordset[0].Counted) });
  } catch (error) {
    console.error('Lỗi tăng view:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Tăng share count
router.post('/:videoId/share', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const pool = await getConnection();
    if (!await getVisibleVideo(pool, req.params.videoId, req.user.userId)) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }
    const result = await pool.request()
      .input('videoId', sql.Int, req.params.videoId)
      .query(`
        UPDATE Videos
        SET ShareCount = ISNULL(ShareCount, 0) + 1
        OUTPUT INSERTED.ShareCount
        WHERE VideoId = @videoId AND IsActive = 1
      `);
    if (!result.recordset[0]) {
      return res.status(404).json({ message: 'Video không tồn tại' });
    }
    res.json({ success: true, shareCount: result.recordset[0].ShareCount });
  } catch (error) {
    console.error('Lỗi tăng share:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Follow/Unfollow user - dùng bảng Followers có sẵn
router.post('/follow/:userId', authMiddleware, createRateLimiter('follow'), async (req, res) => {
  try {
    const pool = await getConnection();
    const targetUserId = parseInt(req.params.userId);
    
    if (targetUserId === req.user.userId) {
      return res.status(400).json({ message: 'Không thể follow chính mình' });
    }

    const target = await pool.request()
      .input('followerId', sql.Int, req.user.userId)
      .input('followingId', sql.Int, targetUserId)
      .query(`
        SELECT u.UserId
        FROM Users u
        WHERE u.UserId = @followingId
          AND u.IsActive = 1
          AND NOT EXISTS (
            SELECT 1 FROM BlockedUsers blocked
            WHERE
              (blocked.UserId = @followerId AND blocked.BlockedUserId = @followingId)
              OR
              (blocked.UserId = @followingId AND blocked.BlockedUserId = @followerId)
          )
      `);
    if (!target.recordset[0]) {
      return res.status(404).json({ message: 'Người dùng không tồn tại' });
    }

    const result = await pool.request()
      .input('followerId', sql.Int, req.user.userId)
      .input('followingId', sql.Int, targetUserId)
      .query(`
        SET XACT_ABORT ON;
        BEGIN TRANSACTION;
        IF EXISTS (
          SELECT 1 FROM Followers WITH (UPDLOCK, HOLDLOCK)
          WHERE FollowerId = @followerId AND FollowingId = @followingId
        )
        BEGIN
          DELETE FROM Followers
          WHERE FollowerId = @followerId AND FollowingId = @followingId;
          SELECT CAST(0 AS BIT) AS Following;
        END
        ELSE
        BEGIN
          INSERT INTO Followers (FollowerId, FollowingId)
          VALUES (@followerId, @followingId);
          SELECT CAST(1 AS BIT) AS Following;
        END
        COMMIT TRANSACTION;
      `);
    res.json({ following: Boolean(result.recordset[0].Following) });
  } catch (error) {
    console.error('Lỗi follow:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy danh sách following
router.get('/following', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query, 50);
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT u.UserId, u.FullName, u.Username, u.Avatar, u.IsVerified, f.CreatedAt
        FROM Followers f
        INNER JOIN Users u ON u.UserId = f.FollowingId
        WHERE f.FollowerId = @userId
          AND u.IsActive = 1
          AND ${blockPredicate('u.UserId', 'userId')}
        ORDER BY f.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy following:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy danh sách followers
router.get('/followers', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const { limit, offset } = getPage(req.query, 50);
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT u.UserId, u.FullName, u.Username, u.Avatar, u.IsVerified, f.CreatedAt,
               CASE WHEN EXISTS (
                 SELECT 1 FROM Followers mine
                 WHERE mine.FollowerId = @userId AND mine.FollowingId = u.UserId
               ) THEN 1 ELSE 0 END AS IsFollowing
        FROM Followers f
        INNER JOIN Users u ON u.UserId = f.FollowerId
        WHERE f.FollowingId = @userId AND u.IsActive = 1
        ORDER BY f.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);
    res.json(result.recordset);
  } catch (error) {
    console.error('Lỗi lấy followers:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

// Lấy thống kê user (cho profile)
router.get('/stats/me', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    
    const result = await pool.request()
      .input('targetUserId', sql.Int, req.user.userId)
      .query(`
        SELECT 
          (SELECT COUNT(*) FROM Followers WHERE FollowingId = @targetUserId) as FollowerCount,
          (SELECT COUNT(*) FROM Followers WHERE FollowerId = @targetUserId) as FollowingCount,
          (SELECT COUNT(*) FROM Videos WHERE UserId = @targetUserId AND IsActive = 1) as VideoCount,
          (SELECT COUNT(*) FROM VideoLikes vl INNER JOIN Videos v ON vl.VideoId = v.VideoId WHERE v.UserId = @targetUserId) as TotalLikes
      `);

    res.json(result.recordset[0]);
  } catch (error) {
    console.error('Lỗi lấy stats:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

router.get('/stats/:userId', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const targetUserId = parseInt(req.params.userId);
    
    const result = await pool.request()
      .input('targetUserId', sql.Int, targetUserId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT 
          (SELECT COUNT(*) FROM Followers WHERE FollowingId = @targetUserId) as FollowerCount,
          (SELECT COUNT(*) FROM Followers WHERE FollowerId = @targetUserId) as FollowingCount,
          (SELECT COUNT(*) FROM Videos WHERE UserId = @targetUserId AND IsActive = 1) as VideoCount,
          (SELECT COUNT(*) FROM VideoLikes vl INNER JOIN Videos v ON vl.VideoId = v.VideoId WHERE v.UserId = @targetUserId) as TotalLikes,
          CASE WHEN EXISTS(SELECT 1 FROM Followers WHERE FollowerId = @userId AND FollowingId = @targetUserId) THEN 1 ELSE 0 END as IsFollowing
      `);

    res.json(result.recordset[0]);
  } catch (error) {
    console.error('Lỗi lấy stats:', error);
    res.status(500).json({ message: 'Lỗi server' });
  }
});

module.exports = router;
