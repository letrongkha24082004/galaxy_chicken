const assert = require('node:assert/strict')
const test = require('node:test')

const {
  REQUIRED_MIGRATIONS,
  REQUIRED_SCHEMA_TABLES,
  verifyDatabaseSchema
} = require('../src/services/readiness')

const createPool = (tables, migrations) => {
  const results = [
    tables.map((name) => ({ name })),
    migrations.map((MigrationName) => ({
      MigrationName,
      Checksum: 'a'.repeat(64)
    }))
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

test('admin readiness yêu cầu đủ bảng và migration vận hành', async () => {
  await verifyDatabaseSchema(
    createPool(REQUIRED_SCHEMA_TABLES, REQUIRED_MIGRATIONS)
  )

  await assert.rejects(
    verifyDatabaseSchema(
      createPool(
        REQUIRED_SCHEMA_TABLES.filter((name) => name !== 'AuditLog'),
        REQUIRED_MIGRATIONS
      )
    ),
    (error) => error.component === 'schema' && /AuditLog/.test(error.message)
  )

  await assert.rejects(
    verifyDatabaseSchema(
      createPool(REQUIRED_SCHEMA_TABLES, REQUIRED_MIGRATIONS.slice(1))
    ),
    (error) => error.component === 'schema' && /001_runtime_hardening/.test(error.message)
  )
})
