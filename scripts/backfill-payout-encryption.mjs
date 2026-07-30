import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const {
  ENCRYPTED_PREFIX,
  decodeFinancialDataKey,
  decryptFinancialData,
  encryptFinancialData
} = require(path.join(root, 'apps', 'common', 'financialData.js'))
const {
  PAYOUT_ENCRYPTION_CONSTRAINT,
  getPayoutDataProtectionState
} = require(path.join(root, 'apps', 'common', 'payoutDataProtection.js'))
const { getEnv } = require(
  path.join(root, 'apps', 'user-api', 'src', 'config', 'env.js')
)
const { getConnection, closeConnection, sql } = require(
  path.join(root, 'apps', 'user-api', 'src', 'config', 'database.js')
)

const PAYOUT_FIELDS = Object.freeze([
  'BankName',
  'BankAccount',
  'AccountHolder'
])
const BACKFILL_LOCK_RESOURCE = 'GalaxyChicken.PayoutEncryptionBackfill'
const DEFAULT_BATCH_SIZE = 100
const MAX_BATCH_SIZE = 500

const parseBatchSize = (rawValue) => {
  const batchSize = Number(rawValue)
  if (
    !Number.isSafeInteger(batchSize) ||
    batchSize < 1 ||
    batchSize > MAX_BATCH_SIZE
  ) {
    throw new Error(`--batch-size must be an integer from 1 to ${MAX_BATCH_SIZE}`)
  }
  return batchSize
}

export const parseArguments = (argumentsList) => {
  let mode = 'dry-run'
  let explicitMode
  let batchSize = DEFAULT_BATCH_SIZE

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index]
    if (['--apply', '--dry-run', '--verify-only'].includes(argument)) {
      const nextMode = argument.slice(2)
      if (explicitMode && explicitMode !== nextMode) {
        throw new Error('Choose only one of --dry-run, --apply, or --verify-only')
      }
      mode = nextMode
      explicitMode = nextMode
      continue
    }
    if (argument === '--batch-size') {
      index += 1
      if (index >= argumentsList.length) {
        throw new Error('--batch-size requires a value')
      }
      batchSize = parseBatchSize(argumentsList[index])
      continue
    }
    if (argument.startsWith('--batch-size=')) {
      batchSize = parseBatchSize(argument.slice('--batch-size='.length))
      continue
    }
    throw new Error(`Unknown argument: ${argument}`)
  }

  return { mode, batchSize }
}

export const classifyPayoutRow = (row) => {
  const values = PAYOUT_FIELDS.map((field) => row[field])
  const nullFields = values.filter((value) => value === null || value === undefined)
  if (nullFields.length === PAYOUT_FIELDS.length) return 'empty'
  if (nullFields.length > 0) return 'partial'
  if (values.every((value) => String(value).startsWith(ENCRYPTED_PREFIX))) {
    return 'encrypted'
  }
  return 'plaintext'
}

export const encryptPayoutRow = (row, encodedKey) => {
  const classification = classifyPayoutRow(row)
  if (classification !== 'plaintext') {
    throw new Error(`Cannot backfill a payout row classified as ${classification}`)
  }

  return Object.fromEntries(PAYOUT_FIELDS.map((field) => {
    const value = String(row[field])
    if (value.startsWith(ENCRYPTED_PREFIX)) {
      decryptFinancialData(value, encodedKey)
      return [field, value]
    }
    return [field, encryptFinancialData(value, encodedKey)]
  }))
}

const acquireBackfillLock = async (transaction) => {
  const result = await new sql.Request(transaction)
    .input('resource', sql.NVarChar(255), BACKFILL_LOCK_RESOURCE)
    .input('lockTimeout', sql.Int, 60000)
    .query(`
      DECLARE @lockResult INT;
      EXEC @lockResult = sys.sp_getapplock
        @Resource = @resource,
        @LockMode = 'Exclusive',
        @LockOwner = 'Transaction',
        @LockTimeout = @lockTimeout,
        @DbPrincipal = 'public';
      SELECT @lockResult AS LockResult;
    `)

  const lockResult = Number(result.recordset?.[0]?.LockResult)
  if (!Number.isFinite(lockResult) || lockResult < 0) {
    throw new Error(`Unable to acquire payout backfill lock (code ${lockResult})`)
  }
}

const inspectPayoutRows = async (pool, encodedKey, batchSize) => {
  const summary = {
    total: 0,
    encrypted: 0,
    plaintext: 0,
    empty: 0,
    partial: 0
  }
  let lastPayoutId = 0

  while (true) {
    const result = await pool.request()
      .input('lastPayoutId', sql.Int, lastPayoutId)
      .input('batchSize', sql.Int, batchSize)
      .query(`
        SELECT TOP (@batchSize)
          PayoutId,
          BankName,
          BankAccount,
          AccountHolder
        FROM dbo.PayoutRequests
        WHERE PayoutId > @lastPayoutId
        ORDER BY PayoutId;
      `)

    if (result.recordset.length === 0) break
    for (const row of result.recordset) {
      const payoutId = Number(row.PayoutId)
      if (!Number.isSafeInteger(payoutId) || payoutId <= lastPayoutId) {
        throw new Error('Payout scan returned an invalid or unordered identifier')
      }
      const classification = classifyPayoutRow(row)
      summary.total += 1
      summary[classification] += 1

      for (const field of PAYOUT_FIELDS) {
        const value = row[field]
        if (String(value || '').startsWith(ENCRYPTED_PREFIX)) {
          try {
            decryptFinancialData(value, encodedKey)
          } catch (error) {
            throw new Error(
              `Payout ${payoutId} has unreadable encrypted ${field}`,
              { cause: error }
            )
          }
        }
      }
      lastPayoutId = payoutId
    }
  }

  return summary
}

const encryptNextBatch = async (pool, encodedKey, batchSize) => {
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    await acquireBackfillLock(transaction)
    const candidates = await new sql.Request(transaction)
      .input('batchSize', sql.Int, batchSize)
      .query(`
        SELECT TOP (@batchSize)
          PayoutId,
          BankName,
          BankAccount,
          AccountHolder
        FROM dbo.PayoutRequests WITH (UPDLOCK, HOLDLOCK, ROWLOCK)
        WHERE BankName IS NOT NULL
          AND BankAccount IS NOT NULL
          AND AccountHolder IS NOT NULL
          AND (
            BankName NOT LIKE 'enc:v1:%'
            OR BankAccount NOT LIKE 'enc:v1:%'
            OR AccountHolder NOT LIKE 'enc:v1:%'
          )
        ORDER BY PayoutId;
      `)

    for (const row of candidates.recordset) {
      const encrypted = encryptPayoutRow(row, encodedKey)
      const update = await new sql.Request(transaction)
        .input('payoutId', sql.Int, row.PayoutId)
        .input('bankName', sql.NVarChar(512), encrypted.BankName)
        .input('bankAccount', sql.NVarChar(512), encrypted.BankAccount)
        .input('accountHolder', sql.NVarChar(512), encrypted.AccountHolder)
        .query(`
          UPDATE dbo.PayoutRequests
          SET BankName = @bankName,
              BankAccount = @bankAccount,
              AccountHolder = @accountHolder
          WHERE PayoutId = @payoutId;
        `)
      if (update.rowsAffected?.[0] !== 1) {
        throw new Error(`Payout ${row.PayoutId} was not updated exactly once`)
      }
    }

    await transaction.commit()
    return candidates.recordset.length
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

const ensureEncryptionConstraint = async (pool) => {
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
    await acquireBackfillLock(transaction)
    const state = await getPayoutDataProtectionState(transaction)
    if (state.unprotectedRows > 0) {
      throw new Error(
        `Cannot enforce payout constraint while ${state.unprotectedRows} row(s) remain unprotected`
      )
    }
    if (state.hasConstraint && !state.suitableConstraint) {
      throw new Error(
        `${PAYOUT_ENCRYPTION_CONSTRAINT} exists with an incompatible definition`
      )
    }

    if (!state.hasConstraint) {
      await new sql.Request(transaction).query(`
        ALTER TABLE dbo.PayoutRequests WITH CHECK
        ADD CONSTRAINT ${PAYOUT_ENCRYPTION_CONSTRAINT} CHECK (
          (BankName IS NULL AND BankAccount IS NULL AND AccountHolder IS NULL)
          OR (
            BankName LIKE 'enc:v1:%'
            AND BankAccount LIKE 'enc:v1:%'
            AND AccountHolder LIKE 'enc:v1:%'
          )
        );
      `)
    } else if (!state.trustedConstraint) {
      await new sql.Request(transaction).query(`
        ALTER TABLE dbo.PayoutRequests WITH CHECK
        CHECK CONSTRAINT ${PAYOUT_ENCRYPTION_CONSTRAINT};
      `)
    }
    await transaction.commit()
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

const logInspection = (label, summary, protectionState) => {
  console.log(
    `${label}: total=${summary.total}, encrypted=${summary.encrypted}, ` +
    `plaintext=${summary.plaintext}, empty=${summary.empty}, partial=${summary.partial}`
  )
  console.log(
    `Constraint: present=${protectionState.hasConstraint}, ` +
    `suitable=${protectionState.suitableConstraint}, ` +
    `trusted=${protectionState.trustedConstraint}`
  )
}

export async function runPayoutBackfill(options) {
  const { mode, batchSize, encodedKey, pool } = options
  decodeFinancialDataKey(encodedKey)

  const before = await inspectPayoutRows(pool, encodedKey, batchSize)
  const protectionBefore = await getPayoutDataProtectionState(pool)
  logInspection('Payout protection scan', before, protectionBefore)

  if (protectionBefore.hasConstraint && !protectionBefore.suitableConstraint) {
    throw new Error(
      `${PAYOUT_ENCRYPTION_CONSTRAINT} exists with an incompatible definition`
    )
  }

  if (mode === 'dry-run') {
    console.log('Dry run complete; no database rows or constraints were changed.')
    return { before, after: before, protection: protectionBefore }
  }

  if (mode === 'verify-only') {
    if (before.plaintext > 0 || before.partial > 0) {
      throw new Error('Payout verification failed: unprotected legacy rows remain')
    }
    if (!protectionBefore.trustedConstraint) {
      throw new Error('Payout verification failed: trusted encryption constraint is absent')
    }
    console.log('Payout verification passed.')
    return { before, after: before, protection: protectionBefore }
  }

  if (before.partial > 0) {
    throw new Error(
      `Refusing to modify data: ${before.partial} payout row(s) have partially missing bank fields`
    )
  }

  let updatedRows = 0
  while (true) {
    const updated = await encryptNextBatch(pool, encodedKey, batchSize)
    updatedRows += updated
    if (updated === 0) break
    console.log(`Encrypted payout rows: ${updatedRows}`)
  }

  const afterEncryption = await inspectPayoutRows(pool, encodedKey, batchSize)
  if (afterEncryption.plaintext > 0 || afterEncryption.partial > 0) {
    throw new Error('Payout backfill did not eliminate every unprotected row')
  }

  await ensureEncryptionConstraint(pool)
  const after = await inspectPayoutRows(pool, encodedKey, batchSize)
  const protectionAfter = await getPayoutDataProtectionState(pool)
  logInspection('Payout protection verification', after, protectionAfter)
  if (
    after.plaintext > 0 ||
    after.partial > 0 ||
    !protectionAfter.trustedConstraint
  ) {
    throw new Error('Payout protection verification failed after backfill')
  }

  console.log(`Payout backfill complete; ${updatedRows} row(s) encrypted.`)
  return { before, after, protection: protectionAfter, updatedRows }
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const env = getEnv()
  const encodedKey = env.financial.dataKey
  if (!encodedKey) {
    throw new Error(
      'FINANCIAL_DATA_KEY is required for payout backfill and verification'
    )
  }
  const pool = await getConnection()
  await runPayoutBackfill({ ...options, encodedKey, pool })
}

const isMain = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  main()
    .catch((error) => {
      console.error(`Payout backfill failed: ${error.message}`)
      process.exitCode = 1
    })
    .finally(async () => {
      await closeConnection().catch(() => {})
    })
}
