import React, { useState, useEffect } from 'react'
import { X, MapPin, Thermometer, Wind, Droplets, Search, Loader, Bot, Send } from 'lucide-react'
import { API_CONFIG } from '../../config/api'
import { authenticatedFetch as fetch } from '../../utils/authenticatedFetch'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Weather.css'

function Weather({ onClose, aiEnabled = false }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [city, setCity] = useState('Hanoi')
  const [weather, setWeather] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showAI, setShowAI] = useState(false)
  const [aiQuestion, setAiQuestion] = useState('')
  const [aiResponse, setAiResponse] = useState('')
  const [aiLoading, setAiLoading] = useState(false)

  const fetchWeather = async (cityName) => {
    setLoading(true)
    setError('')
    try {
      const response = await fetch(
        `${API_CONFIG.integrations.weatherUrl}?city=${encodeURIComponent(cityName)}`
      )
      const data = await response.json()
      
      if (response.ok && data.success) {
        setWeather(data.weather)
      } else {
        setError(data.message || 'Không thể tải dữ liệu thời tiết')
      }
    } catch (err) {
      console.error('Weather API error:', err)
      setError('Lỗi kết nối. Kiểm tra internet hoặc API key.')
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchWeather(city)
  }, [])

  const handleSearch = (e) => {
    e.preventDefault()
    if (city.trim()) {
      fetchWeather(city)
    }
  }

  const askGeminiAboutWeather = async () => {
    if (!aiQuestion.trim() || !weather) return
    
    setAiLoading(true)
    setAiResponse('')
    try {
      const prompt = `Dựa trên thông tin thời tiết hiện tại ở ${weather.name}: 
        - Nhiệt độ: ${Math.round(weather.main.temp)}°C
        - Mô tả: ${weather.weather[0].description}
        - Độ ẩm: ${weather.main.humidity}%
        - Gió: ${weather.wind.speed} m/s
        
        Câu hỏi của người dùng: ${aiQuestion}
        
        Hãy trả lời ngắn gọn, hữu ích bằng tiếng Việt.`

      const response = await fetch(API_CONFIG.integrations.chatUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ prompt })
      })

      const data = await response.json()
      
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'API Error')
      }

      const botResponse = data.text || 'Xin lỗi, không thể trả lời lúc này.'
      setAiResponse(botResponse)
    } catch (err) {
      console.error('AI Weather error:', err)
      setAiResponse('Lỗi kết nối với AI: ' + err.message)
    }
    setAiLoading(false)
    setAiQuestion('')
  }

  const getWeatherIcon = (icon) => {
    return `https://openweathermap.org/img/wn/${icon}@2x.png`
  }

  return (
    <div className="weather-modal-overlay" onClick={onClose}>
      <div ref={dialogRef} className="weather-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Thời tiết" tabIndex={-1}>
        <button className="close-btn" onClick={onClose} aria-label="Đóng thời tiết">
          <X size={22} aria-hidden="true" />
        </button>

        <h2 className="weather-title">🌤️ Thời tiết</h2>

        <form className="weather-search" onSubmit={handleSearch}>
          <input
            type="text"
            placeholder="Nhập tên thành phố..."
            value={city}
            onChange={(e) => setCity(e.target.value)}
          />
          <button type="submit" aria-label="Tìm thời tiết">
            <Search size={18} aria-hidden="true" />
          </button>
        </form>

        {loading && (
          <div className="weather-loading">
            <Loader className="spinner" size={30} />
          </div>
        )}

        {error && <p className="weather-error">{error}</p>}

        {weather && !loading && (
          <div className="weather-content">
            <div className="weather-main">
              <div className="weather-location">
                <MapPin size={18} />
                <span>{weather.name}, {weather.sys.country}</span>
              </div>
              <div className="weather-temp">
                <img src={getWeatherIcon(weather.weather[0].icon)} alt="weather" />
                <span className="temp-value">{Math.round(weather.main.temp)}°C</span>
              </div>
              <p className="weather-desc">{weather.weather[0].description}</p>
            </div>

            <div className="weather-details">
              <div className="detail-item">
                <Thermometer size={20} />
                <div>
                  <span>Cảm giác như</span>
                  <strong>{Math.round(weather.main.feels_like)}°C</strong>
                </div>
              </div>
              <div className="detail-item">
                <Droplets size={20} />
                <div>
                  <span>Độ ẩm</span>
                  <strong>{weather.main.humidity}%</strong>
                </div>
              </div>
              <div className="detail-item">
                <Wind size={20} />
                <div>
                  <span>Gió</span>
                  <strong>{weather.wind.speed} m/s</strong>
                </div>
              </div>
            </div>

            {aiEnabled && (
              <button className="ai-toggle-btn" onClick={() => setShowAI(!showAI)}>
                <Bot size={18} />
                Hỏi AI về thời tiết
              </button>
            )}

            {aiEnabled && showAI && (
              <div className="ai-section">
                <div className="ai-input-wrapper">
                  <input
                    type="text"
                    placeholder="Hỏi AI về thời tiết... (VD: Nên mặc gì?)"
                    value={aiQuestion}
                    onChange={(e) => setAiQuestion(e.target.value)}
                    onKeyPress={(e) => e.key === 'Enter' && askGeminiAboutWeather()}
                  />
                  <button onClick={askGeminiAboutWeather} disabled={aiLoading}>
                    {aiLoading ? <Loader className="spinner" size={16} /> : <Send size={16} />}
                  </button>
                </div>
                {aiResponse && (
                  <div className="ai-response">
                    <Bot size={16} />
                    <p>{aiResponse}</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default Weather
