const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');
const { validatePagination } = require('../middleware/validate');
const { asyncHandler } = require('../middleware/errorHandler');
const { blockPredicate, postAccessPredicate } = require('../services/contentAccess');

// Tìm kiếm tổng hợp
router.get('/', 
  authMiddleware, 
  createRateLimiter('search'),
  validatePagination,
  asyncHandler(async (req, res) => {
    const type = String(req.query.type || 'all').toLowerCase();
    const { limit, offset } = req.pagination;
    const searchTerm = String(req.query.q || '').trim().slice(0, 100);
    
    if (!searchTerm) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập từ khóa tìm kiếm' });
    }
    if (!['all', 'users', 'posts', 'hashtags'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Loại tìm kiếm không hợp lệ' });
    }

    const pool = await getConnection();
    const results = { users: [], posts: [], hashtags: [] };

    // Lưu lịch sử tìm kiếm
    await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('searchQuery', sql.NVarChar(100), searchTerm)
      .input('searchType', sql.NVarChar(20), type)
      .query(`
        INSERT INTO SearchHistory (UserId, SearchQuery, SearchType, CreatedAt)
        VALUES (@userId, @searchQuery, @searchType, GETDATE())
        DELETE FROM SearchHistory
        WHERE UserId = @userId
          AND SearchId NOT IN (
            SELECT TOP 100 SearchId
            FROM SearchHistory
            WHERE UserId = @userId
            ORDER BY CreatedAt DESC, SearchId DESC
          )
      `);

    // Tìm users
    if (type === 'all' || type === 'users') {
      const usersResult = await pool.request()
        .input('userId', req.user.userId)
        .input('searchTerm', `%${searchTerm}%`)
        .input('prefixTerm', `${searchTerm}%`)
        .input('limit', limit)
        .input('offset', offset)
        .query(`
          SELECT 
            u.UserId, u.FullName, u.Username, u.Avatar, u.Bio, u.IsVerified,
            CASE WHEN f.FriendshipId IS NOT NULL AND f.Status = 'accepted' THEN 1 ELSE 0 END as IsFriend,
            (SELECT COUNT(*) FROM Friendships WHERE Status = 'accepted' 
             AND (RequesterId = u.UserId OR AddresseeId = u.UserId)) as FriendCount
          FROM Users u
          LEFT JOIN Friendships f ON (
            (f.RequesterId = @userId AND f.AddresseeId = u.UserId)
            OR (f.AddresseeId = @userId AND f.RequesterId = u.UserId)
          )
          WHERE u.IsActive = 1 
            AND u.UserId != @userId
            AND (u.FullName LIKE @searchTerm OR u.Username LIKE @searchTerm)
            AND ${blockPredicate('u.UserId', 'userId')}
          ORDER BY 
            CASE WHEN u.FullName LIKE @prefixTerm THEN 0 
                 WHEN u.Username LIKE @prefixTerm THEN 1 
                 ELSE 2 END,
            u.FullName
          OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `);
      results.users = usersResult.recordset;
    }

    // Tìm posts
    if (type === 'all' || type === 'posts') {
      const postsResult = await pool.request()
        .input('userId', req.user.userId)
        .input('searchTerm', `%${searchTerm}%`)
        .input('limit', limit)
        .input('offset', offset)
        .query(`
          SELECT 
            p.PostId, p.Content, p.Privacy, p.CreatedAt,
            u.UserId, u.FullName, u.Username, u.Avatar,
            (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
            (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount,
            (SELECT TOP 1 MediaUrl FROM PostMedia WHERE PostId = p.PostId ORDER BY SortOrder) as MediaUrl
          FROM Posts p
          INNER JOIN Users u ON p.UserId = u.UserId
          WHERE p.Content LIKE @searchTerm
            AND ${postAccessPredicate('p', 'userId')}
          ORDER BY p.CreatedAt DESC
          OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
        `);
      results.posts = postsResult.recordset;
    }

    // Tìm hashtags
    if (type === 'all' || type === 'hashtags') {
      const hashtagsResult = await pool.request()
        .input('searchTerm', `%${searchTerm}%`)
        .input('limit', 20)
        .query(`
          SELECT TOP (@limit) HashtagId, Name, UsageCount
          FROM Hashtags
          WHERE Name LIKE @searchTerm
          ORDER BY UsageCount DESC
        `);
      results.hashtags = hashtagsResult.recordset;
    }

    res.json({
      success: true,
      query: searchTerm,
      type,
      results
    });
  })
);

// Tìm kiếm hashtags
router.get('/hashtags', 
  authMiddleware, 
  createRateLimiter('search'),
  asyncHandler(async (req, res) => {
    const q = String(req.query.q || '').trim().replace(/^#+/, '').slice(0, 100);
    
    if (!q) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập hashtag' });
    }

    const pool = await getConnection();
    const result = await pool.request()
      .input('searchTerm', sql.NVarChar(102), `%${q}%`)
      .query(`
        SELECT TOP 20 HashtagId, Name, UsageCount
        FROM Hashtags
        WHERE Name LIKE @searchTerm
        ORDER BY UsageCount DESC
      `);

    res.json({
      success: true,
      hashtags: result.recordset
    });
  })
);

// Lấy posts theo hashtag
router.get('/hashtags/:name/posts', 
  authMiddleware, 
  createRateLimiter('search'),
  validatePagination,
  asyncHandler(async (req, res) => {
    const name = String(req.params.name || '').replace(/^#+/, '').trim().slice(0, 100);
    if (!name) {
      return res.status(400).json({ success: false, message: 'Hashtag không hợp lệ' });
    }
    const { limit, offset } = req.pagination;
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', req.user.userId)
      .input('hashtagName', sql.NVarChar(100), name)
      .input('limit', limit)
      .input('offset', offset)
      .query(`
        SELECT 
          p.PostId, p.Content, p.Privacy, p.CreatedAt,
          u.UserId, u.FullName, u.Username, u.Avatar,
          (SELECT COUNT(*) FROM Reactions WHERE PostId = p.PostId) as ReactionCount,
          (SELECT COUNT(*) FROM Comments WHERE PostId = p.PostId AND IsDeleted = 0) as CommentCount
        FROM Posts p
        INNER JOIN Users u ON p.UserId = u.UserId
        INNER JOIN PostHashtags ph ON p.PostId = ph.PostId
        INNER JOIN Hashtags h ON ph.HashtagId = h.HashtagId
        WHERE h.Name = @hashtagName
          AND ${postAccessPredicate('p', 'userId')}
        ORDER BY p.CreatedAt DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `);

    res.json({
      success: true,
      hashtag: name,
      posts: result.recordset
    });
  })
);

// Lấy lịch sử tìm kiếm
router.get('/history', 
  authMiddleware, 
  asyncHandler(async (req, res) => {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', req.user.userId)
      .query(`
        SELECT TOP 20 SearchId, SearchQuery, SearchType, CreatedAt
        FROM SearchHistory
        WHERE UserId = @userId
        ORDER BY CreatedAt DESC
      `);

    res.json({
      success: true,
      history: result.recordset
    });
  })
);

// Xóa lịch sử tìm kiếm
router.delete('/history', 
  authMiddleware, 
  asyncHandler(async (req, res) => {
    const pool = await getConnection();
    await pool.request()
      .input('userId', req.user.userId)
      .query('DELETE FROM SearchHistory WHERE UserId = @userId');

    res.json({ success: true, message: 'Đã xóa lịch sử tìm kiếm' });
  })
);

// Xóa một mục lịch sử
router.delete('/history/:id', 
  authMiddleware, 
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'Mục lịch sử không hợp lệ' });
    }
    const pool = await getConnection();
    await pool.request()
      .input('searchId', sql.Int, id)
      .input('userId', sql.Int, req.user.userId)
      .query('DELETE FROM SearchHistory WHERE SearchId = @searchId AND UserId = @userId');

    res.json({ success: true });
  })
);

// Trending hashtags
router.get('/trending', 
  authMiddleware, 
  asyncHandler(async (req, res) => {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT TOP 10 h.HashtagId, h.Name, h.UsageCount,
          (SELECT COUNT(*) FROM PostHashtags ph 
           INNER JOIN Posts p ON ph.PostId = p.PostId 
           WHERE ph.HashtagId = h.HashtagId 
           AND p.CreatedAt > DATEADD(day, -7, GETDATE())
           AND ${postAccessPredicate('p', 'userId')}) as RecentCount
        FROM Hashtags h
        WHERE EXISTS (
          SELECT 1
          FROM PostHashtags visibleTag
          INNER JOIN Posts p ON p.PostId = visibleTag.PostId
          WHERE visibleTag.HashtagId = h.HashtagId
            AND ${postAccessPredicate('p', 'userId')}
        )
        ORDER BY RecentCount DESC, h.UsageCount DESC
      `);

    res.json({
      success: true,
      trending: result.recordset
    });
  })
);

module.exports = router;
