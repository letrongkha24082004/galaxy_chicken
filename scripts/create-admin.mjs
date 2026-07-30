import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import bcrypt from 'bcryptjs'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('..', import.meta.url))
dotenv.config({ path: path.join(root, 'apps', 'admin-api', '.env') })
const require = createRequire(import.meta.url)
const {
  closeConnection,
  getConnection,
  sql
} = require(path.join(root, 'apps', 'admin-api', 'src', 'config', 'database.js'))

const required = (name) => {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Thiếu biến môi trường: ${name}`)
  return value
}

const email = required('ADMIN_BOOTSTRAP_EMAIL').toLowerCase()
const password = required('ADMIN_BOOTSTRAP_PASSWORD')
const fullName = required('ADMIN_BOOTSTRAP_FULL_NAME')
const username = (process.env.ADMIN_BOOTSTRAP_USERNAME || email.split('@')[0])
  .trim()
  .replace(/[^a-zA-Z0-9_.]/g, '')
  .slice(0, 30)

if (password.length < 12) throw new Error('ADMIN_BOOTSTRAP_PASSWORD phải có ít nhất 12 ký tự')
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('ADMIN_BOOTSTRAP_EMAIL không hợp lệ')
if (!/^[a-zA-Z0-9_.]{3,30}$/.test(username)) throw new Error('ADMIN_BOOTSTRAP_USERNAME không hợp lệ')

const pool = await getConnection()
const transaction = new sql.Transaction(pool)
try {
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE)
  const existing = await transaction.request()
    .input('email', sql.NVarChar(255), email)
    .input('username', sql.NVarChar(50), username)
    .query(`
      SELECT u.UserId, u.Email, u.Username, a.AdminId
      FROM Users u
      LEFT JOIN AdminUsers a ON a.UserId = u.UserId
      WHERE u.Email = @email OR u.Username = @username
    `)
  if (existing.recordset.length > 0) {
    throw new Error('Email hoặc username đã tồn tại; script không ghi đè tài khoản hiện có')
  }

  const passwordHash = await bcrypt.hash(password, 12)
  const userResult = await transaction.request()
    .input('email', sql.NVarChar(255), email)
    .input('passwordHash', sql.NVarChar(255), passwordHash)
    .input('fullName', sql.NVarChar(100), fullName)
    .input('username', sql.NVarChar(50), username)
    .query(`
      INSERT INTO Users (
        Email, PasswordHash, FullName, Username, IsActive, IsVerified, CreatedAt
      )
      OUTPUT INSERTED.UserId
      VALUES (
        @email, @passwordHash, @fullName, @username, 1, 1, GETDATE()
      )
    `)
  await transaction.request()
    .input('userId', sql.Int, userResult.recordset[0].UserId)
    .query(`
      INSERT INTO AdminUsers (UserId, Role, Permissions, CreatedAt)
      VALUES (@userId, 'super_admin', '["all"]', GETDATE())
    `)
  await transaction.commit()
  console.log(`Đã tạo super admin: ${email}`)
} catch (error) {
  try { await transaction.rollback() } catch {}
  throw error
} finally {
  await closeConnection()
}
