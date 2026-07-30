const express = require('express')
const { getConnection, sql } = require('../config/database')
const { getEnv } = require('../config/env')
const authMiddleware = require('../middleware/auth')
const {
  commitIdempotentResult,
  replayIdempotencyIfKnown,
  requireIdempotency,
} = require('../middleware/idempotency')
const { createMutationRateLimiter } = require('../middleware/rateLimit')
const {
  ENCRYPTED_PREFIX,
  decryptFinancialData,
  encryptFinancialData,
  maskBankAccount
} = require('../../../common/financialData')

const readablePayoutField = (value, key, fallback) => (
  String(value || '').startsWith(ENCRYPTED_PREFIX) && !key
    ? fallback
    : decryptFinancialData(value, key)
)

const router = express.Router()
router.use(authMiddleware)
router.use(createMutationRateLimiter('financial'))

const asPositiveMoney = (value) => {
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null
}

const asPositiveInt = (value, fallback) => {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

async function ensureWallet(request, userId) {
  await request
    .input('ensureUserId', sql.Int, userId)
    .query(`
      IF NOT EXISTS (SELECT 1 FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @ensureUserId)
        INSERT INTO Wallets (UserId) VALUES (@ensureUserId)
    `)
}

router.get('/', async (req, res) => {
  try {
    const env = getEnv()
    const pool = await getConnection()
    await ensureWallet(pool.request(), req.user.userId)
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT WalletId, UserId, Balance, PendingBalance, TotalEarned, TotalSpent,
               Currency, IsLocked, LockedReason, CreatedAt, UpdatedAt
        FROM Wallets
        WHERE UserId = @userId
      `)
    res.json({
      success: true,
      wallet: result.recordset[0],
      capabilities: {
        demoDeposits: !env.isProduction && env.allowDemoPayments,
        payouts: env.financial.payoutsEnabled
      }
    })
  } catch (error) {
    console.error('Get wallet error:', error)
    res.status(500).json({ success: false, message: 'Lỗi máy chủ' })
  }
})

router.get('/transactions', async (req, res) => {
  try {
    const page = asPositiveInt(req.query.page, 1)
    const limit = Math.min(asPositiveInt(req.query.limit, 20), 100)
    const offset = (page - 1) * limit
    const type = typeof req.query.type === 'string' && req.query.type.trim()
      ? req.query.type.trim().slice(0, 50)
      : null
    const pool = await getConnection()
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .input('type', sql.NVarChar(50), type)
      .input('offset', sql.Int, offset)
      .input('limit', sql.Int, limit)
      .query(`
        SELECT t.*, w.Balance AS CurrentBalance
        FROM Transactions t
        INNER JOIN Wallets w ON t.WalletId = w.WalletId
        WHERE t.UserId = @userId AND (@type IS NULL OR t.Type = @type)
        ORDER BY t.CreatedAt DESC, t.TransactionId DESC
        OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY
      `)
    res.json({ success: true, page, limit, transactions: result.recordset })
  } catch (error) {
    console.error('Get transactions error:', error)
    res.status(500).json({ success: false, message: 'Lỗi máy chủ' })
  }
})

// Chế độ nạp thử chỉ dùng trong local/dev. Production phải xác nhận qua webhook
// của cổng thanh toán trước khi ghi có.
router.post('/deposit', requireIdempotency('wallet.deposit'), async (req, res) => {
  const env = getEnv()
  if (env.isProduction || !env.allowDemoPayments) {
    return res.status(503).json({
      success: false,
      message: 'Cổng thanh toán chưa được cấu hình. Không thể tự ghi có số dư.'
    })
  }

  const amountVnd = asPositiveMoney(req.body.amount)
  if (!amountVnd || amountVnd < 10000 || amountVnd > 100000000) {
    return res.status(400).json({ success: false, message: 'Số tiền phải từ 10.000đ đến 100.000.000đ' })
  }

  const paymentMethod = String(req.body.paymentMethod || 'demo').trim().slice(0, 50)
  const coinAmount = Math.floor(amountVnd / 1000)
  const pool = await getConnection()
  const transaction = new sql.Transaction(pool)

  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    if (await replayIdempotencyIfKnown(transaction, req, res)) return
    await ensureWallet(transaction.request(), req.user.userId)
    const walletResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId')
    const wallet = walletResult.recordset[0]
    if (wallet.IsLocked) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Ví đang bị khóa' },
        423
      )
    }

    const balanceBefore = Number(wallet.Balance)
    const balanceAfter = balanceBefore + coinAmount
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('coinAmount', sql.Decimal(18, 2), coinAmount)
      .query(`
        UPDATE Wallets
        SET Balance = Balance + @coinAmount, UpdatedAt = GETDATE()
        WHERE WalletId = @walletId
      `)
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('userId', sql.Int, req.user.userId)
      .input('amount', sql.Decimal(18, 2), coinAmount)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceAfter)
      .input('paymentMethod', sql.NVarChar(50), paymentMethod)
      .input('description', sql.NVarChar(500), `Nạp thử ${coinAmount} coin từ ${amountVnd.toLocaleString('vi-VN')}đ`)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          PaymentMethod, Description, Metadata
        )
        VALUES (
          @walletId, @userId, 'deposit', @amount, @amount, @balanceBefore, @balanceAfter,
          @paymentMethod, @description, N'{"mode":"demo"}'
        )
      `)

    const responseBody = {
      success: true,
      demo: true,
      message: `Đã nạp thử ${coinAmount} coin`,
      newBalance: balanceAfter
    }
    return await commitIdempotentResult(transaction, req, res, responseBody)
  } catch (error) {
    if (transaction._aborted !== true) {
      try { await transaction.rollback() } catch {}
    }
    console.error('Deposit error:', error)
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' })
  }
})

router.post('/gift', requireIdempotency('wallet.gift'), async (req, res) => {
  const receiverId = Number(req.body.receiverId)
  const giftId = Number(req.body.giftId)
  const quantity = asPositiveInt(req.body.quantity, 1)
  const postId = req.body.postId ? Number(req.body.postId) : null
  const message = typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 255) : null
  const senderId = req.user.userId

  if (!Number.isInteger(receiverId) || receiverId <= 0 || receiverId === senderId ||
      !Number.isInteger(giftId) || giftId <= 0 || quantity > 100) {
    return res.status(400).json({ success: false, message: 'Thông tin tặng quà không hợp lệ' })
  }

  const pool = await getConnection()
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    if (await replayIdempotencyIfKnown(transaction, req, res)) return
    const giftResult = await transaction.request()
      .input('giftId', sql.Int, giftId)
      .input('receiverId', sql.Int, receiverId)
      .query(`
        SELECT GiftId, Name, Price FROM GiftItems WHERE GiftId = @giftId AND IsActive = 1;
        SELECT UserId FROM Users WHERE UserId = @receiverId AND IsActive = 1;
      `)
    if (!giftResult.recordsets[0][0] || !giftResult.recordsets[1][0]) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Quà hoặc người nhận không tồn tại' },
        400
      )
    }

    for (const walletUserId of [senderId, receiverId].sort((a, b) => a - b)) {
      await ensureWallet(transaction.request(), walletUserId)
    }
    const wallets = await transaction.request()
      .input('senderId', sql.Int, senderId)
      .input('receiverId', sql.Int, receiverId)
      .query(`
        SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK)
        WHERE UserId IN (@senderId, @receiverId)
        ORDER BY UserId
      `)
    const senderWallet = wallets.recordset.find((wallet) => wallet.UserId === senderId)
    const receiverWallet = wallets.recordset.find((wallet) => wallet.UserId === receiverId)
    const gift = giftResult.recordsets[0][0]
    const totalAmount = Number(gift.Price) * quantity
    const platformFee = Math.round(totalAmount * 0.3 * 100) / 100
    const receiverAmount = totalAmount - platformFee

    if (senderWallet.IsLocked || receiverWallet.IsLocked) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Một trong hai ví đang bị khóa' },
        423
      )
    }
    if (Number(senderWallet.Balance) < totalAmount) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Số dư không đủ' },
        400
      )
    }

    const senderBefore = Number(senderWallet.Balance)
    const receiverBefore = Number(receiverWallet.Balance)
    await transaction.request()
      .input('senderWalletId', sql.Int, senderWallet.WalletId)
      .input('receiverWalletId', sql.Int, receiverWallet.WalletId)
      .input('totalAmount', sql.Decimal(18, 2), totalAmount)
      .input('receiverAmount', sql.Decimal(18, 2), receiverAmount)
      .query(`
        UPDATE Wallets
        SET Balance = Balance - @totalAmount,
            TotalSpent = TotalSpent + @totalAmount,
            UpdatedAt = GETDATE()
        WHERE WalletId = @senderWalletId;
        UPDATE Wallets
        SET Balance = Balance + @receiverAmount,
            TotalEarned = TotalEarned + @receiverAmount,
            UpdatedAt = GETDATE()
        WHERE WalletId = @receiverWalletId;
      `)
    const giftTransaction = await transaction.request()
      .input('senderId', sql.Int, senderId)
      .input('receiverId', sql.Int, receiverId)
      .input('giftId', sql.Int, giftId)
      .input('quantity', sql.Int, quantity)
      .input('totalAmount', sql.Decimal(18, 2), totalAmount)
      .input('platformFee', sql.Decimal(18, 2), platformFee)
      .input('receiverAmount', sql.Decimal(18, 2), receiverAmount)
      .input('postId', sql.Int, Number.isInteger(postId) ? postId : null)
      .input('message', sql.NVarChar(255), message)
      .query(`
        INSERT INTO GiftTransactions (
          SenderId, ReceiverId, GiftId, Quantity, TotalAmount, PlatformFee,
          ReceiverAmount, PostId, Message
        )
        OUTPUT INSERTED.GiftTransactionId
        VALUES (
          @senderId, @receiverId, @giftId, @quantity, @totalAmount, @platformFee,
          @receiverAmount, @postId, @message
        )
      `)
    const referenceId = giftTransaction.recordset[0].GiftTransactionId
    await transaction.request()
      .input('senderWalletId', sql.Int, senderWallet.WalletId)
      .input('receiverWalletId', sql.Int, receiverWallet.WalletId)
      .input('senderId', sql.Int, senderId)
      .input('receiverId', sql.Int, receiverId)
      .input('totalAmount', sql.Decimal(18, 2), totalAmount)
      .input('receiverAmount', sql.Decimal(18, 2), receiverAmount)
      .input('platformFee', sql.Decimal(18, 2), platformFee)
      .input('senderBefore', sql.Decimal(18, 2), senderBefore)
      .input('senderAfter', sql.Decimal(18, 2), senderBefore - totalAmount)
      .input('receiverBefore', sql.Decimal(18, 2), receiverBefore)
      .input('receiverAfter', sql.Decimal(18, 2), receiverBefore + receiverAmount)
      .input('referenceId', sql.Int, referenceId)
      .input('sentDescription', sql.NVarChar(500), `Tặng ${quantity} ${gift.Name}`)
      .input('receivedDescription', sql.NVarChar(500), `Nhận ${quantity} ${gift.Name}`)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          ReferenceType, ReferenceId, Description
        ) VALUES (
          @senderWalletId, @senderId, 'gift_sent', -@totalAmount, -@totalAmount,
          @senderBefore, @senderAfter, 'gift', @referenceId, @sentDescription
        );
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, Fee, NetAmount, BalanceBefore, BalanceAfter,
          ReferenceType, ReferenceId, Description
        ) VALUES (
          @receiverWalletId, @receiverId, 'gift_received', @totalAmount, @platformFee,
          @receiverAmount, @receiverBefore, @receiverAfter, 'gift', @referenceId,
          @receivedDescription
        );
      `)

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      message: `Đã tặng ${quantity} ${gift.Name}`,
      gift
    })
  } catch (error) {
    if (transaction._aborted !== true) {
      try { await transaction.rollback() } catch {}
    }
    console.error('Gift error:', error)
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' })
  }
})

router.get('/gifts', async (req, res) => {
  try {
    const pool = await getConnection()
    const result = await pool.request().query(`
      SELECT GiftId, Name, Icon, Animation, Price, Category
      FROM GiftItems WHERE IsActive = 1 ORDER BY SortOrder, Price
    `)
    res.json({ success: true, gifts: result.recordset })
  } catch (error) {
    console.error('Get gifts error:', error)
    res.status(500).json({ success: false, message: 'Lỗi máy chủ' })
  }
})

router.post('/payout', requireIdempotency('wallet.payout'), async (req, res) => {
  const env = getEnv()
  if (!env.financial.payoutsEnabled) {
    return res.status(503).json({
      success: false,
      message: 'Chức năng rút tiền chưa được cấu hình an toàn'
    })
  }
  const amount = asPositiveMoney(req.body.amount)
  const bankName = String(req.body.bankName || '').trim().slice(0, 100)
  const bankAccount = String(req.body.bankAccount || '').trim().slice(0, 50)
  const accountHolder = String(req.body.accountHolder || '').trim().slice(0, 100)
  if (!amount || amount < 100 || !bankName || !bankAccount || !accountHolder) {
    return res.status(400).json({ success: false, message: 'Thông tin rút tiền không hợp lệ' })
  }
  const encryptedBankName = encryptFinancialData(bankName, env.financial.dataKey)
  const encryptedBankAccount = encryptFinancialData(bankAccount, env.financial.dataKey)
  const encryptedAccountHolder = encryptFinancialData(accountHolder, env.financial.dataKey)

  const pool = await getConnection()
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    if (await replayIdempotencyIfKnown(transaction, req, res)) return
    await ensureWallet(transaction.request(), req.user.userId)
    const walletResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .query('SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK) WHERE UserId = @userId')
    const wallet = walletResult.recordset[0]
    if (wallet.IsLocked) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Ví đang bị khóa' },
        423
      )
    }
    if (Number(wallet.Balance) < amount) {
      return await commitIdempotentResult(
        transaction,
        req,
        res,
        { success: false, message: 'Số dư không đủ' },
        400
      )
    }

    const fee = Math.round(amount * 0.05 * 100) / 100
    const netAmount = amount - fee
    const balanceBefore = Number(wallet.Balance)
    const payoutResult = await transaction.request()
      .input('userId', sql.Int, req.user.userId)
      .input('walletId', sql.Int, wallet.WalletId)
      .input('amount', sql.Decimal(18, 2), amount)
      .input('fee', sql.Decimal(18, 2), fee)
      .input('netAmount', sql.Decimal(18, 2), netAmount)
      .input('bankName', sql.NVarChar(512), encryptedBankName)
      .input('bankAccount', sql.NVarChar(512), encryptedBankAccount)
      .input('accountHolder', sql.NVarChar(512), encryptedAccountHolder)
      .query(`
        INSERT INTO PayoutRequests (
          UserId, WalletId, Amount, Fee, NetAmount, BankName, BankAccount, AccountHolder
        )
        OUTPUT INSERTED.PayoutId
        VALUES (
          @userId, @walletId, @amount, @fee, @netAmount, @bankName, @bankAccount, @accountHolder
        )
      `)
    const payoutId = payoutResult.recordset[0].PayoutId
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('amount', sql.Decimal(18, 2), amount)
      .query(`
        UPDATE Wallets
        SET Balance = Balance - @amount,
            PendingBalance = PendingBalance + @amount,
            UpdatedAt = GETDATE()
        WHERE WalletId = @walletId
      `)
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('userId', sql.Int, req.user.userId)
      .input('amount', sql.Decimal(18, 2), amount)
      .input('fee', sql.Decimal(18, 2), fee)
      .input('netAmount', sql.Decimal(18, 2), netAmount)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - amount)
      .input('payoutId', sql.Int, payoutId)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, Fee, NetAmount, BalanceBefore, BalanceAfter,
          Status, ReferenceType, ReferenceId, Description
        )
        VALUES (
          @walletId, @userId, 'payout', -@amount, @fee, @netAmount,
          @balanceBefore, @balanceAfter, 'pending', 'payout', @payoutId,
          N'Yêu cầu rút tiền'
        )
      `)

    return await commitIdempotentResult(transaction, req, res, {
      success: true,
      payoutId,
      message: 'Yêu cầu rút tiền đã được gửi, chờ quản trị viên duyệt',
      netAmount
    })
  } catch (error) {
    if (transaction._aborted !== true) {
      try { await transaction.rollback() } catch {}
    }
    console.error('Payout error:', error)
    res.status(500).json({ success: false, message: 'Không thể xử lý giao dịch' })
  }
})

router.get('/payouts', async (req, res) => {
  try {
    const env = getEnv()
    const pool = await getConnection()
    const result = await pool.request()
      .input('userId', sql.Int, req.user.userId)
      .query(`
        SELECT PayoutId, Amount, Fee, NetAmount, BankName, BankAccount, AccountHolder,
               Status, ReviewedAt, ProcessedAt, RejectReason, CreatedAt
        FROM PayoutRequests
        WHERE UserId = @userId
        ORDER BY CreatedAt DESC
      `)
    const payouts = result.recordset.map((payout) => {
      const bankAccount = readablePayoutField(
        payout.BankAccount,
        env.financial.dataKey,
        ''
      )
      return {
        ...payout,
        BankName: readablePayoutField(
          payout.BankName,
          env.financial.dataKey,
          'Đã bảo vệ'
        ),
        BankAccount: bankAccount ? maskBankAccount(bankAccount) : '••••',
        AccountHolder: readablePayoutField(
          payout.AccountHolder,
          env.financial.dataKey,
          'Đã bảo vệ'
        )
      }
    })
    res.json({ success: true, payouts })
  } catch (error) {
    console.error('Get payouts error:', error)
    res.status(500).json({ success: false, message: 'Lỗi máy chủ' })
  }
})

module.exports = router
