const assert = require('node:assert/strict')
const test = require('node:test')

test('migration utility tách GO theo dòng và tạo checksum ổn định', async () => {
  const {
    migrationChecksum,
    splitBatches
  } = await import('../../../scripts/migration-utils.mjs')

  assert.deepEqual(
    splitBatches('SELECT 1;\nGO\nSELECT 2;\ngo;\n'),
    ['SELECT 1;', 'SELECT 2;']
  )
  assert.equal(
    migrationChecksum('SELECT 1;'),
    migrationChecksum('SELECT 1;')
  )
  assert.equal(
    migrationChecksum('SELECT 1;\r\nGO\r\n'),
    migrationChecksum('SELECT 1;\nGO\n')
  )
  assert.notEqual(
    migrationChecksum('SELECT 1;'),
    migrationChecksum('SELECT 2;')
  )
  assert.match(migrationChecksum('SELECT 1;'), /^[a-f0-9]{64}$/)
})
