const { getSystemSettings } = require('../services/systemSettings')

const systemPolicy = async (req, res, next) => {
  try {
    const settings = await getSystemSettings()
    req.systemSettings = settings
    if (settings.maintenanceMode) {
      res.setHeader('Retry-After', '300')
      return res.status(503).json({
        success: false,
        code: 'MAINTENANCE_MODE',
        message: 'Hệ thống đang bảo trì, vui lòng thử lại sau'
      })
    }
    return next()
  } catch (error) {
    return next(error)
  }
}

module.exports = { systemPolicy }
