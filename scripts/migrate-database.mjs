import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { migrationChecksum, splitBatches } from './migration-utils.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const require = createRequire(import.meta.url)
const { getConnection, closeConnection, sql } = require(
  path.join(root, 'apps', 'user-api', 'src', 'config', 'database.js')
)

const migrationsDirectory = path.join(root, 'database', 'migrations')
const migrationLockResource = 'GalaxyChicken.SchemaMigrations'

const acquireMigrationLock = async (transaction) => {
  const result = await new sql.Request(transaction)
    .input('resource', sql.NVarChar(255), migrationLockResource)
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

  const lockResult = Number(result.recordset[0]?.LockResult)
  if (!Number.isFinite(lockResult) || lockResult < 0) {
    throw new Error(`Không thể lấy migration lock (mã ${lockResult})`)
  }
}

const initializeMigrationState = async (pool) => {
  const transaction = new sql.Transaction(pool)
  try {
    await transaction.begin()
    await acquireMigrationLock(transaction)
    await new sql.Request(transaction).query(`
      IF OBJECT_ID('dbo.SchemaMigrations', 'U') IS NULL
      BEGIN
        CREATE TABLE dbo.SchemaMigrations (
          MigrationName NVARCHAR(255) NOT NULL PRIMARY KEY,
          Checksum CHAR(64) NULL,
          AppliedAt DATETIME2(0) NOT NULL DEFAULT SYSUTCDATETIME()
        );
      END;

      IF COL_LENGTH('dbo.SchemaMigrations', 'Checksum') IS NULL
      BEGIN
        ALTER TABLE dbo.SchemaMigrations ADD Checksum CHAR(64) NULL;
      END;
    `)
    await transaction.commit()
  } catch (error) {
    try { await transaction.rollback() } catch {}
    throw error
  }
}

let exitCode = 0
try {
  const pool = await getConnection()
  await initializeMigrationState(pool)

  const files = (await fs.readdir(migrationsDirectory))
    .filter((file) => /^\d+.*\.sql$/i.test(file))
    .sort((left, right) => left.localeCompare(right, 'en'))

  for (const file of files) {
    const source = await fs.readFile(path.join(migrationsDirectory, file), 'utf8')
    const checksum = migrationChecksum(source)
    const transaction = new sql.Transaction(pool)
    try {
      await transaction.begin()
      await acquireMigrationLock(transaction)

      const alreadyApplied = await new sql.Request(transaction)
        .input('name', sql.NVarChar(255), file)
        .query(`
          SELECT Checksum
          FROM dbo.SchemaMigrations WITH (UPDLOCK, HOLDLOCK)
          WHERE MigrationName = @name;
        `)

      if (alreadyApplied.recordset.length > 0) {
        const storedChecksum = alreadyApplied.recordset[0].Checksum?.trim()
        if (storedChecksum && storedChecksum !== checksum) {
          throw new Error(
            `Migration ${file} đã bị thay đổi sau khi áp dụng; checksum không khớp`
          )
        }
        if (!storedChecksum) {
          await new sql.Request(transaction)
            .input('name', sql.NVarChar(255), file)
            .input('checksum', sql.Char(64), checksum)
            .query(`
              UPDATE dbo.SchemaMigrations
              SET Checksum = @checksum
              WHERE MigrationName = @name;
            `)
        }
        await transaction.commit()
        console.log(`Bỏ qua migration đã chạy: ${file}`)
        continue
      }

      for (const batch of splitBatches(source)) {
        await new sql.Request(transaction).batch(batch)
      }
      await new sql.Request(transaction)
        .input('name', sql.NVarChar(255), file)
        .input('checksum', sql.Char(64), checksum)
        .query(`
          INSERT INTO dbo.SchemaMigrations (MigrationName, Checksum)
          VALUES (@name, @checksum);
        `)
      await transaction.commit()
      console.log(`Đã áp dụng migration: ${file}`)
    } catch (error) {
      try { await transaction.rollback() } catch {}
      throw error
    }
  }
} catch (error) {
  exitCode = 1
  console.error(`Migration thất bại: ${error.message}`)
} finally {
  await closeConnection().catch(() => {})
}

process.exitCode = exitCode
