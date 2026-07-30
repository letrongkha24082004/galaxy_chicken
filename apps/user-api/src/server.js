const fs = require('fs')
const path = require('path')
const http = require('http')
const { createApp } = require('./app')
const { getConnection, closeConnection } = require('./config/database')
const { getEnv } = require('./config/env')
const { createRealtimeServer } = require('./realtime')
const { startMaintenanceJobs } = require('./jobs/maintenance')
const { closeRateLimitStore } = require('./services/redisRateLimit')

const uploadDirectories = ['images', 'videos', 'files', 'stories']
const uploadRoot = path.resolve(__dirname, '../uploads')

async function startServer() {
  const env = getEnv()
  for (const directory of uploadDirectories) {
    fs.mkdirSync(path.join(uploadRoot, directory), { recursive: true })
  }

  await getConnection()
  const app = createApp()
  const server = http.createServer(app)
  const realtime = await createRealtimeServer(server)
  app.set('io', realtime.io)
  app.set('userSockets', realtime.userSockets)
  app.set('realtimeReadiness', realtime.isReady)

  const stopJobs = startMaintenanceJobs()

  server.listen(env.port, () => {
    console.log(`Galaxy Chicken user API listening on port ${env.port}`)
    console.log(`Realtime mode: ${realtime.mode}`)
    if (env.disableRateLimits) {
      console.log('Rate limits are disabled for this local development session')
    }
  })

  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`Received ${signal}; shutting down user API`)
    stopJobs()
    realtime.io.close()
    server.close(async () => {
      await realtime.closeInfrastructure().catch(() => {})
      await closeRateLimitStore().catch(() => {})
      await closeConnection().catch(() => {})
      process.exit(0)
    })
    setTimeout(() => process.exit(1), 10000).unref()
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

startServer().catch((error) => {
  console.error('Unable to start user API:', error.message)
  process.exit(1)
})
