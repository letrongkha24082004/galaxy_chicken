const express = require('express')
const authMiddleware = require('../middleware/auth')
const { createRateLimiter } = require('../middleware/rateLimit')
const { getEnv } = require('../config/env')

const router = express.Router()
const integrationLimiter = createRateLimiter('search')

router.get('/capabilities', authMiddleware, (req, res) => {
  const integrations = getEnv().integrations
  res.json({
    success: true,
    capabilities: {
      weather: Boolean(integrations.openWeatherApiKey),
      ai: Boolean(integrations.geminiApiKey)
    }
  })
})

router.get('/weather', authMiddleware, integrationLimiter, async (req, res) => {
  const city = String(req.query.city || '').trim()
  if (!city || city.length > 100) {
    return res.status(400).json({
      success: false,
      message: 'Tên địa điểm không hợp lệ'
    })
  }

  const apiKey = getEnv().integrations.openWeatherApiKey
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      message: 'Dịch vụ thời tiết chưa được cấu hình'
    })
  }

  try {
    const url = new URL('https://api.openweathermap.org/data/2.5/weather')
    url.searchParams.set('q', city)
    url.searchParams.set('appid', apiKey)
    url.searchParams.set('units', 'metric')
    url.searchParams.set('lang', 'vi')

    const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
    const data = await response.json()
    if (!response.ok) {
      return res.status(response.status === 404 ? 404 : 502).json({
        success: false,
        message: response.status === 404
          ? 'Không tìm thấy địa điểm'
          : 'Không thể lấy dữ liệu thời tiết'
      })
    }
    return res.json({ success: true, weather: data })
  } catch (error) {
    if (error.name === 'TimeoutError') {
      return res.status(504).json({
        success: false,
        message: 'Dịch vụ thời tiết phản hồi quá chậm'
      })
    }
    return res.status(502).json({
      success: false,
      message: 'Không thể kết nối dịch vụ thời tiết'
    })
  }
})

router.post('/ai/chat', authMiddleware, integrationLimiter, async (req, res) => {
  const prompt = String(req.body.prompt || '').trim()
  if (!prompt || prompt.length > 8000) {
    return res.status(400).json({
      success: false,
      message: 'Nội dung yêu cầu không hợp lệ'
    })
  }

  const apiKey = getEnv().integrations.geminiApiKey
  if (!apiKey) {
    return res.status(503).json({
      success: false,
      message: 'Galaxy AI chưa được cấu hình'
    })
  }

  try {
    const url = new URL(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent'
    )
    url.searchParams.set('key', apiKey)

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.7,
          maxOutputTokens: 500
        }
      }),
      signal: AbortSignal.timeout(20000)
    })
    const data = await response.json()

    if (!response.ok) {
      console.error('Gemini request failed:', response.status)
      return res.status(502).json({
        success: false,
        message: 'Galaxy AI tạm thời không khả dụng'
      })
    }

    const text = data.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) {
      return res.status(502).json({
        success: false,
        message: 'Galaxy AI không trả về nội dung'
      })
    }
    return res.json({ success: true, text })
  } catch (error) {
    if (error.name === 'TimeoutError') {
      return res.status(504).json({
        success: false,
        message: 'Galaxy AI phản hồi quá chậm'
      })
    }
    return res.status(502).json({
      success: false,
      message: 'Không thể kết nối Galaxy AI'
    })
  }
})

module.exports = router
