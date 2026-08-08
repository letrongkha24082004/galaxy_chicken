import { useState, useEffect, useCallback, useRef } from 'react'
import { Search, Bell, MessageCircle, Settings, Zap } from 'lucide-react'
import { useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { usersAPI } from '../../services/api'
import { getServerUrl } from '../../utils/url'
import Weather from '../Weather/Weather'
import CalculatorModal from '../Calculator/Calculator'
import CalendarModal from '../Calendar/Calendar'
import MapModal from '../Map/Map'
import Chatbot from '../Chatbot/Chatbot'
import SpinWheel from '../SpinWheel/SpinWheel'
import ChickenRageOverlay, {
  getRandomChickenRageMessage,
  useChickenRage
} from '../ChickenRageOverlay/ChickenRageOverlay'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './Header.css'

function Header() {
  const { user } = useAuth()
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [showResults, setShowResults] = useState(false)
  const [showMobileSearch, setShowMobileSearch] = useState(false)
  const [showUtilities, setShowUtilities] = useState(false)
  // Utility modals
  const [showWeather, setShowWeather] = useState(false)
  const [showCalculator, setShowCalculator] = useState(false)
  const [showCalendar, setShowCalendar] = useState(false)
  const [showMap, setShowMap] = useState(false)
  const [showChatbot, setShowChatbot] = useState(false)
  const [showSpinWheel, setShowSpinWheel] = useState(false)
  const navigate = useNavigate()
  const searchRequestId = useRef(0)
  const mobileSearchDialogRef = useAccessibleDialog(showMobileSearch, () => setShowMobileSearch(false))
  const utilitiesDialogRef = useAccessibleDialog(showUtilities, () => setShowUtilities(false))

  const runSearch = useCallback(async (query) => {
    const normalizedQuery = query.trim()
    if (normalizedQuery.length < 2) {
      setSearchResults([])
      setShowResults(false)
      return
    }

    const requestId = ++searchRequestId.current
    try {
      const results = await usersAPI.search(normalizedQuery)
      if (requestId !== searchRequestId.current) return
      setSearchResults(Array.isArray(results) ? results : [])
      setShowResults(true)
    } catch (error) {
      if (requestId === searchRequestId.current) {
        console.error('Lỗi tìm kiếm:', error)
      }
    }
  }, [])

  useEffect(() => {
    if (searchQuery.trim().length < 2) {
      searchRequestId.current += 1
      setSearchResults([])
      setShowResults(false)
      return undefined
    }

    const debounce = setTimeout(() => runSearch(searchQuery), 300)
    return () => clearTimeout(debounce)
  }, [searchQuery, runSearch])

  const handleSearch = (e) => {
    e.preventDefault()
    runSearch(searchQuery)
  }

  const handleSearchChange = (e) => {
    setSearchQuery(e.target.value)
  }

  const handleResultClick = (userId) => {
    setShowResults(false)
    setSearchQuery('')
    setShowMobileSearch(false)
    navigate(`/profile/${userId}`)
  }

  const chickenMessages = [
    'Cục cục! Chào bạn! 🐔',
    'Hôm nay bạn khỏe không? ✨',
    'Cùng khám phá Galaxy nào! 🌟',
    'Bạn thật tuyệt vời! 💖',
    'Cục cục cục! 🎵'
  ]

  const [chickenClickCount, setChickenClickCount] = useState(0)
  const [chickenSpeech, setChickenSpeech] = useState('')
  const [showChickenSpeech, setShowChickenSpeech] = useState(false)
  const {
    isRaging,
    rageMessage,
    rageEggs,
    triggerRage,
    dismissRage
  } = useChickenRage()

  const handleChickenClick = () => {
    const newCount = chickenClickCount + 1
    setChickenClickCount(newCount)

    if (newCount >= 10) {
      setShowChickenSpeech(false)
      triggerRage(getRandomChickenRageMessage())
      setChickenClickCount(0)
      return
    }

    const msg = chickenMessages[Math.floor(Math.random() * chickenMessages.length)]
    setChickenSpeech(msg)
    setShowChickenSpeech(true)

    setTimeout(() => setShowChickenSpeech(false), 2000)
  }

  return (
    <>
      <header className="header">
        {/* Mobile Logo */}
        <div className="header-logo mobile-only">
          <button
            type="button"
            className="logo-chicken"
            onClick={handleChickenClick}
            aria-label="Chào Galaxy Chicken"
          >
            <img src="/chicken.png" alt="" aria-hidden="true" />
          </button>
          <Link to="/" className="app-title">Galaxy Chicken</Link>
        </div>

        {/* Desktop Search */}
        <div className="search-container desktop-only">
          <form className="search-bar" onSubmit={handleSearch}>
            <Search size={20} className="search-icon" />
            <input
              type="text"
              placeholder="Tìm kiếm bạn bè..."
              aria-label="Tìm kiếm bạn bè"
              value={searchQuery}
              onChange={handleSearchChange}
              onFocus={() => searchResults.length > 0 && setShowResults(true)}
              onBlur={() => setTimeout(() => setShowResults(false), 200)}
            />
          </form>
          
          {showResults && searchResults.length > 0 && (
            <div className="search-results" role="listbox" aria-label="Kết quả tìm kiếm">
              {searchResults.map(result => (
                <div 
                  key={result.UserId} 
                  className="search-result-item"
                  onClick={() => handleResultClick(result.UserId)}
                  role="option"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') handleResultClick(result.UserId)
                  }}
                >
                  <img 
                    src={result.Avatar && result.Avatar !== 'default-avatar.png'
                      ? `${getServerUrl()}/uploads/images/${result.Avatar}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${result.UserId}`}
                    alt={result.FullName}
                  />
                  <div>
                    <span className="result-name">{result.FullName}</span>
                    <span className="result-username">@{result.Username}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="header-actions">
          {/* Mobile Search Button */}
          <button className="header-icon mobile-only" onClick={() => setShowMobileSearch(true)} aria-label="Mở tìm kiếm">
            <Search size={18} aria-hidden="true" />
          </button>
          
          {/* Mobile Utilities Button */}
          <button className="header-icon mobile-only" onClick={() => setShowUtilities(true)} aria-label="Mở tiện ích">
            <Zap size={18} aria-hidden="true" />
          </button>

          {/* Desktop Buttons */}
          <button className="header-btn desktop-only" onClick={() => navigate('/notifications')} aria-label="Thông báo">
            <Bell size={22} />
          </button>
          <button className="header-btn desktop-only" onClick={() => navigate('/messages')} aria-label="Tin nhắn">
            <MessageCircle size={22} />
          </button>
          <button className="header-btn desktop-only" onClick={() => navigate('/settings')} aria-label="Cài đặt">
            <Settings size={22} />
          </button>
          <button className="user-avatar desktop-only" onClick={() => navigate(`/profile/${user?.UserId}`)} title="Trang cá nhân" aria-label="Trang cá nhân">
            <img 
              src={user?.Avatar && user.Avatar !== 'default-avatar.png'
                ? `${getServerUrl()}/uploads/images/${user.Avatar}`
                : `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId}`}
              alt="Avatar" 
            />
          </button>
        </div>
      </header>

      {/* Chicken Speech Bubble */}
      {showChickenSpeech && (
        <div className="chicken-speech">{chickenSpeech}</div>
      )}

      <ChickenRageOverlay
        open={isRaging}
        message={rageMessage}
        eggs={rageEggs}
        onDismiss={dismissRage}
      />

      {/* Mobile Search Modal */}
      {showMobileSearch && (
        <div className="mobile-search-modal" onClick={() => setShowMobileSearch(false)}>
          <div ref={mobileSearchDialogRef} className="mobile-search-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Tìm kiếm bạn bè" tabIndex={-1}>
            <form className="mobile-search-form" onSubmit={handleSearch}>
              <Search size={20} />
              <input
                type="text"
                placeholder="Tìm kiếm bạn bè..."
                aria-label="Tìm kiếm bạn bè"
                value={searchQuery}
                onChange={handleSearchChange}
                autoFocus
              />
              <button type="button" onClick={() => setShowMobileSearch(false)} aria-label="Đóng tìm kiếm">✕</button>
            </form>
            {searchResults.length > 0 && (
              <div className="mobile-search-results">
                {searchResults.map(result => (
                  <div 
                    key={result.UserId} 
                    className="search-result-item"
                    onClick={() => handleResultClick(result.UserId)}
                  >
                    <img 
                      src={result.Avatar && result.Avatar !== 'default-avatar.png'
                        ? `${getServerUrl()}/uploads/images/${result.Avatar}`
                        : `https://api.dicebear.com/7.x/avataaars/svg?seed=${result.UserId}`}
                      alt={result.FullName}
                    />
                    <div>
                      <span className="result-name">{result.FullName}</span>
                      <span className="result-username">@{result.Username}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Utilities Modal */}
      {showUtilities && (
        <div className="mobile-utilities-modal" onClick={() => setShowUtilities(false)}>
          <div ref={utilitiesDialogRef} className="mobile-utilities-content" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="mobile-utilities-title" tabIndex={-1}>
            <div className="utilities-header">
              <h3 id="mobile-utilities-title">⚡ Tiện ích</h3>
              <button onClick={() => setShowUtilities(false)} aria-label="Đóng tiện ích">✕</button>
            </div>
            <div className="utilities-grid">
              <button className="utility-card" onClick={() => { setShowUtilities(false); navigate('/wallet') }}>
                <span className="utility-icon">💰</span>
                <span>Ví Galaxy</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); navigate('/premium') }}>
                <span className="utility-icon">💎</span>
                <span>Premium</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowSpinWheel(true) }}>
                <span className="utility-icon">🎁</span>
                <span>Vòng quay</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); navigate('/ads-manager') }}>
                <span className="utility-icon">📢</span>
                <span>Quảng cáo</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowCalculator(true) }}>
                <span className="utility-icon">🧮</span>
                <span>Máy tính</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowWeather(true) }}>
                <span className="utility-icon">🌤️</span>
                <span>Thời tiết</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowMap(true) }}>
                <span className="utility-icon">🗺️</span>
                <span>Bản đồ</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowCalendar(true) }}>
                <span className="utility-icon">📅</span>
                <span>Lịch</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); setShowChatbot(true) }}>
                <span className="utility-icon">🤖</span>
                <span>Galaxy AI</span>
              </button>
              <button className="utility-card" onClick={() => { setShowUtilities(false); navigate('/settings') }}>
                <span className="utility-icon">⚙️</span>
                <span>Cài đặt</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Utility Modals */}
      {showWeather && <Weather onClose={() => setShowWeather(false)} />}
      {showCalculator && <CalculatorModal onClose={() => setShowCalculator(false)} />}
      {showCalendar && <CalendarModal onClose={() => setShowCalendar(false)} />}
      {showMap && <MapModal onClose={() => setShowMap(false)} />}
      {showChatbot && <Chatbot onClose={() => setShowChatbot(false)} />}
      {showSpinWheel && <SpinWheel onClose={() => setShowSpinWheel(false)} />}
    </>
  )
}

export default Header
