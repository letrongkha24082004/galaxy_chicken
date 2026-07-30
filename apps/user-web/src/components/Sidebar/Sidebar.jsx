import { useState, useEffect, useRef, useCallback } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { Home, Users, Bell, MessageCircle, Settings, Calculator, Map, Cloud, Gift, Calendar, Bot, Video, Sun, Moon, Music, Gamepad2, Clock, QrCode, Bookmark } from 'lucide-react'
import Weather from '../Weather/Weather'
import CalculatorModal from '../Calculator/Calculator'
import CalendarModal from '../Calendar/Calendar'
import MapModal from '../Map/Map'
import Chatbot from '../Chatbot/Chatbot'
import SpinWheel from '../SpinWheel/SpinWheel'
import { API_CONFIG } from '../../config/api'
import { authenticatedFetch } from '../../utils/authenticatedFetch'
import './Sidebar.css'

function Sidebar() {
  const navigate = useNavigate()
  const [showWeather, setShowWeather] = useState(false)
  const [showCalculator, setShowCalculator] = useState(false)
  const [showCalendar, setShowCalendar] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const [showChatbot, setShowChatbot] = useState(false)
  const [showSpinWheel, setShowSpinWheel] = useState(false)
  const [integrationCapabilities, setIntegrationCapabilities] = useState({
    weather: false,
    ai: false
  })
  
  // Theme state
  const [isDarkMode, setIsDarkMode] = useState(true)
  const [logoSliderPosition, setLogoSliderPosition] = useState(0) // 0 = left (dark), 120 = right (light)
  const [logoRotation, setLogoRotation] = useState(0) // Góc xoay của logo
  const [isDragging, setIsDragging] = useState(false)
  const dragRef = useRef({ startX: 0, isDragging: false })
  
  // Logo interaction states
  const [chickenMood, setChickenMood] = useState('normal') // normal, happy, excited, sleeping, waving, angry
  const [chickenMessage, setChickenMessage] = useState('')
  const [rageMessage, setRageMessage] = useState('') // Message riêng cho rage mode
  const [clickCount, setClickCount] = useState(0)
  const [isAnimating, setIsAnimating] = useState(false)
  const [eggs, setEggs] = useState([]) // Trứng bay
  const [showRageMode, setShowRageMode] = useState(false) // Chế độ tức giận toàn màn hình

  const greetings = [
    'Cục cục! Chào bạn! 🐔',
    'Hôm nay bạn khỏe không? ✨',
    'Cùng khám phá Galaxy nào! 🌟',
    'Bạn thật tuyệt vời! 💖',
    'Cục cục cục! 🎵',
    'Chào mừng đến Galaxy Chicken! 🚀',
    'Bạn là người bạn tốt nhất! 🌈',
    'Hãy có một ngày tuyệt vời! ☀️'
  ]

  const excitedMessages = [
    'Wow! Bạn thích mình lắm hả! 🥰',
    'Hehe, nhột quá! 😆',
    'Cục cục cục cục! 🎉',
    'Mình bay lên mặt trăng nè! 🌙',
    'Bạn vui quá, mình cũng vui! 💫'
  ]

  const angryMessages = [
    'Cục cục! Cho mình nghỉ một chút! 😤',
    'Ôi, bấm nhiều quá rồi! 🔥',
    'Gà Galaxy đang chóng mặt! 💫',
    'Từ từ thôi bạn ơi! 🐔',
    'Một quãng nghỉ nhé! 🌟'
  ]

  // Ném trứng
  const throwEggs = () => {
    const newEggs = []
    for (let i = 0; i < 5; i++) {
      newEggs.push({
        id: Date.now() + i,
        x: Math.random() * 100 - 50,
        y: Math.random() * 100 - 50,
        rotation: Math.random() * 720 - 360,
        delay: i * 0.1
      })
    }
    setEggs(newEggs)
    
    // Xóa trứng sau animation
    setTimeout(() => setEggs([]), 2000)
  }

  // Theme toggle handlers
  const handleDragStart = (e) => {
    if (isAnimating) return
    e.preventDefault()
    e.stopPropagation()
    
    const clientX = e.type === 'touchstart' ? e.touches[0].clientX : e.clientX
    dragRef.current = { startX: clientX, startPos: logoSliderPosition, isDragging: true }
    setIsDragging(true)
  }

  const handleDragMove = useCallback((e) => {
    if (!dragRef.current.isDragging) return
    
    const clientX = e.type === 'touchmove' ? e.touches[0].clientX : e.clientX
    const diff = clientX - dragRef.current.startX
    const newPosition = Math.max(0, Math.min(120, dragRef.current.startPos + diff))
    setLogoSliderPosition(newPosition)
    // Xoay logo theo hướng kéo (mỗi pixel = 3 độ)
    setLogoRotation(diff * 3)
  }, [])

  const handleDragEnd = useCallback(() => {
    if (!dragRef.current.isDragging) return
    dragRef.current.isDragging = false
    setIsDragging(false)
    setLogoRotation(0) // Reset góc xoay
    
    setLogoSliderPosition(prev => {
      if (prev >= 110) {
        // Kéo hết sang phải - Light mode
        setIsDarkMode(false)
        document.documentElement.setAttribute('data-theme', 'light')
        localStorage.setItem('theme', 'light')
        return 120
      } else if (prev <= 10) {
        // Kéo hết sang trái - Dark mode
        setIsDarkMode(true)
        document.documentElement.setAttribute('data-theme', 'dark')
        localStorage.setItem('theme', 'dark')
        return 0
      } else {
        // Chưa kéo hết - giữ nguyên theme hiện tại, snap về vị trí cũ
        const currentTheme = localStorage.getItem('theme')
        return currentTheme === 'light' ? 120 : 0
      }
    })
  }, [])

  // Global mouse/touch listeners
  useEffect(() => {
    const onMouseMove = (e) => handleDragMove(e)
    const onMouseUp = () => handleDragEnd()
    const onTouchMove = (e) => handleDragMove(e)
    const onTouchEnd = () => handleDragEnd()

    if (isDragging) {
      document.addEventListener('mousemove', onMouseMove)
      document.addEventListener('mouseup', onMouseUp)
      document.addEventListener('touchmove', onTouchMove)
      document.addEventListener('touchend', onTouchEnd)
    }

    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('touchmove', onTouchMove)
      document.removeEventListener('touchend', onTouchEnd)
    }
  }, [isDragging, handleDragMove, handleDragEnd])

  // Load saved theme
  useEffect(() => {
    const savedTheme = localStorage.getItem('theme')
    if (savedTheme === 'light') {
      setIsDarkMode(false)
      setLogoSliderPosition(120)
      document.documentElement.setAttribute('data-theme', 'light')
    } else {
      setIsDarkMode(true)
      setLogoSliderPosition(0)
      document.documentElement.setAttribute('data-theme', 'dark')
    }
  }, [])

  useEffect(() => {
    let active = true
    authenticatedFetch(API_CONFIG.integrations.capabilitiesUrl)
      .then(async (response) => {
        if (!response.ok) return null
        return response.json()
      })
      .then((data) => {
        if (active && data?.success) {
          setIntegrationCapabilities({
            weather: Boolean(data.capabilities?.weather),
            ai: Boolean(data.capabilities?.ai)
          })
        }
      })
      .catch(() => {
        // Optional integrations stay hidden when discovery is unavailable.
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    // Random idle animations
    const idleInterval = setInterval(() => {
      if (chickenMood === 'normal' && !isAnimating) {
        const random = Math.random()
        if (random < 0.1) {
          setChickenMood('sleeping')
          setTimeout(() => setChickenMood('normal'), 3000)
        } else if (random < 0.2) {
          setChickenMood('waving')
          setTimeout(() => setChickenMood('normal'), 2000)
        }
      }
    }, 10000)

    return () => clearInterval(idleInterval)
  }, [chickenMood, isAnimating])

  // Reset click count after inactivity
  useEffect(() => {
    if (clickCount > 0) {
      const timeout = setTimeout(() => setClickCount(0), 3000)
      return () => clearTimeout(timeout)
    }
  }, [clickCount])

  const handleLogoClick = () => {
    setIsAnimating(true)
    const newClickCount = clickCount + 1
    setClickCount(newClickCount)

    if (newClickCount >= 10) {
      // Super angry mode - bay ra giữa màn hình với lửa!
      const msg = angryMessages[Math.floor(Math.random() * angryMessages.length)]
      setChickenMood('angry')
      setChickenMessage(msg)
      setRageMessage(msg) // Lưu message riêng cho rage mode
      setShowRageMode(true)
      throwEggs()
      setClickCount(0)
      
      setTimeout(() => {
        setShowRageMode(false)
        setRageMessage('')
        setChickenMood('normal')
        setChickenMessage('')
        setIsAnimating(false)
      }, 5000)
    } else if (newClickCount >= 5) {
      // Excited mode
      setChickenMood('excited')
      setChickenMessage(excitedMessages[Math.floor(Math.random() * excitedMessages.length)])
      
      setTimeout(() => {
        setChickenMood('normal')
        setChickenMessage('')
        setIsAnimating(false)
      }, 3000)
    } else {
      // Happy mode
      setChickenMood('happy')
      setChickenMessage(greetings[Math.floor(Math.random() * greetings.length)])
      
      setTimeout(() => {
        setChickenMood('normal')
        setChickenMessage('')
        setIsAnimating(false)
      }, 3000)
    }
  }

  const handleLogoHover = () => {
    if (!isAnimating && chickenMood === 'normal') {
      setChickenMood('waving')
    }
  }

  const handleLogoLeave = () => {
    if (!isAnimating && chickenMood === 'waving') {
      setChickenMood('normal')
    }
  }

  const getChickenLogo = () => {
    if (chickenMood === 'angry') {
      return <img src="/chicken-gian.png" alt="Angry Chicken" style={{ width: '40px', height: '40px', objectFit: 'contain' }} />
    }
    return <img src="/chicken.png" alt="Galaxy Chicken" style={{ width: '40px', height: '40px', objectFit: 'contain' }} />
  }

  const menuItems = [
    { icon: Home, label: 'Trang chủ', path: '/' },
    { icon: Video, label: 'GalaxyVideo', path: '/videos' },
    { icon: Users, label: 'Bạn bè', path: '/friends' },
    { icon: Bell, label: 'Thông báo', path: '/notifications' },
    { icon: MessageCircle, label: 'Tin nhắn', path: '/messages' },
    { icon: Settings, label: 'Cài đặt', path: '/settings' },
  ]

  const handleUtilityClick = (id) => {
    switch (id) {
      case 'weather':
        setShowWeather(true)
        break
      case 'calculator':
        setShowCalculator(true)
        break
      case 'calendar':
        setShowCalendar(true)
        break
      case 'map':
        setShowMap(true)
        break
      case 'chatbot':
        setShowChatbot(true)
        break
      case 'spinwheel':
        setShowSpinWheel(true)
        break
      default:
        break
    }
  }

  const utilities = [
    { icon: Calculator, label: 'Máy tính', id: 'calculator', color: '#ff69b4' },
    { icon: Map, label: 'Bản đồ', id: 'map', color: '#4ecdc4' },
    { icon: Cloud, label: 'Thời tiết', id: 'weather', color: '#5dade2' },
    { icon: Gift, label: 'Vòng quay', id: 'spinwheel', color: '#f39c12' },
    { icon: Calendar, label: 'Lịch', id: 'calendar', color: '#9b59b6' },
    { icon: Bot, label: 'Galaxy AI', id: 'chatbot', color: '#e74c3c' },
    // Các tiện ích sẽ phát triển sau
    { icon: Music, label: 'Nhạc', id: 'music', color: '#1db954', comingSoon: true },
    { icon: Gamepad2, label: 'Game', id: 'game', color: '#7c3aed', comingSoon: true },
    { icon: Clock, label: 'Đồng hồ', id: 'clock', color: '#06b6d4', comingSoon: true },
    { icon: QrCode, label: 'QR Code', id: 'qrcode', color: '#84cc16', comingSoon: true },
    { icon: Bookmark, label: 'Ghi chú', id: 'notes', color: '#f97316', comingSoon: true },
  ]
  const visibleUtilities = utilities.filter((utility) => {
    if (utility.id === 'weather') return integrationCapabilities.weather
    if (utility.id === 'chatbot') return integrationCapabilities.ai
    if (utility.id === 'map') return Boolean(API_CONFIG.googleMaps.apiKey)
    return true
  })

  return (
    <>
      <aside className={`sidebar ${isDarkMode ? 'dark-mode' : 'light-mode'}`}>
        {/* Logo Header với Theme Switcher */}
        <div className="logo-header">
          <h1 className="app-name" onClick={() => navigate('/')} style={{ cursor: 'pointer' }}>Galaxy Chicken</h1>
          
          {/* Theme Slider Track */}
          <div className="theme-slider-track">
            <div className="theme-icon left">
              <Moon size={16} />
            </div>
            
            {/* Draggable Logo */}
            <div 
              className={`logo-slider ${chickenMood} ${isDragging ? 'dragging' : ''}`}
              style={{ '--logo-position': `${logoSliderPosition}px` }}
              onMouseDown={handleDragStart}
              onTouchStart={handleDragStart}
              onClick={!isDragging ? handleLogoClick : undefined}
              onMouseEnter={handleLogoHover}
              onMouseLeave={handleLogoLeave}
            >
              <span className="logo-icon" style={{ transform: `rotate(${logoRotation}deg)` }}>{getChickenLogo()}</span>
              {chickenMood === 'excited' && (
                <>
                  <span className="sparkle sparkle-1">⭐</span>
                  <span className="sparkle sparkle-2">💫</span>
                  <span className="sparkle sparkle-3">🌟</span>
                </>
              )}
              {chickenMood === 'angry' && (
                <>
                  <span className="anger-mark anger-1">💢</span>
                  <span className="anger-mark anger-2">🔥</span>
                </>
              )}
              
              {/* Trứng bay */}
              {eggs.map(egg => (
                <span 
                  key={egg.id} 
                  className="flying-egg"
                  style={{
                    '--egg-x': `${egg.x}vw`,
                    '--egg-y': `${egg.y}vh`,
                    '--egg-rotation': `${egg.rotation}deg`,
                    animationDelay: `${egg.delay}s`
                  }}
                >
                  🥚
                </span>
              ))}
            </div>
            
            <div className="theme-icon right">
              <Sun size={16} />
            </div>
          </div>
          
          {chickenMessage && !showRageMode && (
            <div className={`chicken-speech-bubble ${chickenMood === 'angry' ? 'angry-bubble' : ''}`}>
              <span>{chickenMessage}</span>
            </div>
          )}
        </div>

        <nav className="nav-menu">
          {menuItems.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
            >
              <item.icon size={22} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="utilities-section">
          <h3 className="utilities-title">Tiện ích</h3>
          <div className="utilities-scroll-container">
            <div className="utilities-scroll">
              {visibleUtilities.map((util) => (
                <button 
                  key={util.id} 
                  className={`utility-scroll-btn ${util.comingSoon ? 'coming-soon' : ''}`}
                  title={util.comingSoon ? `${util.label} (Sắp ra mắt)` : util.label}
                  onClick={() => !util.comingSoon && handleUtilityClick(util.id)}
                  style={{ '--util-color': util.color }}
                  disabled={util.comingSoon}
                >
                  <div className="utility-icon-wrap">
                    <util.icon size={18} />
                  </div>
                  <span>{util.label}</span>
                  {util.comingSoon && <span className="soon-dot"></span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {showWeather && (
        <Weather
          onClose={() => setShowWeather(false)}
          aiEnabled={integrationCapabilities.ai}
        />
      )}
      {showCalculator && <CalculatorModal onClose={() => setShowCalculator(false)} />}
      {showCalendar && <CalendarModal onClose={() => setShowCalendar(false)} />}
      {showMap && <MapModal onClose={() => setShowMap(false)} />}
      {showChatbot && <Chatbot onClose={() => setShowChatbot(false)} />}
      {showSpinWheel && <SpinWheel onClose={() => setShowSpinWheel(false)} />}
      
      {/* Rage Mode Overlay - Con gà tức giận bay ra giữa màn hình */}
      {showRageMode && (
        <div className="rage-mode-overlay">
          <div className="fire-background">
            {[...Array(20)].map((_, i) => (
              <span key={i} className="fire-particle" style={{ '--delay': `${i * 0.1}s`, '--x': `${Math.random() * 100}%` }}>🔥</span>
            ))}
          </div>
          <div className="rage-chicken">
            <span className="rage-chicken-icon">
              <img src="/chicken-gian.png" alt="Angry Chicken" style={{ width: '150px', height: '150px', objectFit: 'contain' }} />
            </span>
            <div className="rage-aura"></div>
            <div className="rage-flames">
              <span className="flame flame-1">🔥</span>
              <span className="flame flame-2">🔥</span>
              <span className="flame flame-3">🔥</span>
              <span className="flame flame-4">🔥</span>
              <span className="flame flame-5">🔥</span>
            </div>
          </div>
          <div className="rage-message">
            <span>{rageMessage}</span>
          </div>
          {eggs.map(egg => (
            <span 
              key={egg.id} 
              className="rage-egg"
              style={{
                '--egg-x': `${egg.x}vw`,
                '--egg-y': `${egg.y}vh`,
                '--egg-rotation': `${egg.rotation}deg`,
                animationDelay: `${egg.delay}s`
              }}
            >
              🥚
            </span>
          ))}
        </div>
      )}
    </>
  )
}

export default Sidebar
