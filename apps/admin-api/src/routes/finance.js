const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const { adminAuth, requirePermission } = require('../middleware/adminAuth');
const { getEnv } = require('../config/env');
const { decryptFinancialData } = require('../../../common/financialData');

const requirePayoutsEnabled = (req, res, next) => {
  if (getEnv().financial.payoutsEnabled) return next();
  return res.status(503).json({
    success: false,
    message: 'Quy trình rút tiền chưa được cấu hình an toàn'
  });
};

// Revenue Dashboard - Thống kê doanh thu
router.get('/revenue', adminAuth, requirePermission('manage_finance'), async (req, res) => {
  try {
    const period = Math.min(Math.max(Number.parseInt(req.query.period, 10) || 30, 1), 365);
    const pool = await getConnection();

    // Tổng doanh thu
    const totalRevenue = await pool.request().query(`
      SELECT 
        SUM(CASE WHEN Type = 'deposit' THEN Amount ELSE 0 END) as TotalDeposits,
        SUM(CASE WHEN Type = 'premium' THEN ABS(Amount) ELSE 0 END) as PremiumRevenue,
        SUM(CASE WHEN Type = 'boost' THEN ABS(Amount) ELSE 0 END) as BoostRevenue,
        SUM(CASE WHEN Type = 'gift_received' THEN Fee ELSE 0 END) as GiftFees,
        COUNT(DISTINCT UserId) as TotalPayers
      FROM Transactions
      WHERE Status = 'completed'
    `);

    // Doanh thu theo ngày
    const dailyRevenue = await pool.request()
      .input('days', sql.Int, period)
      .query(`
        SELECT 
          CAST(CreatedAt as DATE) as Date,
          SUM(CASE WHEN Type = 'deposit' THEN Amount ELSE 0 END) as Deposits,
          SUM(CASE WHEN Type IN ('premium', 'boost') THEN ABS(Amount) ELSE 0 END) as Services,
          SUM(CASE WHEN Type = 'gift_received' THEN Fee ELSE 0 END) as Fees
        FROM Transactions
        WHERE CreatedAt >= DATEADD(day, -@days, GETDATE()) AND Status = 'completed'
        GROUP BY CAST(CreatedAt as DATE)
        ORDER BY Date
      `);

    // Top spenders
    const topSpenders = await pool.request().query(`
      SELECT TOP 10 
        u.UserId, u.FullName, u.Avatar,
        w.TotalSpent, w.Balance
      FROM Wallets w
      INNER JOIN Users u ON w.UserId = u.UserId
      ORDER BY w.TotalSpent DESC
    `);

    res.json({
      success: true,
      summary: totalRevenue.recordset[0],
      dailyRevenue: dailyRevenue.recordset,
      topSpenders: topSpenders.recordset
    });
  } catch (error) {
    console.error('Revenue error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Danh sách yêu cầu rút tiền
router.get('/payouts', adminAuth, requirePermission('manage_finance'), requirePayoutsEnabled, async (req, res) => {
  try {
    const status = String(req.query.status || 'pending').slice(0, 20);
    const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = (page - 1) * limit;
    const pool = await getConnection();

    const result = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
      SELECT p.*, u.FullName, u.Email, u.Avatar,
        reviewer.FullName as ReviewerName
      FROM PayoutRequests p
      INNER JOIN Users u ON p.UserId = u.UserId
      LEFT JOIN Users reviewer ON p.ReviewedBy = reviewer.UserId
      WHERE p.Status = @status
      ORDER BY p.CreatedAt DESC
      OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
    `);

    const stats = await pool.request().query(`
      SELECT 
        SUM(CASE WHEN Status = 'pending' THEN 1 ELSE 0 END) as Pending,
        SUM(CASE WHEN Status = 'approved' THEN 1 ELSE 0 END) as Approved,
        SUM(CASE WHEN Status = 'completed' THEN 1 ELSE 0 END) as Completed,
        SUM(CASE WHEN Status = 'pending' THEN Amount ELSE 0 END) as PendingAmount
      FROM PayoutRequests
    `);

    const financialKey = getEnv().financial.dataKey;
    const payouts = result.recordset.map((payout) => ({
      ...payout,
      BankName: decryptFinancialData(payout.BankName, financialKey),
      BankAccount: decryptFinancialData(payout.BankAccount, financialKey),
      AccountHolder: decryptFinancialData(payout.AccountHolder, financialKey)
    }));

    res.json({
      success: true,
      payouts,
      stats: stats.recordset[0]
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Duyệt yêu cầu rút tiền
router.post('/payouts/:id/approve', adminAuth, requirePermission('manage_finance'), requirePayoutsEnabled, async (req, res) => {
  const payoutId = Number(req.params.id);
  if (!Number.isInteger(payoutId) || payoutId <= 0) {
    return res.status(400).json({ success: false, message: 'Mã yêu cầu không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const payout = await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .input('reviewedBy', sql.Int, req.userId)
      .query(`
        UPDATE PayoutRequests
        SET Status = 'approved', ReviewedBy = @reviewedBy, ReviewedAt = GETDATE()
        OUTPUT INSERTED.PayoutId
        WHERE PayoutId = @payoutId AND Status = 'pending'
      `);
    if (!payout.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Yêu cầu không tồn tại' });
    }
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, payoutId)
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, IpAddress)
        VALUES (@adminId, 'APPROVE_PAYOUT', 'Payout', @entityId, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã duyệt yêu cầu rút tiền' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Approve payout error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Từ chối yêu cầu rút tiền
router.post('/payouts/:id/reject', adminAuth, requirePermission('manage_finance'), requirePayoutsEnabled, async (req, res) => {
  const payoutId = Number(req.params.id);
  const reason = String(req.body.reason || '').trim().slice(0, 500);
  if (!Number.isInteger(payoutId) || payoutId <= 0 || !reason) {
    return res.status(400).json({ success: false, message: 'Mã yêu cầu hoặc lý do không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const payout = await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .input('reviewedBy', sql.Int, req.userId)
      .input('reason', sql.NVarChar(500), reason)
      .query(`
        UPDATE PayoutRequests
        SET Status = 'rejected', ReviewedBy = @reviewedBy,
            ReviewedAt = GETDATE(), RejectReason = @reason
        OUTPUT INSERTED.WalletId, INSERTED.Amount
        WHERE PayoutId = @payoutId AND Status = 'pending'
      `);
    if (!payout.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Yêu cầu không tồn tại' });
    }

    const p = payout.recordset[0];
    const walletUpdate = await transaction.request()
      .input('walletId', sql.Int, p.WalletId)
      .input('amount', sql.Decimal(18, 2), p.Amount)
      .query(`
        UPDATE Wallets
        SET Balance = Balance + @amount,
            PendingBalance = PendingBalance - @amount,
            UpdatedAt = GETDATE()
        WHERE WalletId = @walletId AND PendingBalance >= @amount
      `);
    if (walletUpdate.rowsAffected[0] !== 1) {
      throw new Error('Số dư đang chờ không nhất quán');
    }
    await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .query(`
        UPDATE Transactions
        SET Status = 'rejected'
        WHERE ReferenceType = 'payout' AND ReferenceId = @payoutId
      `);
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, payoutId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ reason }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'REJECT_PAYOUT', 'Payout', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã từ chối và hoàn tiền' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Reject payout error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Hoàn thành rút tiền (đã chuyển khoản)
router.post('/payouts/:id/complete', adminAuth, requirePermission('manage_finance'), requirePayoutsEnabled, async (req, res) => {
  const payoutId = Number(req.params.id);
  const transactionRef = String(req.body.transactionRef || '').trim().slice(0, 255);
  if (!Number.isInteger(payoutId) || payoutId <= 0 || !transactionRef) {
    return res.status(400).json({ success: false, message: 'Mã yêu cầu hoặc mã giao dịch không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const duplicateReference = await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .input('transactionRef', sql.NVarChar(255), transactionRef)
      .query(`
        SELECT PayoutId
        FROM PayoutRequests WITH (UPDLOCK, HOLDLOCK)
        WHERE TransactionRef = @transactionRef AND PayoutId <> @payoutId
      `);
    if (duplicateReference.recordset[0]) {
      await transaction.rollback();
      return res.status(409).json({ success: false, message: 'Mã giao dịch đã được sử dụng' });
    }
    const payout = await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .input('transactionRef', sql.NVarChar(255), transactionRef)
      .query(`
        UPDATE PayoutRequests
        SET Status = 'completed', ProcessedAt = GETDATE(), TransactionRef = @transactionRef
        OUTPUT INSERTED.WalletId, INSERTED.Amount
        WHERE PayoutId = @payoutId AND Status = 'approved'
      `);
    if (!payout.recordset[0]) {
      await transaction.rollback();
      return res.status(404).json({ success: false, message: 'Yêu cầu không tồn tại hoặc chưa được duyệt' });
    }

    const p = payout.recordset[0];
    const walletUpdate = await transaction.request()
      .input('walletId', sql.Int, p.WalletId)
      .input('amount', sql.Decimal(18, 2), p.Amount)
      .query(`
        UPDATE Wallets
        SET PendingBalance = PendingBalance - @amount, UpdatedAt = GETDATE()
        WHERE WalletId = @walletId AND PendingBalance >= @amount
      `);
    if (walletUpdate.rowsAffected[0] !== 1) {
      throw new Error('Số dư đang chờ không nhất quán');
    }
    await transaction.request()
      .input('payoutId', sql.Int, payoutId)
      .input('transactionRef', sql.NVarChar(255), transactionRef)
      .query(`
        UPDATE Transactions
        SET Status = 'completed', PaymentTransactionId = @transactionRef
        WHERE ReferenceType = 'payout' AND ReferenceId = @payoutId
      `);
    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, payoutId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ transactionRef }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'COMPLETE_PAYOUT', 'Payout', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    res.json({ success: true, message: 'Đã hoàn thành rút tiền' });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Complete payout error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Fraud Alerts - Cảnh báo gian lận
router.get('/fraud-alerts', adminAuth, requirePermission('manage_finance'), async (req, res) => {
  try {
    const status = String(req.query.status || 'pending').slice(0, 20);
    const pool = await getConnection();

    const result = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .query(`
      SELECT f.*, u.FullName, u.Email, u.Avatar,
        w.Balance, w.IsLocked,
        reviewer.FullName as ReviewerName
      FROM FraudAlerts f
      INNER JOIN Users u ON f.UserId = u.UserId
      LEFT JOIN Wallets w ON f.WalletId = w.WalletId
      LEFT JOIN Users reviewer ON f.ReviewedBy = reviewer.UserId
      WHERE f.Status = @status
      ORDER BY 
        CASE f.Severity WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
        f.CreatedAt DESC
    `);

    res.json({ success: true, alerts: result.recordset });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xử lý fraud alert
router.post('/fraud-alerts/:id/resolve', adminAuth, requirePermission('manage_finance'), async (req, res) => {
  let transaction;
  try {
    const alertId = Number(req.params.id);
    const action = String(req.body.action || '');
    const resolution = String(req.body.resolution || '').trim().slice(0, 1000);
    if (!Number.isInteger(alertId) || alertId <= 0 ||
        !['lock_wallet', 'suspend_account', 'false_positive', 'warn'].includes(action) ||
        !resolution) {
      return res.status(400).json({ success: false, message: 'Dữ liệu xử lý cảnh báo không hợp lệ' });
    }
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const alert = await transaction.request()
      .input('alertId', sql.Int, alertId)
      .query(`
        SELECT AlertId, UserId, WalletId
        FROM FraudAlerts WITH (UPDLOCK, HOLDLOCK)
        WHERE AlertId = @alertId AND Status = 'pending'
      `);

    if (!alert.recordset[0]) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ success: false, message: 'Cảnh báo không tồn tại hoặc đã xử lý' });
    }

    const a = alert.recordset[0];

    // Thực hiện action
    if (action === 'lock_wallet' && a.WalletId) {
      await transaction.request()
        .input('walletId', sql.Int, a.WalletId)
        .input('reason', sql.NVarChar(1000), resolution)
        .query('UPDATE Wallets SET IsLocked = 1, LockedReason = @reason WHERE WalletId = @walletId');
    } else if (action === 'suspend_account') {
      await transaction.request()
        .input('userId', sql.Int, a.UserId)
        .query(`
          UPDATE Users
          SET IsActive = 0, IsOnline = 0, TokenVersion = TokenVersion + 1
          WHERE UserId = @userId
        `);
    }

    await transaction.request()
      .input('alertId', sql.Int, alertId)
      .input('status', action === 'false_positive' ? 'false_positive' : 'resolved')
      .input('reviewedBy', sql.Int, req.userId)
      .input('resolution', sql.NVarChar(1000), resolution)
      .query(`
        UPDATE FraudAlerts 
        SET Status = @status, ReviewedBy = @reviewedBy, ReviewedAt = GETDATE(), Resolution = @resolution
        WHERE AlertId = @alertId
      `);

    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, alertId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ action, resolution }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'RESOLVE_FRAUD_ALERT', 'FraudAlert', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: 'Đã xử lý cảnh báo' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Quản lý Ads Campaigns
router.get('/ads', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  try {
    const status = String(req.query.status || 'pending_review').slice(0, 20);
    const pool = await getConnection();

    const result = await pool.request()
      .input('status', sql.NVarChar(20), status)
      .query(`
      SELECT c.*, u.FullName as AdvertiserName, u.Email as AdvertiserEmail,
        (SELECT COUNT(*) FROM AdCreatives WHERE CampaignId = c.CampaignId) as CreativeCount
      FROM AdCampaigns c
      INNER JOIN Users u ON c.AdvertiserId = u.UserId
      WHERE c.Status = @status
      ORDER BY c.CreatedAt DESC
    `);

    res.json({ success: true, campaigns: result.recordset });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Duyệt/Từ chối quảng cáo
router.post('/ads/:id/review', adminAuth, requirePermission('manage_ads'), async (req, res) => {
  let transaction;
  try {
    const campaignId = Number(req.params.id);
    const action = String(req.body.action || '');
    const reason = String(req.body.reason || '').trim().slice(0, 500);
    if (!Number.isInteger(campaignId) || campaignId <= 0 ||
        !['approve', 'reject'].includes(action) ||
        (action === 'reject' && !reason)) {
      return res.status(400).json({ success: false, message: 'Dữ liệu duyệt quảng cáo không hợp lệ' });
    }
    const pool = await getConnection();
    transaction = new sql.Transaction(pool);
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);

    const campaign = await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .query(`
        SELECT CampaignId,
               CASE WHEN EXISTS (
                 SELECT 1 FROM AdCreatives
                 WHERE CampaignId = @campaignId AND IsActive = 1
               ) THEN 1 ELSE 0 END AS HasCreative
        FROM AdCampaigns WITH (UPDLOCK, HOLDLOCK)
        WHERE CampaignId = @campaignId AND Status = 'pending_review'
      `);
    if (!campaign.recordset[0]) {
      await transaction.rollback();
      transaction = null;
      return res.status(404).json({ success: false, message: 'Chiến dịch không tồn tại hoặc đã được duyệt' });
    }
    if (action === 'approve' && !campaign.recordset[0].HasCreative) {
      await transaction.rollback();
      transaction = null;
      return res.status(400).json({ success: false, message: 'Chiến dịch cần ít nhất một nội dung quảng cáo' });
    }

    await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .input('status', action === 'approve' ? 'approved' : 'rejected')
      .input('reviewedBy', sql.Int, req.userId)
      .input('reason', sql.NVarChar(500), action === 'reject' ? reason : null)
      .query(`
        UPDATE AdCampaigns 
        SET Status = @status, ReviewedBy = @reviewedBy, ReviewedAt = GETDATE(), RejectReason = @reason
        WHERE CampaignId = @campaignId
      `);

    await transaction.request()
      .input('adminId', sql.Int, req.adminId)
      .input('entityId', sql.Int, campaignId)
      .input('newValue', sql.NVarChar(sql.MAX), JSON.stringify({ action, reason: reason || null }))
      .input('ip', sql.NVarChar(45), req.ip)
      .query(`
        INSERT INTO AuditLog (AdminId, Action, EntityType, EntityId, NewValue, IpAddress)
        VALUES (@adminId, 'REVIEW_AD_CAMPAIGN', 'AdCampaign', @entityId, @newValue, @ip)
      `);
    await transaction.commit();
    transaction = null;
    res.json({ success: true, message: action === 'approve' ? 'Đã duyệt quảng cáo' : 'Đã từ chối quảng cáo' });
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch {}
    }
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
