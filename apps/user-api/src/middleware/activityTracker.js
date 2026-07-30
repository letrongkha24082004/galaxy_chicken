const { getConnection, sql } = require('../config/database')

const updateActivity = async (userId) => {
  try {
    const pool = await getConnection()
    await pool.request()
      .input('userId', sql.Int, userId)
      .query('UPDATE Users SET LastActivityAt = GETDATE() WHERE UserId = @userId')
  } catch {
    // Activity telemetry must never fail the request that triggered it.
  }
}

const activityTracker = (req, res, next) => {
  if (req.user?.userId) void updateActivity(req.user.userId)
  next()
}

// This middleware is mounted before each router. The auth middleware inside the
// router populates req.user later, so observe the completed response instead of
// checking req.user before calling next().
const importantActivityTracker = (req, res, next) => {
  if (req.method === 'POST') {
    res.once('finish', () => {
      if (res.statusCode < 400 && req.user?.userId) {
        void updateActivity(req.user.userId)
      }
    })
  }
  next()
}

module.exports = { activityTracker, importantActivityTracker, updateActivity }
