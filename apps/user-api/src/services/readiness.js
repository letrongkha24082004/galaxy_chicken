const crypto = require('crypto')
const fs = require('fs/promises')
const { constants: fsConstants } = require('fs')
const path = require('path')
const {
  getPayoutDataProtectionState
} = require('../../../common/payoutDataProtection')

const REQUIRED_SCHEMA_TABLES = Object.freeze([
  'SchemaMigrations',
  'Users',
  'RefreshTokens',
  'PasswordResets',
  'EmailVerifications',
  'OtpChallenges',
  'UserSettings',
  'LoginHistory',
  'Posts',
  'PostMedia',
  'Hashtags',
  'PostHashtags',
  'SavedPosts',
  'HiddenPosts',
  'Reactions',
  'Comments',
  'Friendships',
  'Followers',
  'BlockedUsers',
  'CloseFriends',
  'Conversations',
  'ConversationParticipants',
  'Messages',
  'MessageMedia',
  'MessageReadStatus',
  'MessageReactions',
  'MessageDeletedFor',
  'Calls',
  'CallParticipants',
  'Notifications',
  'PushSubscriptions',
  'Stories',
  'StoryViews',
  'StoryReactions',
  'Reports',
  'SearchHistory',
  'ActivityLog',
  'MediaFiles',
  'SystemSettings',
  'Videos',
  'VideoLikes',
  'VideoComments',
  'VideoSaves',
  'VideoViewDedup',
  'UserFollows',
  'Wallets',
  'Transactions',
  'PayoutRequests',
  'GiftItems',
  'GiftTransactions',
  'PremiumPlans',
  'UserSubscriptions',
  'AdCampaigns',
  'AdCreatives',
  'AdStats',
  'AdEventDedup',
  'BoostedPosts',
  'SystemAds',
  'ApiRateLimits',
  'IdempotencyKeys'
])

const REQUIRED_MIGRATIONS = Object.freeze([
  '001_runtime_hardening.sql',
  '002_persistent_otp_challenges.sql',
  '003_distributed_limits_and_idempotency.sql',
  '004_premium_feature_cleanup.sql',
  '005_ad_event_dedup_and_precision.sql',
  '006_financial_integrity.sql',
  '007_moderation_and_admin_lifecycle.sql',
  '008_moderation_index_compatibility.sql',
  '009_system_settings_enforcement.sql',
  '010_payout_data_protection.sql',
  '011_profile_media_canonicalization.sql',
  '012_forced_password_reset.sql'
])

const REQUIRED_UPLOAD_DIRECTORIES = Object.freeze([
  'images',
  'videos',
  'files',
  'stories'
])

class ReadinessError extends Error {
  constructor(component, message, cause) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ReadinessError'
    this.component = component
  }
}

const findMissing = (required, actual) => {
  const available = new Set(actual.map((value) => String(value).toLowerCase()))
  return required.filter((value) => !available.has(value.toLowerCase()))
}

async function verifyDatabaseSchema(pool, options = {}) {
  let tableResult
  try {
    tableResult = await pool.request().query(`
      SELECT [name]
      FROM sys.tables
      WHERE schema_id = SCHEMA_ID('dbo');
    `)
  } catch (error) {
    throw new ReadinessError('database', 'Database query failed', error)
  }

  const missingTables = findMissing(
    REQUIRED_SCHEMA_TABLES,
    tableResult.recordset.map((row) => row.name)
  )
  if (missingTables.length > 0) {
    throw new ReadinessError(
      'schema',
      `Missing required tables: ${missingTables.join(', ')}`
    )
  }

  let migrationResult
  try {
    migrationResult = await pool.request().query(`
      SELECT MigrationName, Checksum
      FROM dbo.SchemaMigrations;
    `)
  } catch (error) {
    throw new ReadinessError('schema', 'Unable to read migration state', error)
  }

  const missingMigrations = findMissing(
    REQUIRED_MIGRATIONS,
    migrationResult.recordset.map((row) => row.MigrationName)
  )
  if (missingMigrations.length > 0) {
    throw new ReadinessError(
      'schema',
      `Missing required migrations: ${missingMigrations.join(', ')}`
    )
  }
  const invalidChecksums = migrationResult.recordset
    .filter((row) => REQUIRED_MIGRATIONS.includes(row.MigrationName))
    .filter((row) => !/^[a-f0-9]{64}$/i.test(row.Checksum?.trim() || ''))
    .map((row) => row.MigrationName)
  if (invalidChecksums.length > 0) {
    throw new ReadinessError(
      'schema',
      `Migrations without a valid checksum: ${invalidChecksums.join(', ')}`
    )
  }

  if (options.requirePayoutProtection) {
    let payoutProtection
    try {
      payoutProtection = await getPayoutDataProtectionState(pool)
    } catch (error) {
      throw new ReadinessError(
        'schema',
        'Unable to verify payout data protection',
        error
      )
    }
    if (payoutProtection.unprotectedRows > 0) {
      throw new ReadinessError(
        'schema',
        `Payout data protection is incomplete: ${payoutProtection.unprotectedRows} unprotected row(s)`
      )
    }
    if (!payoutProtection.trustedConstraint) {
      throw new ReadinessError(
        'schema',
        'Payout encryption constraint is missing, disabled, untrusted, or incompatible'
      )
    }
  }
}

async function verifyUploadStorage(uploadRoot) {
  const probePath = path.join(
    uploadRoot,
    `.readiness-${process.pid}-${crypto.randomUUID()}.tmp`
  )
  try {
    await fs.access(uploadRoot, fsConstants.R_OK | fsConstants.W_OK)
    for (const directory of REQUIRED_UPLOAD_DIRECTORIES) {
      await fs.access(
        path.join(uploadRoot, directory),
        fsConstants.R_OK | fsConstants.W_OK
      )
    }
    await fs.writeFile(probePath, 'ready', { encoding: 'utf8', flag: 'wx' })
    const contents = await fs.readFile(probePath, 'utf8')
    if (contents !== 'ready') throw new Error('Upload storage read-back failed')
  } catch (error) {
    throw new ReadinessError('uploads', 'Upload storage is not readable and writable', error)
  } finally {
    await fs.unlink(probePath).catch(() => {})
  }
}

module.exports = {
  REQUIRED_MIGRATIONS,
  REQUIRED_SCHEMA_TABLES,
  REQUIRED_UPLOAD_DIRECTORIES,
  ReadinessError,
  findMissing,
  verifyDatabaseSchema,
  verifyUploadStorage
}
