const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission } = require('../middleware/adminAuth');

const POSITIONS = new Set(['feed', 'sidebar', 'banner']);
const STATUSES = new Set(['active', 'paused']);

function parsePositiveId(value) {
  const id = Number.parseInt(value, 10);
  return Number.isInteger(id) && id > 0 && String(id) === String(value) ? id : null;
}

function isSafeUrl(value) {
  if (!value) return true;
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

function parseDate(value, fallback = null) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function validateAd(body, { allowStatus = false } = {}) {
  const title = String(body?.title || '').trim();
  const content = String(body?.content || '').trim();
  const imageUrl = String(body?.imageUrl || '').trim() || null;
  const linkUrl = String(body?.linkUrl || '').trim() || null;
  const position = String(body?.position || 'feed').trim();
  const priority = Number.parseInt(body?.priority ?? 1, 10);
  const startDate = parseDate(body?.startDate, new Date());
  const endDate = parseDate(body?.endDate);
  const status = allowStatus ? String(body?.status || 'active').trim() : 'active';

  if (!title || title.length > 255 || !content || content.length > 5000) {
    return { error: 'Tiêu đề và nội dung không hợp lệ' };
  }
  if ((imageUrl && imageUrl.length > 500) || (linkUrl && linkUrl.length > 500) ||
      !isSafeUrl(imageUrl) || !isSafeUrl(linkUrl)) {
    return { error: 'URL quảng cáo phải dùng HTTP hoặc HTTPS' };
  }
  if (!POSITIONS.has(position) || !Number.isInteger(priority) || priority < 1 || priority > 3 ||
      !startDate || (body?.endDate && !endDate) || !STATUSES.has(status)) {
    return { error: 'Vị trí, độ ưu tiên, ngày hoặc trạng thái không hợp lệ' };
  }
  if (endDate && endDate <= startDate) {
    return { error: 'Ngày kết thúc phải sau ngày bắt đầu' };
  }
  return { value: { title, content, imageUrl, linkUrl, position, priority, startDate, endDate, status } };
}

async function writeAudit(transaction, req, action, entityId, oldValue, newValue) {
  await transaction.request()
    .input('adminId', sql.Int, req.adminId)
    .input('action', sql.NVarChar(100), action)
    .input('entityId', sql.Int, entityId)
    .input('oldValue', sql.NVarChar(sql.MAX), oldValue ? JSON.stringify(oldValue) : null)
    .input('newValue', sql.NVarChar(sql.MAX), newValue ? JSON.stringify(newValue) : null)
    .input('ip', sql.NVarChar(50), req.ip)
    .query(`
      INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, OldValue, NewValue, IpAddress)
      VALUES (@adminId, @action, 'system_ad', @entityId, @oldValue, @newValue, @ip)
    `);
}

router.get('/stats', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request().query(`
      SELECT COUNT(*) AS TotalAds,
        SUM(CASE WHEN Status = 'active' THEN 1 ELSE 0 END) AS ActiveAds,
        SUM(CASE WHEN Status = 'paused' THEN 1 ELSE 0 END) AS PausedAds,
        SUM(ISNULL(Views, 0)) AS TotalViews,
        SUM(ISNULL(Clicks, 0)) AS TotalClicks
      FROM SystemAds
    `);
    res.json({ success: true, stats: result.recordset[0] });
  } catch (error) {
    console.error('Stats error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.get('/', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  const status = req.query.status ? String(req.query.status) : null;
  if (status && !STATUSES.has(status)) {
    return res.status(400).json({ success: false, message: 'Trạng thái không hợp lệ' });
  }
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .query(`
        SELECT a.AdId, a.Title, a.Content, a.ImageUrl, a.LinkUrl, a.Position,
          a.Priority, a.StartDate, a.EndDate, a.Status, a.Views, a.Clicks,
          a.CreatedBy, a.CreatedAt, a.UpdatedAt, u.FullName AS CreatedByName
        FROM SystemAds a
        LEFT JOIN Users u ON a.CreatedBy = u.UserId
        WHERE @status IS NULL OR a.Status = @status
        ORDER BY a.CreatedAt DESC
      `);
    res.json({ success: true, ads: result.recordset });
  } catch (error) {
    console.error('Get ads error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  const parsed = validateAd(req.body);
  if (parsed.error) {
    return res.status(400).json({ success: false, message: parsed.error });
  }
  const ad = parsed.value;
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const result = await transaction.request()
      .input('title', sql.NVarChar(255), ad.title)
      .input('content', sql.NVarChar(sql.MAX), ad.content)
      .input('imageUrl', sql.NVarChar(500), ad.imageUrl)
      .input('linkUrl', sql.NVarChar(500), ad.linkUrl)
      .input('position', sql.NVarChar(50), ad.position)
      .input('startDate', sql.DateTime, ad.startDate)
      .input('endDate', sql.DateTime, ad.endDate)
      .input('priority', sql.Int, ad.priority)
      .input('createdBy', sql.Int, req.userId)
      .query(`
        INSERT INTO SystemAds
          (Title, Content, ImageUrl, LinkUrl, Position, StartDate, EndDate, Priority, Status, CreatedBy, CreatedAt)
        OUTPUT INSERTED.*
        VALUES
          (@title, @content, @imageUrl, @linkUrl, @position, @startDate, @endDate, @priority, 'active', @createdBy, GETDATE())
      `);
    await writeAudit(transaction, req, 'CREATE_SYSTEM_AD', result.recordset[0].AdId, null, ad);
    await transaction.commit();
    res.status(201).json({ success: true, ad: result.recordset[0], message: 'Đã tạo quảng cáo' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Create ad error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.post('/:id/toggle', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  const adId = parsePositiveId(req.params.id);
  if (!adId) {
    return res.status(400).json({ success: false, message: 'Ad ID không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const existing = await transaction.request()
      .input('id', sql.Int, adId)
      .query('SELECT AdId, Status FROM SystemAds WITH (UPDLOCK, HOLDLOCK) WHERE AdId = @id');
    if (!existing.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy quảng cáo' });
    }
    const newStatus = existing.recordset[0].Status === 'active' ? 'paused' : 'active';
    await transaction.request()
      .input('id', sql.Int, adId)
      .input('status', sql.NVarChar(20), newStatus)
      .query('UPDATE SystemAds SET Status = @status, UpdatedAt = GETDATE() WHERE AdId = @id');
    await writeAudit(transaction, req, 'TOGGLE_SYSTEM_AD', adId, existing.recordset[0], { status: newStatus });
    await transaction.commit();
    res.json({ success: true, status: newStatus, message: newStatus === 'active' ? 'Đã kích hoạt' : 'Đã tạm dừng' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Toggle ad error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.put('/:id', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  const adId = parsePositiveId(req.params.id);
  if (!adId) {
    return res.status(400).json({ success: false, message: 'Ad ID không hợp lệ' });
  }
  const parsed = validateAd(req.body, { allowStatus: true });
  if (parsed.error) {
    return res.status(400).json({ success: false, message: parsed.error });
  }
  const ad = parsed.value;
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const existing = await transaction.request()
      .input('id', sql.Int, adId)
      .query(`
        SELECT AdId, Title, Content, ImageUrl, LinkUrl, Position, StartDate, EndDate, Priority, Status
        FROM SystemAds WITH (UPDLOCK, HOLDLOCK)
        WHERE AdId = @id
      `);
    if (!existing.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy quảng cáo' });
    }
    await transaction.request()
      .input('id', sql.Int, adId)
      .input('title', sql.NVarChar(255), ad.title)
      .input('content', sql.NVarChar(sql.MAX), ad.content)
      .input('imageUrl', sql.NVarChar(500), ad.imageUrl)
      .input('linkUrl', sql.NVarChar(500), ad.linkUrl)
      .input('position', sql.NVarChar(50), ad.position)
      .input('startDate', sql.DateTime, ad.startDate)
      .input('endDate', sql.DateTime, ad.endDate)
      .input('priority', sql.Int, ad.priority)
      .input('status', sql.NVarChar(20), ad.status)
      .query(`
        UPDATE SystemAds SET
          Title = @title, Content = @content, ImageUrl = @imageUrl, LinkUrl = @linkUrl,
          Position = @position, StartDate = @startDate, EndDate = @endDate,
          Priority = @priority, Status = @status, UpdatedAt = GETDATE()
        WHERE AdId = @id
      `);
    await writeAudit(transaction, req, 'UPDATE_SYSTEM_AD', adId, existing.recordset[0], ad);
    await transaction.commit();
    res.json({ success: true, message: 'Đã cập nhật quảng cáo' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Update ad error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

router.delete('/:id', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  const adId = parsePositiveId(req.params.id);
  if (!adId) {
    return res.status(400).json({ success: false, message: 'Ad ID không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const existing = await transaction.request()
      .input('id', sql.Int, adId)
      .query(`
        SELECT AdId, Title, Content, ImageUrl, LinkUrl, Position, Priority, Status
        FROM SystemAds WITH (UPDLOCK, HOLDLOCK)
        WHERE AdId = @id
      `);
    if (!existing.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Không tìm thấy quảng cáo' });
    }
    await transaction.request()
      .input('id', sql.Int, adId)
      .query('DELETE FROM SystemAds WHERE AdId = @id');
    await writeAudit(transaction, req, 'DELETE_SYSTEM_AD', adId, existing.recordset[0], null);
    await transaction.commit();
    res.json({ success: true, message: 'Đã xóa quảng cáo' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Delete ad error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
