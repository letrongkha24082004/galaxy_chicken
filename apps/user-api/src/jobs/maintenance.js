const { getConnection, sql } = require('../config/database')
const path = require('path')
const { safeUnlink } = require('../services/uploadSecurity')

const HOUR = 60 * 60 * 1000
const runningJobs = new Set()

async function cleanupExpiredStories() {
  const pool = await getConnection()
  await pool.request().query(`
    UPDATE Stories
    SET IsDeleted = 1
    WHERE ExpiresAt < GETDATE() AND IsDeleted = 0
  `)
}

async function resetStaleOnlineStatus() {
  const pool = await getConnection()
  await pool.request().query(`
    UPDATE Users
    SET IsOnline = 0
    WHERE IsOnline = 1
      AND (LastSeen IS NULL OR LastSeen < DATEADD(HOUR, -2, GETDATE()))
  `)
}

async function liftExpiredTimedBans() {
  const pool = await getConnection()
  await pool.request().query(`
    UPDATE Users WITH (ROWLOCK, READPAST)
    SET IsActive = 1,
        SuspendedUntil = NULL,
        UpdatedAt = GETDATE()
    WHERE IsActive = 0
      AND SuspendedUntil IS NOT NULL
      AND SuspendedUntil <= GETDATE()
  `)
}

async function cleanupExpiredSecurityState() {
  const pool = await getConnection()
  await pool.request().query(`
    DELETE FROM dbo.OtpChallenges WHERE ExpiresAt <= SYSUTCDATETIME();
    DELETE FROM dbo.ApiRateLimits WHERE ResetAt < DATEADD(HOUR, -1, SYSUTCDATETIME());
    DELETE FROM dbo.IdempotencyKeys WHERE ExpiresAt <= SYSUTCDATETIME();
    DELETE FROM dbo.PasswordResets
    WHERE ExpiresAt < DATEADD(DAY, -7, GETDATE()) OR IsUsed = 1;
    DELETE FROM dbo.AdEventDedup
    WHERE CreatedAt < DATEADD(DAY, -35, SYSUTCDATETIME());
    DELETE FROM dbo.VideoViewDedup
    WHERE CreatedAt < DATEADD(DAY, -35, SYSUTCDATETIME());
  `)
}

async function cleanupOrphanedUploads() {
  const pool = await getConnection()
  const removed = await pool.request().query(`
    ;WITH OrphanedMedia AS (
      SELECT TOP (100) media.*
      FROM MediaFiles media WITH (UPDLOCK, READPAST)
      WHERE media.CreatedAt < DATEADD(HOUR, -24, GETDATE())
        AND NOT EXISTS (
          SELECT 1 FROM PostMedia WHERE MediaUrl = media.FileUrl
        )
        AND NOT EXISTS (
          SELECT 1 FROM Stories WHERE MediaUrl = media.FileUrl
        )
        AND NOT EXISTS (
          SELECT 1 FROM MessageMedia WHERE MediaUrl = media.FileUrl
        )
        AND NOT EXISTS (
          SELECT 1 FROM Messages
          WHERE Content = media.FileUrl
            AND MessageType IN ('image', 'video', 'file', 'voice')
        )
        AND NOT EXISTS (
          SELECT 1 FROM Videos WHERE VideoUrl = media.FileUrl
        )
        AND NOT EXISTS (
          SELECT 1 FROM Users
          WHERE Avatar IN (media.FileUrl, media.FileName)
             OR CoverImage IN (media.FileUrl, media.FileName)
        )
        AND NOT EXISTS (
          SELECT 1 FROM AdCreatives WHERE MediaUrl = media.FileUrl
        )
        AND NOT EXISTS (
          SELECT 1 FROM SystemAds WHERE ImageUrl = media.FileUrl
        )
      ORDER BY media.CreatedAt, media.FileId
    )
    DELETE FROM OrphanedMedia
    OUTPUT DELETED.FileUrl;
  `)

  const uploadRoot = path.resolve(__dirname, '../../uploads')
  for (const row of removed.recordset) {
    const relativePath = String(row.FileUrl || '')
      .replace(/^\/uploads\//, '')
      .replace(/\\/g, '/')
    if (!relativePath || relativePath.includes('..')) continue
    const filePath = path.resolve(uploadRoot, relativePath)
    if (!filePath.startsWith(`${uploadRoot}${path.sep}`)) continue
    await safeUnlink(filePath)
  }
  return removed.recordset.length
}

async function synchronizePromotionStatuses() {
  const pool = await getConnection()
  await pool.request().query(`
    UPDATE AdCampaigns
    SET Status = 'active', UpdatedAt = GETDATE()
    WHERE Status = 'approved'
      AND (StartDate IS NULL OR StartDate <= GETDATE())
      AND (EndDate IS NULL OR EndDate >= GETDATE())
      AND SpentAmount < Budget
      AND EXISTS (
        SELECT 1 FROM AdCreatives creative
        WHERE creative.CampaignId = AdCampaigns.CampaignId
          AND creative.IsActive = 1
      );

    UPDATE AdCampaigns
    SET Status = 'completed', UpdatedAt = GETDATE()
    WHERE Status IN ('approved', 'active')
      AND (
        (EndDate IS NOT NULL AND EndDate < GETDATE())
        OR SpentAmount >= Budget
      );

    UPDATE BoostedPosts
    SET Status = 'completed'
    WHERE Status = 'active' AND EndTime <= GETDATE();
  `)
}

const renewSubscription = async (pool, subscriptionId) => {
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    const result = await transaction.request()
      .input('subscriptionId', sql.Int, subscriptionId)
      .query(`
        SELECT subscription.*, premiumPlan.Name, premiumPlan.Price, premiumPlan.Duration
        FROM UserSubscriptions subscription WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN PremiumPlans premiumPlan ON premiumPlan.PlanId = subscription.PlanId
        WHERE subscription.SubscriptionId = @subscriptionId
          AND subscription.Status = 'active'
          AND subscription.EndDate <= GETDATE()
      `)
    const subscription = result.recordset[0]
    if (!subscription) {
      await transaction.rollback()
      return
    }
    if (!subscription.AutoRenew) {
      await transaction.request()
        .input('subscriptionId', sql.Int, subscriptionId)
        .query(`
          UPDATE UserSubscriptions
          SET Status = 'expired'
          WHERE SubscriptionId = @subscriptionId
        `)
      await transaction.commit()
      return
    }

    const walletResult = await transaction.request()
      .input('userId', sql.Int, subscription.UserId)
      .query(`
        SELECT * FROM Wallets WITH (UPDLOCK, HOLDLOCK)
        WHERE UserId = @userId
      `)
    const wallet = walletResult.recordset[0]
    const price = Math.ceil(Number(subscription.Price) / 1000)
    if (!wallet || wallet.IsLocked || Number(wallet.Balance) < price) {
      await transaction.request()
        .input('subscriptionId', sql.Int, subscriptionId)
        .query(`
          UPDATE UserSubscriptions
          SET Status = 'expired', AutoRenew = 0
          WHERE SubscriptionId = @subscriptionId
        `)
      await transaction.commit()
      return
    }

    const balanceBefore = Number(wallet.Balance)
    const nextPaymentDate = new Date(Date.now() + Number(subscription.Duration) * 86400000)
    await transaction.request()
      .input('subscriptionId', sql.Int, subscriptionId)
      .input('nextPaymentDate', sql.DateTime, nextPaymentDate)
      .query(`
        UPDATE UserSubscriptions
        SET StartDate = GETDATE(),
            EndDate = @nextPaymentDate,
            LastPaymentDate = GETDATE(),
            NextPaymentDate = @nextPaymentDate
        WHERE SubscriptionId = @subscriptionId
      `)
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('price', sql.Decimal(18, 2), price)
      .query(`
        UPDATE Wallets
        SET Balance = Balance - @price,
            TotalSpent = TotalSpent + @price,
            UpdatedAt = GETDATE()
        WHERE WalletId = @walletId
      `)
    await transaction.request()
      .input('walletId', sql.Int, wallet.WalletId)
      .input('userId', sql.Int, subscription.UserId)
      .input('price', sql.Decimal(18, 2), price)
      .input('balanceBefore', sql.Decimal(18, 2), balanceBefore)
      .input('balanceAfter', sql.Decimal(18, 2), balanceBefore - price)
      .input('subscriptionId', sql.Int, subscriptionId)
      .input('description', sql.NVarChar(500), `Gia hạn ${subscription.Name}`)
      .query(`
        INSERT INTO Transactions (
          WalletId, UserId, Type, Amount, NetAmount, BalanceBefore, BalanceAfter,
          Description, ReferenceType, ReferenceId
        )
        VALUES (
          @walletId, @userId, 'premium_renewal', -@price, -@price,
          @balanceBefore, @balanceAfter, @description, 'subscription', @subscriptionId
        )
      `)
    await transaction.commit()
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

async function renewDueSubscriptions() {
  const pool = await getConnection()
  const due = await pool.request().query(`
    SELECT TOP 100 SubscriptionId
    FROM UserSubscriptions
    WHERE Status = 'active' AND EndDate <= GETDATE()
    ORDER BY EndDate
  `)
  for (const row of due.recordset) {
    await renewSubscription(pool, row.SubscriptionId)
  }
}

const safeRun = (name, job) => async () => {
  if (runningJobs.has(name)) return
  runningJobs.add(name)
  try {
    await job()
  } catch (error) {
    console.error(`${name} failed:`, error.message)
  } finally {
    runningJobs.delete(name)
  }
}

const runWithDatabaseLease = async (name, job) => {
  const pool = await getConnection()
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin()
    const lockResult = await transaction.request()
      .input('resource', sql.NVarChar(255), `GalaxyChicken:maintenance:${name}`)
      .query(`
        DECLARE @result INT;
        EXEC @result = sys.sp_getapplock
          @Resource = @resource,
          @LockMode = 'Exclusive',
          @LockOwner = 'Transaction',
          @LockTimeout = 0;
        SELECT @result AS LockResult;
      `)
    if (Number(lockResult.recordset[0]?.LockResult) < 0) {
      await transaction.rollback()
      return false
    }
    await job()
    await transaction.commit()
    return true
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

function startMaintenanceJobs() {
  const jobs = [
    ['cleanupExpiredStories', cleanupExpiredStories],
    ['resetStaleOnlineStatus', resetStaleOnlineStatus],
    ['liftExpiredTimedBans', liftExpiredTimedBans],
    ['cleanupExpiredSecurityState', cleanupExpiredSecurityState],
    ['cleanupOrphanedUploads', cleanupOrphanedUploads],
    ['synchronizePromotionStatuses', synchronizePromotionStatuses],
    ['renewDueSubscriptions', renewDueSubscriptions]
  ]
  for (const [name, job] of jobs) {
    void safeRun(name, () => runWithDatabaseLease(name, job))()
  }
  const timers = jobs.map(([name, job]) => {
    const timer = setInterval(
      safeRun(name, () => runWithDatabaseLease(name, job)),
      HOUR
    )
    timer.unref()
    return timer
  })
  return () => timers.forEach(clearInterval)
}

module.exports = {
  cleanupExpiredSecurityState,
  cleanupOrphanedUploads,
  cleanupExpiredStories,
  liftExpiredTimedBans,
  renewDueSubscriptions,
  resetStaleOnlineStatus,
  runWithDatabaseLease,
  safeRun,
  startMaintenanceJobs,
  synchronizePromotionStatuses
}
