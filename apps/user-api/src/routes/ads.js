const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const {
  commitIdempotentResult,
  replayIdempotencyIfKnown,
  requireIdempotency
} = require('../middleware/idempotency');
const { createRateLimiter, createMutationRateLimiter } = require('../middleware/rateLimit');
const { matchesTargetAudience } = require('../services/adTargeting');

const financialLimiter = createMutationRateLimiter('financial');
router.use('/campaigns', authMiddleware, financialLimiter);
router.use('/creatives', authMiddleware, financialLimiter);

const isSafeHttpUrl = (value) => {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

const normalizeCampaignSettings = (body, budget) => {
  const type = String(body.type || 'display_ad');
  const bidType = String(body.bidType || 'cpc').toLowerCase();
  const dailyBudget = body.dailyBudget === '' || body.dailyBudget == null
    ? null
    : Number(body.dailyBudget);
  const bidAmount = Number(body.bidAmount ?? 1);
  const startDate = body.startDate ? new Date(body.startDate) : null;
  const endDate = body.endDate ? new Date(body.endDate) : null;
  const rawAudience = body.targetAudience && typeof body.targetAudience === 'object'
    ? body.targetAudience
    : {};
  const ageMin = Number(rawAudience.ageMin ?? 18);
  const ageMax = Number(rawAudience.ageMax ?? 65);
  const gender = String(rawAudience.gender || 'all').toLowerCase();
  const locations = Array.isArray(rawAudience.locations)
    ? [...new Set(rawAudience.locations
      .map((location) => String(location).trim().slice(0, 100))
      .filter(Boolean))]
      .slice(0, 20)
    : [];

  if (!['display_ad', 'video_ad', 'sponsored_post'].includes(type)) {
    throw new TypeError('Loại quảng cáo không hợp lệ');
  }
  if (!['cpc', 'cpm'].includes(bidType)) {
    throw new TypeError('Hình thức đấu thầu không hợp lệ');
  }
  if (dailyBudget != null && (!Number.isFinite(dailyBudget) || dailyBudget <= 0 || dailyBudget > budget)) {
    throw new TypeError('Ngân sách ngày phải lớn hơn 0 và không vượt tổng ngân sách');
  }
  if (!Number.isFinite(bidAmount) || bidAmount <= 0 || bidAmount > budget) {
    throw new TypeError('Giá thầu không hợp lệ');
  }
  if ((startDate && Number.isNaN(startDate.getTime())) || (endDate && Number.isNaN(endDate.getTime()))) {
    throw new TypeError('Ngày bắt đầu hoặc kết thúc không hợp lệ');
  }
  if (startDate && endDate && endDate < startDate) {
    throw new TypeError('Ngày kết thúc phải sau ngày bắt đầu');
  }
  if (!Number.isInteger(ageMin) || !Number.isInteger(ageMax) ||
      ageMin < 13 || ageMax > 100 || ageMin > ageMax) {
    throw new TypeError('Độ tuổi mục tiêu không hợp lệ');
  }
  if (!['all', 'male', 'female'].includes(gender)) {
    throw new TypeError('Giới tính mục tiêu không hợp lệ');
  }

  return {
    type,
    bidType,
    dailyBudget,
    bidAmount,
    startDate,
    endDate,
    targetAudience: { ageMin, ageMax, gender, locations }
  };
};

// Lấy quảng cáo hệ thống (public - hiển thị cho tất cả user)
router.get('/system', authMiddleware, async (req, res) => {
  try {
    const { position } = req.query;
    const pool = await getConnection();
    const noAds = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT TOP 1 1 AS NoAds
        FROM UserSubscriptions subscription
        INNER JOIN PremiumPlans premiumPlan ON premiumPlan.PlanId = subscription.PlanId
        WHERE subscription.UserId = @userId
          AND subscription.Status = 'active'
          AND subscription.EndDate > GETDATE()
          AND premiumPlan.Features LIKE '%"no_ads"%'
      `);
    if (noAds.recordset[0]) {
      return res.json({ success: true, ads: [] });
    }
    
    // Kiểm tra table tồn tại
    const tableCheck = await pool.request().query(`
      SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'SystemAds'
    `);
    
    if (tableCheck.recordset.length === 0) {
      return res.json({ success: true, ads: [] });
    }
    
    let query = `
      SELECT AdId, Title, Content, ImageUrl, LinkUrl, Position, Priority
      FROM SystemAds 
      WHERE Status = 'active' 
        AND (StartDate IS NULL OR StartDate <= GETDATE())
        AND (EndDate IS NULL OR EndDate >= GETDATE())
    `;
    if (position) query += ` AND Position = @position`;
    query += ' ORDER BY Priority DESC, NEWID()'; // Random theo priority
    
    const request = pool.request();
    if (position) request.input('position', position);
    
    const result = await request.query(query);
    const campaignCandidates = await pool.request()
      .input('viewerId', sql.Int, req.user.userId)
      .query(`
      SELECT TOP 200
        -creative.CreativeId AS AdId,
        creative.Title,
        creative.Description AS Content,
        creative.MediaUrl AS ImageUrl,
        creative.DestinationUrl AS LinkUrl,
        'feed' AS Position,
        0 AS Priority,
        campaign.TargetAudience,
        viewer.DateOfBirth,
        viewer.Gender,
        viewer.Location
      FROM AdCampaigns campaign
      INNER JOIN AdCreatives creative ON creative.CampaignId = campaign.CampaignId
      CROSS JOIN Users viewer
      WHERE campaign.Status = 'active'
        AND viewer.UserId = @viewerId
        AND creative.IsActive = 1
        AND campaign.SpentAmount < campaign.Budget
        AND (campaign.StartDate IS NULL OR campaign.StartDate <= GETDATE())
        AND (campaign.EndDate IS NULL OR campaign.EndDate >= GETDATE())
        AND (
          campaign.DailyBudget IS NULL
          OR ISNULL((
            SELECT stat.Spend
            FROM AdStats stat
            WHERE stat.CampaignId = campaign.CampaignId
              AND stat.[Date] = CAST(GETDATE() AS DATE)
          ), 0) < campaign.DailyBudget
        )
      ORDER BY NEWID()
    `);
    const campaignAds = campaignCandidates.recordset
      .filter((candidate) => matchesTargetAudience(candidate.TargetAudience, candidate))
      .slice(0, 10)
      .map(({
        TargetAudience,
        DateOfBirth,
        Gender,
        Location,
        ...ad
      }) => ad);
    res.json({ success: true, ads: [...result.recordset, ...campaignAds] });
  } catch (error) {
    console.error('Get system ads error:', error);
    res.status(500).json({ success: false, message: 'Không thể tải quảng cáo' });
  }
});

// Ghi nhận view quảng cáo
const recordCampaignEvent = async (pool, creativeId, eventType, userId) => {
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const result = await transaction.request()
      .input('creativeId', sql.Int, creativeId)
      .input('userId', sql.Int, userId)
      .query(`
        SELECT campaign.CampaignId, campaign.Budget, campaign.SpentAmount,
               campaign.DailyBudget, campaign.BidAmount, campaign.BidType,
               campaign.TargetAudience, viewer.DateOfBirth, viewer.Gender,
               viewer.Location,
               ISNULL((
                 SELECT stat.Spend
                 FROM AdStats stat WITH (UPDLOCK, HOLDLOCK)
                 WHERE stat.CampaignId = campaign.CampaignId
                   AND stat.[Date] = CAST(GETDATE() AS DATE)
               ), 0) AS TodaySpend
        FROM AdCreatives creative
        INNER JOIN AdCampaigns campaign WITH (UPDLOCK, HOLDLOCK)
          ON campaign.CampaignId = creative.CampaignId
        CROSS JOIN Users viewer
        WHERE creative.CreativeId = @creativeId
          AND viewer.UserId = @userId
          AND creative.IsActive = 1
          AND campaign.Status = 'active'
          AND campaign.SpentAmount < campaign.Budget
          AND (campaign.StartDate IS NULL OR campaign.StartDate <= GETDATE())
          AND (campaign.EndDate IS NULL OR campaign.EndDate >= GETDATE())
      `);
    const campaign = result.recordset[0];
    if (!campaign || !matchesTargetAudience(campaign.TargetAudience, campaign)) {
      await transaction.rollback();
      return false;
    }
    const duplicate = await transaction.request()
      .input('creativeId', sql.Int, creativeId)
      .input('userId', sql.Int, userId)
      .input('eventType', sql.NVarChar(10), eventType)
      .query(`
        SELECT EventId
        FROM AdEventDedup WITH (UPDLOCK, HOLDLOCK)
        WHERE CreativeId = @creativeId
          AND UserId = @userId
          AND EventType = @eventType
          AND EventDate = CAST(GETDATE() AS DATE)
      `);
    if (duplicate.recordset[0]) {
      await transaction.commit();
      return true;
    }
    const bid = Number(campaign.BidAmount || 0);
    const requestedCost = eventType === 'click' && campaign.BidType === 'cpc'
      ? bid
      : eventType === 'view' && campaign.BidType === 'cpm'
        ? bid / 1000
        : 0;
    const remainingDailyBudget = campaign.DailyBudget == null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, Number(campaign.DailyBudget) - Number(campaign.TodaySpend));
    const cost = Math.max(
      0,
      Math.min(
        requestedCost,
        Number(campaign.Budget) - Number(campaign.SpentAmount),
        remainingDailyBudget
      )
    );
    await transaction.request()
      .input('creativeId', sql.Int, creativeId)
      .input('userId', sql.Int, userId)
      .input('eventType', sql.NVarChar(10), eventType)
      .query(`
        INSERT INTO AdEventDedup (CreativeId, UserId, EventType, EventDate)
        VALUES (@creativeId, @userId, @eventType, CAST(GETDATE() AS DATE))
      `);
    await transaction.request()
      .input('campaignId', sql.Int, campaign.CampaignId)
      .input('cost', sql.Decimal(18, 4), cost)
      .input('impressions', sql.Int, eventType === 'view' ? 1 : 0)
      .input('clicks', sql.Int, eventType === 'click' ? 1 : 0)
      .query(`
        UPDATE AdCampaigns
        SET SpentAmount = SpentAmount + @cost,
            Status = CASE WHEN SpentAmount + @cost >= Budget THEN 'completed' ELSE Status END,
            UpdatedAt = GETDATE()
        WHERE CampaignId = @campaignId;

        MERGE AdStats AS target
        USING (SELECT @campaignId AS CampaignId, CAST(GETDATE() AS DATE) AS [Date]) AS source
          ON target.CampaignId = source.CampaignId AND target.[Date] = source.[Date]
        WHEN MATCHED THEN UPDATE SET
          Impressions = Impressions + @impressions,
          Clicks = Clicks + @clicks,
          Spend = Spend + @cost
        WHEN NOT MATCHED THEN INSERT
          (CampaignId, [Date], Impressions, Clicks, Spend)
        VALUES
          (@campaignId, CAST(GETDATE() AS DATE), @impressions, @clicks, @cost);
      `);
    await transaction.commit();
    return true;
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    throw error;
  }
};

router.post('/system/:id/view', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id === 0) {
      return res.status(400).json({ success: false });
    }
    const pool = await getConnection();
    if (id < 0) {
      const recorded = await recordCampaignEvent(pool, -id, 'view', req.user.userId);
      return res.status(recorded ? 200 : 404).json({ success: recorded });
    }
    const result = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        UPDATE SystemAds
        SET Views = Views + 1
        WHERE AdId = @id
          AND Status = 'active'
          AND (StartDate IS NULL OR StartDate <= GETDATE())
          AND (EndDate IS NULL OR EndDate >= GETDATE())
      `);
    res.status(result.rowsAffected[0] ? 200 : 404).json({ success: result.rowsAffected[0] > 0 });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Ghi nhận click quảng cáo
router.post('/system/:id/click', authMiddleware, createRateLimiter('createReaction'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id === 0) {
      return res.status(400).json({ success: false });
    }
    const pool = await getConnection();
    if (id < 0) {
      const recorded = await recordCampaignEvent(pool, -id, 'click', req.user.userId);
      return res.status(recorded ? 200 : 404).json({ success: recorded });
    }
    const result = await pool.request()
      .input('id', sql.Int, id)
      .query(`
        UPDATE SystemAds
        SET Clicks = Clicks + 1
        WHERE AdId = @id
          AND Status = 'active'
          AND (StartDate IS NULL OR StartDate <= GETDATE())
          AND (EndDate IS NULL OR EndDate >= GETDATE())
      `);
    res.status(result.rowsAffected[0] ? 200 : 404).json({ success: result.rowsAffected[0] > 0 });
  } catch (error) {
    res.status(500).json({ success: false });
  }
});

// Lấy danh sách chiến dịch của user
router.get('/campaigns', async (req, res) => {
  try {
    const { status } = req.query;
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', req.user.userId)
      .input('status', status ? String(status).slice(0, 20) : null)
      .query(`
        SELECT c.*,
          (SELECT COUNT(*) FROM AdCreatives WHERE CampaignId = c.CampaignId) as CreativeCount,
          (SELECT SUM(Impressions) FROM AdStats WHERE CampaignId = c.CampaignId) as TotalImpressions,
          (SELECT SUM(Clicks) FROM AdStats WHERE CampaignId = c.CampaignId) as TotalClicks
        FROM AdCampaigns c
        WHERE c.AdvertiserId = @userId
          AND ((@status IS NULL AND c.Status <> 'cancelled') OR c.Status = @status)
        ORDER BY c.CreatedAt DESC
      `);

    res.json({ success: true, campaigns: result.recordset });
  } catch (error) {
    console.error('Get campaigns error:', error);
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Tạo chiến dịch mới
router.post(
  '/campaigns',
  requireIdempotency('ads.campaign.create'),
  async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 255);
  const budget = Number(req.body.budget);
  if (!name || !Number.isFinite(budget) || budget <= 0) {
    return res.status(400).json({ success: false, message: 'Tên hoặc ngân sách không hợp lệ' });
  }
  let settings;
  try {
    settings = normalizeCampaignSettings(req.body, budget);
  } catch (error) {
    return res.status(400).json({ success: false, message: error.message });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;
    const wallet = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');
    if (!wallet.recordset[0] || wallet.recordset[0].IsLocked || Number(wallet.recordset[0].Balance) < budget) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Số dư không đủ' },
        400
      );
    }

    const result = await transaction.request()
      .input('advertiserId', sql.Int, req.user.userId)
      .input('name', sql.NVarChar(255), name)
      .input('type', sql.NVarChar(50), settings.type)
      .input('budget', sql.Decimal(18, 2), budget)
      .input('dailyBudget', sql.Decimal(18, 2), settings.dailyBudget)
      .input('bidAmount', sql.Decimal(18, 2), settings.bidAmount)
      .input('bidType', sql.NVarChar(20), settings.bidType)
      .input('startDate', sql.DateTime, settings.startDate)
      .input('endDate', sql.DateTime, settings.endDate)
      .input('targetAudience', sql.NVarChar(sql.MAX), JSON.stringify(settings.targetAudience))
      .query(`
        INSERT INTO AdCampaigns (AdvertiserId, Name, Type, Budget, DailyBudget, BidAmount, BidType, StartDate, EndDate, TargetAudience, Status)
        OUTPUT INSERTED.*
        VALUES (@advertiserId, @name, @type, @budget, @dailyBudget, @bidAmount, @bidType, @startDate, @endDate, @targetAudience, 'pending_review')
      `);

    const walletRow = wallet.recordset[0];
    const balanceBefore = Number(walletRow.Balance);
    await transaction.request()
      .input('walletId', sql.Int, walletRow.WalletId)
      .input('budget', sql.Decimal(18, 2), budget)
      .query(`
        UPDATE Wallets
        SET Balance = Balance - @budget,
            TotalSpent = TotalSpent + @budget,
            UpdatedAt = GETDATE()
        WHERE WalletId = @walletId
      `);
    await transaction.request()
      .input('walletId', sql.Int, walletRow.WalletId)
      .input('userId', sql.Int, req.user.userId)
      .input('budget', sql.Decimal(18, 2), budget)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - budget)
      .input('campaignId', sql.Int, result.recordset[0].CampaignId)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          ReferenceType, ReferenceId, Description
        )
        VALUES (
          @walletId, @userId, 'ad_campaign', -@budget, -@budget, @balanceBefore,
          @balanceAfter, 'ad_campaign', @campaignId, N'Tạo chiến dịch quảng cáo'
        )
      `);
    return await commitIdempotentResult(transaction, req, res, {
      success: true, 
      message: 'Đã tạo chiến dịch, chờ admin duyệt',
      campaign: result.recordset[0]
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Create campaign error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý chiến dịch' });
  }
  }
);

// Lấy chi tiết chiến dịch
router.get('/campaigns/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pool = await getConnection();

    const campaign = await pool.request()
      .input('campaignId', id)
      .input('userId', req.user.userId)
      .query(`
        SELECT * FROM AdCampaigns 
        WHERE CampaignId = @campaignId AND AdvertiserId = @userId
      `);

    if (!campaign.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Chiến dịch không tồn tại' });
    }

    // Lấy creatives
    const creatives = await pool.request()
      .input('campaignId', id)
      .query('SELECT * FROM AdCreatives WHERE CampaignId = @campaignId');

    // Lấy stats
    const stats = await pool.request()
      .input('campaignId', id)
      .query(`
        SELECT Date, Impressions, Clicks, Conversions, Spend
        FROM AdStats WHERE CampaignId = @campaignId
        ORDER BY Date DESC
      `);

    res.json({
      success: true,
      campaign: {
        ...campaign.recordset[0],
        TargetAudience: JSON.parse(campaign.recordset[0].TargetAudience || '{}')
      },
      creatives: creatives.recordset,
      stats: stats.recordset
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Cập nhật chiến dịch
router.put(
  '/campaigns/:id',
  requireIdempotency('ads.campaign.update'),
  async (req, res) => {
  const campaignId = Number(req.params.id);
  const budget = Number(req.body.budget);
  if (!Number.isInteger(campaignId) || campaignId <= 0 || !Number.isFinite(budget) || budget <= 0) {
    return res.status(400).json({ success: false, message: 'Chiến dịch hoặc ngân sách không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    const { name } = req.body;
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;

    const campaign = await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT * FROM AdCampaigns WITH (UPDLOCK, HOLDLOCK)
        WHERE CampaignId = @campaignId AND AdvertiserId = @userId
      `);

    if (!campaign.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Chiến dịch không tồn tại' },
        404
      );
    }

    // Chỉ cho sửa khi đang draft hoặc pending
    if (!['draft', 'pending_review', 'rejected'].includes(campaign.recordset[0].Status)) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Không thể sửa chiến dịch đang chạy' },
        400
      );
    }

    const current = campaign.recordset[0];
    let settings;
    try {
      let currentAudience = {};
      try { currentAudience = JSON.parse(current.TargetAudience || '{}'); } catch {}
      settings = normalizeCampaignSettings({
        ...req.body,
        type: current.Type,
        bidType: current.BidType,
        dailyBudget: req.body.dailyBudget ?? current.DailyBudget,
        bidAmount: req.body.bidAmount ?? current.BidAmount,
        startDate: req.body.startDate ?? current.StartDate,
        endDate: req.body.endDate ?? current.EndDate,
        targetAudience: req.body.targetAudience ?? currentAudience
      }, budget);
    } catch (error) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: error.message },
        400
      );
    }
    if (budget < Number(current.SpentAmount)) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Ngân sách không được thấp hơn số tiền đã chi' },
        400
      );
    }
    const difference = budget - Number(current.Budget);
    const walletResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');
    const wallet = walletResult.recordset[0];
    if (!wallet || wallet.IsLocked || (difference > 0 && Number(wallet.Balance) < difference)) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Số dư không đủ để tăng ngân sách' },
        400
      );
    }

    await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .input('name', sql.NVarChar(255), String(name || current.Name).trim().slice(0, 255))
      .input('budget', sql.Decimal(18, 2), budget)
      .input('dailyBudget', sql.Decimal(18, 2), settings.dailyBudget)
      .input('bidAmount', sql.Decimal(18, 2), settings.bidAmount)
      .input('startDate', sql.DateTime, settings.startDate)
      .input('endDate', sql.DateTime, settings.endDate)
      .input('targetAudience', sql.NVarChar(sql.MAX), JSON.stringify(settings.targetAudience))
      .query(`
        UPDATE AdCampaigns SET 
          Name = @name, Budget = @budget, DailyBudget = @dailyBudget,
          BidAmount = @bidAmount, StartDate = @startDate, EndDate = @endDate,
          TargetAudience = @targetAudience, Status = 'pending_review', UpdatedAt = GETDATE()
        WHERE CampaignId = @campaignId
      `);

    if (difference !== 0) {
      const balanceBefore = Number(wallet.Balance);
      await transaction.request()
        .input('walletId', sql.Int, wallet.WalletId)
        .input('difference', sql.Decimal(18, 2), difference)
        .query(`
          UPDATE Wallets
          SET Balance = Balance - @difference,
              TotalSpent = CASE
                WHEN TotalSpent + @difference >= 0 THEN TotalSpent + @difference
                ELSE 0
              END,
              UpdatedAt = GETDATE()
          WHERE WalletId = @walletId
        `);
      await transaction.request()
        .input('walletId', sql.Int, wallet.WalletId)
        .input('userId', sql.Int, req.user.userId)
        .input('amount', sql.Decimal(18, 2), -difference)
        .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
        .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - difference)
        .input('campaignId', sql.Int, campaignId)
        .query(`
          INSERT INTO Transactions (
            WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
            ReferenceType, ReferenceId, Description
          )
          VALUES (
            @walletId, @userId, 'ad_budget_adjustment', @amount, @amount,
            @balanceBefore, @balanceAfter, 'ad_campaign', @campaignId,
            N'Điều chỉnh ngân sách quảng cáo'
          )
        `);
    }
    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: 'Đã cập nhật, chờ admin duyệt lại'
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Update campaign error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý chiến dịch' });
  }
  }
);

// Thêm creative vào chiến dịch
router.post('/campaigns/:id/creatives', async (req, res) => {
  try {
    const { id } = req.params;
    const { type, title, description, mediaUrl, destinationUrl, callToAction } = req.body;
    if (!isSafeHttpUrl(destinationUrl)) {
      return res.status(400).json({ success: false, message: 'URL đích không hợp lệ' });
    }
    const pool = await getConnection();

    // Kiểm tra quyền
    const campaign = await pool.request()
      .input('campaignId', id)
      .input('userId', req.user.userId)
      .query('SELECT * FROM AdCampaigns WHERE CampaignId = @campaignId AND AdvertiserId = @userId');

    if (!campaign.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Chiến dịch không tồn tại' });
    }
    if (!['draft', 'pending_review', 'rejected'].includes(campaign.recordset[0].Status)) {
      return res.status(409).json({
        success: false,
        message: 'Không thể thay đổi nội dung quảng cáo sau khi đã được duyệt'
      });
    }

    const result = await pool.request()
      .input('campaignId', id)
      .input('type', type || 'image')
      .input('title', title)
      .input('description', description)
      .input('mediaUrl', mediaUrl)
      .input('destinationUrl', destinationUrl)
      .input('callToAction', callToAction || 'learn_more')
      .query(`
        INSERT INTO AdCreatives (CampaignId, Type, Title, Description, MediaUrl, DestinationUrl, CallToAction)
        OUTPUT INSERTED.*
        VALUES (@campaignId, @type, @title, @description, @mediaUrl, @destinationUrl, @callToAction)
      `);

    res.json({ success: true, creative: result.recordset[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xóa creative
router.delete('/creatives/:creativeId', async (req, res) => {
  try {
    const { creativeId } = req.params;
    const pool = await getConnection();

    // Kiểm tra quyền
    const creative = await pool.request()
      .input('creativeId', creativeId)
      .input('userId', req.user.userId)
      .query(`
        SELECT c.*, a.Status AS CampaignStatus FROM AdCreatives c
        INNER JOIN AdCampaigns a ON c.CampaignId = a.CampaignId
        WHERE c.CreativeId = @creativeId AND a.AdvertiserId = @userId
      `);

    if (!creative.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Creative không tồn tại' });
    }
    if (!['draft', 'pending_review', 'rejected'].includes(creative.recordset[0].CampaignStatus)) {
      return res.status(409).json({
        success: false,
        message: 'Không thể thay đổi nội dung quảng cáo sau khi đã được duyệt'
      });
    }

    await pool.request()
      .input('creativeId', creativeId)
      .query('DELETE FROM AdCreatives WHERE CreativeId = @creativeId');

    res.json({ success: true, message: 'Đã xóa' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Tạm dừng/Tiếp tục chiến dịch
router.post('/campaigns/:id/toggle', async (req, res) => {
  try {
    const { id } = req.params;
    const pool = await getConnection();

    const campaign = await pool.request()
      .input('campaignId', id)
      .input('userId', req.user.userId)
      .query('SELECT * FROM AdCampaigns WHERE CampaignId = @campaignId AND AdvertiserId = @userId');

    if (!campaign.recordset[0]) {
      return res.status(404).json({ success: false, message: 'Chiến dịch không tồn tại' });
    }

    const c = campaign.recordset[0];
    let newStatus;

    if (c.Status === 'active') {
      newStatus = 'paused';
    } else if (c.Status === 'paused') {
      newStatus = 'active';
    } else {
      return res.status(400).json({ success: false, message: 'Không thể thay đổi trạng thái này' });
    }

    await pool.request()
      .input('campaignId', id)
      .input('status', newStatus)
      .query('UPDATE AdCampaigns SET Status = @status, UpdatedAt = GETDATE() WHERE CampaignId = @campaignId');

    res.json({ success: true, message: newStatus === 'active' ? 'Đã tiếp tục' : 'Đã tạm dừng', status: newStatus });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Xóa chiến dịch
router.delete(
  '/campaigns/:id',
  requireIdempotency('ads.campaign.cancel'),
  async (req, res) => {
  const campaignId = Number(req.params.id);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return res.status(400).json({ success: false, message: 'Mã chiến dịch không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;
    const campaign = await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT * FROM AdCampaigns WITH (UPDLOCK, HOLDLOCK)
        WHERE CampaignId = @campaignId AND AdvertiserId = @userId
          AND Status <> 'cancelled'
      `);

    if (!campaign.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Chiến dịch không tồn tại' },
        404
      );
    }

    const c = campaign.recordset[0];
    const refund = Math.max(0, Number(c.Budget) - Number(c.SpentAmount));
    const walletResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');
    const wallet = walletResult.recordset[0];
    if (!wallet) throw new Error('Ví không tồn tại');

    if (refund > 0) {
      await transaction.request()
        .input('walletId', sql.Int, wallet.WalletId)
        .input('refund', sql.Decimal(18, 2), refund)
        .query(`
          UPDATE Wallets
          SET Balance = Balance + @refund,
              TotalSpent = CASE WHEN TotalSpent >= @refund THEN TotalSpent - @refund ELSE 0 END,
              UpdatedAt = GETDATE()
          WHERE WalletId = @walletId
        `);
      await transaction.request()
        .input('walletId', sql.Int, wallet.WalletId)
        .input('userId', sql.Int, req.user.userId)
        .input('refund', sql.Decimal(18, 2), refund)
        .input('balanceBefore', sql.Decimal(18, 2), Number(wallet.Balance))
        .input('balanceAfter', sql.Decimal(18, 2), Number(wallet.Balance) + refund)
        .input('campaignId', sql.Int, campaignId)
        .query(`
          INSERT INTO Transactions (
            WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
            ReferenceType, ReferenceId, Description
          )
          VALUES (
            @walletId, @userId, 'ad_refund', @refund, @refund, @balanceBefore,
            @balanceAfter, 'ad_campaign', @campaignId, N'Hoàn ngân sách quảng cáo'
          )
        `);
    }

    await transaction.request()
      .input('campaignId', sql.Int, campaignId)
      .query(`
        UPDATE AdCampaigns
        SET Status = 'cancelled', UpdatedAt = GETDATE()
        WHERE CampaignId = @campaignId
      `);

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: `Đã xóa chiến dịch, hoàn ${refund} coin`
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Delete campaign error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý chiến dịch' });
  }
  }
);

// Thống kê tổng quan
router.get('/stats', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();

    const result = await pool.request()
      .input('userId', req.user.userId)
      .query(`
        SELECT 
          COUNT(*) as TotalCampaigns,
          SUM(CASE WHEN Status = 'active' THEN 1 ELSE 0 END) as ActiveCampaigns,
          SUM(Budget) as TotalBudget,
          SUM(SpentAmount) as TotalSpent,
          (SELECT SUM(Impressions) FROM AdStats s INNER JOIN AdCampaigns c ON s.CampaignId = c.CampaignId WHERE c.AdvertiserId = @userId) as TotalImpressions,
          (SELECT SUM(Clicks) FROM AdStats s INNER JOIN AdCampaigns c ON s.CampaignId = c.CampaignId WHERE c.AdvertiserId = @userId) as TotalClicks
        FROM AdCampaigns
        WHERE AdvertiserId = @userId
      `);

    res.json({ success: true, stats: result.recordset[0] });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
