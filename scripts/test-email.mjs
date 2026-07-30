import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = fileURLToPath(new URL('..', import.meta.url))
const { getEnv } = require(`${root}/apps/user-api/src/config/env`)
const {
  verifyEmailConnection,
  sendConfigurationTest
} = require(`${root}/apps/user-api/src/config/email`)

const recipient = String(process.argv[2] || getEnv().email.user).trim().toLowerCase()

const connection = await verifyEmailConnection()
if (!connection.success) {
  console.error(`Không thể xác thực Gmail SMTP (${connection.error}).`)
  process.exit(1)
}

const delivery = await sendConfigurationTest(recipient)
if (!delivery.success) {
  console.error(`Xác thực Gmail thành công nhưng không thể gửi thư (${delivery.error}).`)
  process.exit(1)
}

console.log(`Đã gửi email kiểm tra Galaxy Chicken đến ${recipient}.`)
