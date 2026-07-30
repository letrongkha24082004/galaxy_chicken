const assert = require('node:assert/strict')
const fs = require('fs/promises')
const os = require('os')
const path = require('path')
const test = require('node:test')

const {
  REQUIRED_MIGRATIONS,
  REQUIRED_SCHEMA_TABLES,
  REQUIRED_UPLOAD_DIRECTORIES,
  findMissing,
  verifyDatabaseSchema,
  verifyUploadStorage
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

test('findMissing so sánh tên schema không phân biệt hoa thường', () => {
  assert.deepEqual(findMissing(['Users', 'Posts'], ['users', 'POSTS']), [])
  assert.deepEqual(findMissing(['Users', 'Posts'], ['Users']), ['Posts'])
})

test('database readiness yêu cầu đủ schema và migration', async () => {
  await verifyDatabaseSchema(
    createPool(REQUIRED_SCHEMA_TABLES, REQUIRED_MIGRATIONS)
  )

  await assert.rejects(
    verifyDatabaseSchema(
      createPool(
        REQUIRED_SCHEMA_TABLES.filter((name) => name !== 'ApiRateLimits'),
        REQUIRED_MIGRATIONS
      )
    ),
    (error) => error.component === 'schema' && /ApiRateLimits/.test(error.message)
  )

  await assert.rejects(
    verifyDatabaseSchema(
      createPool(REQUIRED_SCHEMA_TABLES, REQUIRED_MIGRATIONS.slice(0, -1))
    ),
    (error) => error.component === 'schema' &&
      error.message.includes(REQUIRED_MIGRATIONS.at(-1))
  )

  const invalidChecksumPool = createPool(REQUIRED_SCHEMA_TABLES, REQUIRED_MIGRATIONS)
  const originalRequest = invalidChecksumPool.request
  let requestCount = 0
  invalidChecksumPool.request = () => {
    const request = originalRequest()
    requestCount += 1
    if (requestCount === 2) {
      const originalQuery = request.query
      request.query = async () => {
        const result = await originalQuery()
        result.recordset[0].Checksum = null
        return result
      }
    }
    return request
  }
  await assert.rejects(
    verifyDatabaseSchema(invalidChecksumPool),
    (error) => error.component === 'schema' && /valid checksum/.test(error.message)
  )
})

test('upload readiness xác minh đọc/ghi và các thư mục bắt buộc', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gc-readiness-'))
  try {
    await Promise.all(REQUIRED_UPLOAD_DIRECTORIES.map(
      (directory) => fs.mkdir(path.join(root, directory))
    ))
    await verifyUploadStorage(root)

    await fs.rm(path.join(root, 'stories'), { recursive: true, force: true })
    await assert.rejects(
      verifyUploadStorage(root),
      (error) => error.component === 'uploads'
    )
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
