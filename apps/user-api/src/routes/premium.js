const express = require('express');
const router = express.Router();
const { getConnection, sql } = require('../config/database');
const authMiddleware = require('../middleware/auth');
const {
  commitIdempotentResult,
  replayIdempotencyIfKnown,
  requireIdempotency
} = require('../middleware/idempotency');
const { createMutationRateLimiter } = require('../middleware/rateLimit');
const financialLimiter = createMutationRateLimiter('financial');
router.use(
  '/subscribe',
  authMiddleware,
  financialLimiter,
  requireIdempotency('premium.subscribe')
);
router.use('/cancel-auto-renew', authMiddleware, financialLimiter);
const parseFeatures = (value) => {
  try {
    const features = JSON.parse(value || '[]');
    return Array.isArray(features) ? features : [];
  } catch {
    return [];
  }
};

// Lấy danh sách gói premium
router.get('/plans', async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request().query(`
      SELECT * FROM PremiumPlans WHERE IsActive = 1 ORDER BY Price
    `);
    
    const plans = result.recordset.map(p => ({
      ...p,
      Features: parseFeatures(p.Features)
    }));

    res.json({ success: true, plans });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Kiểm tra trạng thái premium của user
router.get('/status', authMiddleware, async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', req.user.userId)
      .query(`
        SELECT s.*, p.Name as PlanName, p.Features
        FROM UserSubscriptions s
        INNER JOIN PremiumPlans p ON s.PlanId = p.PlanId
        WHERE s.UserId = @userId AND s.Status = 'active' AND s.EndDate > GETDATE()
        ORDER BY s.EndDate DESC
      `);

    if (result.recordset[0]) {
      const sub = result.recordset[0];
      res.json({
        success: true,
        isPremium: true,
        subscription: {
          ...sub,
          Features: parseFeatures(sub.Features),
          daysRemaining: Math.ceil((new Date(sub.EndDate) - new Date()) / (1000 * 60 * 60 * 24))
        }
      });
    } else {
      res.json({ success: true, isPremium: false });
    }
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Đăng ký premium (dùng coin)
router.post('/subscribe', async (req, res) => {
  const planId = Number(req.body.planId);
  const autoRenew = req.body.autoRenew === true;
  if (!Number.isInteger(planId) || planId <= 0) {
    return res.status(400).json({ success: false, message: 'Gói không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;
    const plan = await transaction.request()
      .input('planId', sql.Int, planId)
      .query('SELECT * FROM PremiumPlans WHERE PlanId = @planId AND IsActive = 1');

    if (!plan.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Gói không tồn tại' },
        400
      );
    }

    const p = plan.recordset[0];
    const coinPrice = Math.ceil(p.Price / 1000); // Quy đổi VND -> Coin

    const wallet = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId');

    if (!wallet.recordset[0] || wallet.recordset[0].IsLocked || Number(wallet.recordset[0].Balance) < coinPrice) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Số dư không đủ' },
        400
      );
    }

    const w = wallet.recordset[0];
    const currentSubscription = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT TOP 1 EndDate
        FROM UserSubscriptions WITH (UPDLOCK, HOLDLOCK)
        WHERE UserId = @userId AND Status = 'active' AND EndDate > GETDATE()
        ORDER BY EndDate DESC
      `);
    const now = new Date();
    const currentEndDate = currentSubscription.recordset[0]?.EndDate
      ? new Date(currentSubscription.recordset[0].EndDate)
      : null;
    const extensionBase = currentEndDate && currentEndDate > now ? currentEndDate : now;
    const endDate = new Date(extensionBase.getTime() + p.Duration * 24 * 60 * 60 * 1000);

    await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        UPDATE UserSubscriptions
        SET Status = 'replaced', AutoRenew = 0
        WHERE UserId = @userId AND Status = 'active'
      `);

    const subscription = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .input('planId', sql.Int, planId)
      .input('startDate', sql.DateTime, now)
      .input('endDate', sql.DateTime, endDate)
      .input('autoRenew', sql.Bit, autoRenew)
      .query(`
        INSERT INTO UserSubscriptions (
          UserId, PlanId, StartDate, EndDate, AutoRenew, PaymentMethod,
          LastPaymentDate, NextPaymentDate
        )
        OUTPUT INSERTED.SubscriptionId
        VALUES (@userId, @planId, @startDate, @endDate, @autoRenew, 'wallet', GETDATE(), @endDate)
      `);

    const balanceBefore = Number(w.Balance);
    await transaction.request()
      .input('walletId', sql.Int, w.WalletId)
      .input('amount', sql.Decimal(18, 2), coinPrice)
      .query(`
        UPDATE Wallets
        SET Balance = Balance - @amount,
            TotalSpent = TotalSpent + @amount,
            UpdatedAt = GETDATE()
        WHERE WalletId = @walletId
      `);
    await transaction.request()
      .input('walletId', sql.Int, w.WalletId)
      .input('userId', sql.Int, req.user.userId)
      .input('amount', sql.Decimal(18, 2), coinPrice)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - coinPrice)
      .input('referenceId', sql.Int, subscription.recordset[0].SubscriptionId)
      .input('desc', sql.NVarChar(500), `Đăng ký ${p.Name}`)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          Description, ReferenceType, ReferenceId
        )
        VALUES (
          @walletId, @userId, 'premium', -@amount, -@amount, @balanceBefore,
          @balanceAfter, @desc, 'subscription', @referenceId
        )
      `);

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: `Đã đăng ký ${p.Name} thành công!`,
      endDate
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Subscribe error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' });
  }
});

// Hủy tự động gia hạn
router.post('/cancel-auto-renew', async (req, res) => {
  try {
    const pool = await getConnection();
    await pool.request()
      .input('userId', req.user.userId)
      .query(`
        UPDATE UserSubscriptions SET AutoRenew = 0 
        WHERE UserId = @userId AND Status = 'active'
      `);
    res.json({ success: true, message: 'Đã hủy tự động gia hạn' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

module.exports = router;
