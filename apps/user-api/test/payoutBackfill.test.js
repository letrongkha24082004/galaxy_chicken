const assert = require('node:assert/strict')
const path = require('node:path')
const test = require('node:test')
const { pathToFileURL } = require('node:url')

const {
  ENCRYPTED_PREFIX,
  decryptFinancialData,
  encryptFinancialData
} = require('../../common/financialData')
const {
  isSuitableConstraintDefinition
} = require('../../common/payoutDataProtection')

const backfillModuleUrl = pathToFileURL(
  path.resolve(__dirname, '../../../scripts/backfill-payout-encryption.mjs')
).href

test('payout backfill argument parsing is safe by default', async () => {
  const { parseArguments } = await import(backfillModuleUrl)
  assert.deepEqual(parseArguments([]), { mode: 'dry-run', batchSize: 100 })
  assert.deepEqual(
    parseArguments(['--apply', '--batch-size=25']),
    { mode: 'apply', batchSize: 25 }
  )
  assert.throws(
    () => parseArguments(['--apply', '--verify-only']),
    /Choose only one/
  )
  assert.throws(
    () => parseArguments(['--batch-size', '501']),
    /integer from 1 to 500/
  )
})

test('payout backfill classifies legacy, encrypted, empty, and partial rows', async () => {
  const { classifyPayoutRow } = await import(backfillModuleUrl)
  const encrypted = `${ENCRYPTED_PREFIX}payload`
  assert.equal(classifyPayoutRow({
    BankName: 'Legacy bank',
    BankAccount: '1234',
    AccountHolder: 'User'
  }), 'plaintext')
  assert.equal(classifyPayoutRow({
    BankName: encrypted,
    BankAccount: encrypted,
    AccountHolder: encrypted
  }), 'encrypted')
  assert.equal(classifyPayoutRow({
    BankName: null,
    BankAccount: null,
    AccountHolder: null
  }), 'empty')
  assert.equal(classifyPayoutRow({
    BankName: 'Legacy bank',
    BankAccount: null,
    AccountHolder: 'User'
  }), 'partial')
})

test('payout backfill encrypts only plaintext fields and is key-verifiable', async () => {
  const { encryptPayoutRow } = await import(backfillModuleUrl)
  const key = Buffer.alloc(32, 19).toString('base64')
  const alreadyEncrypted = encryptFinancialData('123456789', key)
  const protectedRow = encryptPayoutRow({
    BankName: 'Legacy bank',
    BankAccount: alreadyEncrypted,
    AccountHolder: 'Legacy user'
  }, key)

  assert.equal(decryptFinancialData(protectedRow.BankName, key), 'Legacy bank')
  assert.equal(protectedRow.BankAccount, alreadyEncrypted)
  assert.equal(
    decryptFinancialData(protectedRow.AccountHolder, key),
    'Legacy user'
  )
  assert.throws(
    () => encryptPayoutRow({
      BankName: protectedRow.BankName,
      BankAccount: protectedRow.BankAccount,
      AccountHolder: protectedRow.AccountHolder
    }, key),
    /classified as encrypted/
  )
})

test('payout constraint definition covers every encrypted and nullable field', () => {
  assert.equal(isSuitableConstraintDefinition(`
    ([BankName] IS NULL AND [BankAccount] IS NULL AND [AccountHolder] IS NULL)
    OR (
      [BankName] LIKE N'enc:v1:%'
      AND [BankAccount] LIKE N'enc:v1:%'
      AND [AccountHolder] LIKE N'enc:v1:%'
    )
  `), true)
  assert.equal(
    isSuitableConstraintDefinition("BankName LIKE 'enc:v1:%'"),
    false
  )
})
