const http = require('http')
const { createApp } = require('./app')
const { getConnection, closeConnection } = require('./config/database')
const { getEnv } = require('./config/env')

async function startServer() {
  const env = getEnv()
  await getConnection()

  const server = http.createServer(createApp())
  server.listen(env.port, () => {
    console.log(`Galaxy Chicken Admin API đang chạy tại port ${env.port}`)
  })

  const shutdown = async (signal) => {
    console.log(`${signal}: đang dừng Admin API an toàn...`)
    server.close(async () => {
      try {
        await closeConnection()
        process.exit(0)
      } catch (error) {
        console.error('Lỗi khi đóng kết nối:', error)
        process.exit(1)
      }
    })
    setTimeout(() => process.exit(1), 10000).unref()
  }

  process.once('SIGINT', () => shutdown('SIGINT'))
  process.once('SIGTERM', () => shutdown('SIGTERM'))
}

startServer().catch((error) => {
  console.error('Không thể khởi động Admin API:', error)
  process.exit(1)
})
