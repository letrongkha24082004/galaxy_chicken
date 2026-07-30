const { getEnv } = require('./env')
const databaseDriver = process.env.DB_DRIVER || 'tedious'
const sql = databaseDriver === 'msnodesqlv8'
  ? require('mssql/msnodesqlv8')
  : require('mssql')

let poolPromise

async function getConnection() {
  if (!poolPromise) {
    const { database } = getEnv()
    const usesOdbc = database.driver === 'msnodesqlv8'
    const options = usesOdbc
      ? { trustedConnection: false }
      : {
          encrypt: database.encrypt,
          trustServerCertificate: database.trustServerCertificate,
          enableArithAbort: true
        }
    if (!usesOdbc && database.instanceName) options.instanceName = database.instanceName

    const connectionConfig = {
      server: usesOdbc && database.instanceName
        ? `${database.server}\\${database.instanceName}`
        : database.server,
      database: database.database,
      user: database.user,
      password: database.password,
      options,
      pool: {
        max: database.poolMax,
        min: database.poolMin,
        idleTimeoutMillis: 30000
      }
    }
    // Tedious không cho phép dùng đồng thời port và named instance.
    if (!usesOdbc && !database.instanceName) connectionConfig.port = database.port

    const pool = new sql.ConnectionPool(connectionConfig)

    poolPromise = pool.connect().catch((error) => {
      poolPromise = undefined
      throw error
    })
  }

  return poolPromise
}

async function closeConnection() {
  if (!poolPromise) return
  const pool = await poolPromise
  poolPromise = undefined
  await pool.close()
}

module.exports = { getConnection, closeConnection, sql }
