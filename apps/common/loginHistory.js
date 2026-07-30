const LOGIN_HISTORY_INSERT_SQL = `
  INSERT INTO LoginHistory (
    UserId, IpAddress, DeviceInfo, LoginStatus, CreatedAt
  )
  VALUES (
    @loginHistoryUserId, @loginHistoryIp, @loginHistoryDevice,
    @loginHistoryStatus, GETDATE()
  );
`

const normalizeText = (value, maxLength) => {
  const normalized = String(value || '').trim()
  return normalized ? normalized.slice(0, maxLength) : null
}

const loginMetadata = (request) => ({
  ipAddress: normalizeText(request?.ip, 50),
  deviceInfo: normalizeText(
    request?.get?.('user-agent') || request?.headers?.['user-agent'],
    255
  )
})

const withLoginHistoryInputs = (databaseRequest, sql, {
  userId,
  status,
  request
}) => {
  const numericUserId = Number(userId)
  if (!Number.isInteger(numericUserId) || numericUserId <= 0) {
    throw new Error('LoginHistory requires a valid user')
  }
  if (!['success', 'failed'].includes(status)) {
    throw new Error('LoginHistory status must be success or failed')
  }
  const metadata = loginMetadata(request)
  return databaseRequest
    .input('loginHistoryUserId', sql.Int, numericUserId)
    .input('loginHistoryIp', sql.NVarChar(50), metadata.ipAddress)
    .input('loginHistoryDevice', sql.NVarChar(255), metadata.deviceInfo)
    .input('loginHistoryStatus', sql.NVarChar(20), status)
}

const recordLoginHistory = async (executor, sql, options) => (
  withLoginHistoryInputs(executor.request(), sql, options)
    .query(LOGIN_HISTORY_INSERT_SQL)
)

module.exports = {
  LOGIN_HISTORY_INSERT_SQL,
  loginMetadata,
  recordLoginHistory,
  withLoginHistoryInputs
}
