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

router.use(authMiddleware);
router.use(createMutationRateLimiter('financial'));
router.use(requireIdempotency('boost'));

// Boost bài viết
router.post('/:postId', async (req, res) => {
  const postId = Number(req.params.postId);
  const budget = Number(req.body.budget);
  const duration = Number(req.body.duration);
  if (!Number.isInteger(postId) || postId <= 0 || !Number.isFinite(budget) || budget <= 0 ||
      !Number.isInteger(duration) || duration < 1 || duration > 720) {
    return res.status(400).json({ success: false, message: 'Ngân sách hoặc thời lượng không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;
    const post = await transaction.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT PostId
        FROM Posts WITH (UPDLOCK, HOLDLOCK)
        WHERE PostId = @postId
          AND UserId = @userId
          AND IsDeleted = 0
          AND Privacy = 'public'
      `);

    if (!post.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        {
          success: false,
          message: 'Chỉ có thể boost bài viết công khai thuộc sở hữu của bạn'
        },
        404
      );
    }

    const activeBoost = await transaction.request()
      .input('postId', sql.Int, postId)
      .query(`
        SELECT TOP 1 BoostId
        FROM BoostedPosts WITH (UPDLOCK, HOLDLOCK)
        WHERE PostId = @postId AND Status = 'active' AND EndTime > GETDATE()
      `);
    if (activeBoost.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        {
          success: false,
          message: 'Bài viết đang có một boost còn hiệu lực'
        },
        409
      );
    }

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

    const w = wallet.recordset[0];
    const endTime = new Date(Date.now() + duration * 60 * 60 * 1000);
    
    const result = await transaction.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .input('budget', sql.Decimal(18, 2), budget)
      .input('duration', sql.Int, duration)
      .input('endTime', sql.DateTime, endTime)
      .query(`
        INSERT INTO BoostedPosts (PostId, UserId, Budget, Duration, EndTime)
        OUTPUT INSERTED.*
        VALUES (@postId, @userId, @budget, @duration, @endTime)
      `);

    const balanceBefore = Number(w.Balance);
    await transaction.request()
      .input('walletId', sql.Int, w.WalletId)
      .input('amount', sql.Decimal(18, 2), budget)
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
      .input('amount', sql.Decimal(18, 2), budget)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - budget)
      .input('boostId', sql.Int, result.recordset[0].BoostId)
      .input('desc', sql.NVarChar(500), `Boost bài viết #${postId} trong ${duration}h`)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          ReferenceType, ReferenceId, Description
        )
        VALUES (
          @walletId, @userId, 'boost', -@amount, -@amount, @balanceBefore,
          @balanceAfter, 'boost', @boostId, @desc
        )
      `);

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: `Đã boost bài viết trong ${duration} giờ`,
      boost: result.recordset[0]
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Boost error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' });
  }
});

// Kiểm tra trạng thái boost của bài viết
router.get('/:postId/status', async (req, res) => {
  try {
    const postId = Number(req.params.postId);
    if (!Number.isInteger(postId) || postId <= 0) {
      return res.status(400).json({ success: false, message: 'Mã bài viết không hợp lệ' });
    }
    const pool = await getConnection();

    const result = await pool.request()
      .input('postId', sql.Int, postId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT * FROM BoostedPosts 
        WHERE PostId = @postId
          AND UserId = @userId
          AND Status = 'active'
          AND EndTime > GETDATE()
        ORDER BY CreatedAt DESC
      `);

    res.json({
      success: true,
      isBoosted: result.recordset.length > 0,
      boost: result.recordset[0] || null
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Lịch sử boost
router.get('/history', async (req, res) => {
  try {
    const pool = await getConnection();
    const result = await pool.request()
      .input('userId', req.user.userId)
      .query(`
        SELECT b.*, p.Content as PostContent
        FROM BoostedPosts b
        INNER JOIN Posts p ON b.PostId = p.PostId
        WHERE b.UserId = @userId
        ORDER BY b.CreatedAt DESC
      `);

    res.json({ success: true, boosts: result.recordset });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Lỗi server' });
  }
});

// Hủy boost
router.delete('/:boostId', async (req, res) => {
  const boostId = Number(req.params.boostId);
  if (!Number.isInteger(boostId) || boostId <= 0) {
    return res.status(400).json({ success: false, message: 'Mã boost không hợp lệ' });
  }
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    if (await replayIdempotencyIfKnown(transaction, req, res)) return;
    const boost = await transaction.request()
      .input('boostId', sql.Int, boostId)
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT * FROM BoostedPosts WITH (UPDLOCK, HOLDLOCK)
        WHERE BoostId = @boostId AND UserId = @userId AND Status = 'active'
      `);

    if (!boost.recordset[0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Boost không tồn tại' },
        404
      );
    }

    const b = boost.recordset[0];
    const elapsed = (Date.now() - new Date(b.StartTime).getTime()) / (1000 * 60 * 60);
    const remaining = Math.max(0, b.Duration - elapsed);
    const refundableBudget = Math.max(0, Number(b.Budget) - Number(b.SpentAmount || 0));
    const refund = Math.round(
      Math.min(refundableBudget, (remaining / b.Duration) * Number(b.Budget)) * 100
    ) / 100;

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
        .input('boostId', sql.Int, boostId)
        .query(`
          INSERT INTO Transactions (
            WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
            ReferenceType, ReferenceId, Description
          )
          VALUES (
            @walletId, @userId, 'boost_refund', @refund, @refund, @balanceBefore,
            @balanceAfter, 'boost', @boostId, N'Hoàn tiền boost'
          )
        `);
    }

    await transaction.request()
      .input('boostId', sql.Int, boostId)
      .query('UPDATE BoostedPosts SET Status = \'cancelled\' WHERE BoostId = @boostId');

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: `Đã hủy boost, hoàn ${refund} coin`
    });
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    console.error('Cancel boost error:', error);
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' });
  }
});

module.exports = router;
