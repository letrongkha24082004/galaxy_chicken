const assert = require('node:assert/strict')
const test = require('node:test')

const {
  REQUIRED_MIGRATIONS,
  REQUIRED_SCHEMA_TABLES,
  verifyDatabaseSchema
} = require('../src/services/readiness')

const createPool = (payoutProtection) => {
  const results = [
    REQUIRED_SCHEMA_TABLES.map((name) => ({ name })),
    REQUIRED_MIGRATIONS.map((MigrationName) => ({
      MigrationName,
      Checksum: 'a'.repeat(64)
    })),
    [payoutProtection]
  ]
  return {
    request() {
      return {
        async query() {
          return { recordset: results.shift() }
        }
      }
    }
  }
}

const constraintDefinition = `
  (BankName IS NULL AND BankAccount IS NULL AND AccountHolder IS NULL)
  OR (
    BankName LIKE 'enc:v1:%'
    AND BankAccount LIKE 'enc:v1:%'
    AND AccountHolder LIKE 'enc:v1:%'
  )
`

test('user readiness permits enabled payouts only with protected data', async () => {
  await verifyDatabaseSchema(
    createPool({
      UnprotectedRows: 0,
      ConstraintName: 'CK_PayoutRequests_EncryptedBankData',
      ConstraintDisabled: false,
      ConstraintNotTrusted: false,
      ConstraintDefinition: constraintDefinition
    }),
    { requirePayoutProtection: true }
  )
})

test('user readiness blocks enabled payouts while plaintext rows remain', async () => {
  await assert.rejects(
    verifyDatabaseSchema(
      createPool({
        UnprotectedRows: 2,
        ConstraintName: null
      }),
      { requirePayoutProtection: true }
    ),
    (error) => error.component === 'schema' && /2 unprotected row/.test(error.message)
  )
})

test('user readiness blocks enabled payouts without a trusted constraint', async () => {
  await assert.rejects(
    verifyDatabaseSchema(
      createPool({
        UnprotectedRows: 0,
        ConstraintName: null
      }),
      { requirePayoutProtection: true }
    ),
    (error) => error.component === 'schema' && /constraint is missing/.test(error.message)
  )
})
