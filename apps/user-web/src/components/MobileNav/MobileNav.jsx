import { NavLink, useLocation } from 'react-router-dom'
import { Home, Video, Users, Bell, MessageCircle, User } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useSocket } from '../../context/SocketContext'
import { useState, useEffect, useCallback, useRef } from 'react'
import { notificationsAPI, messagesAPI } from '../../services/api'
import { calculateUnreadMessages } from '../../utils/mobileExperience'
import './MobileNav.css'

function MobileNav() {
  const { user } = useAuth()
  const { socket } = useSocket()
  const location = useLocation()
  const [unreadNotifications, setUnreadNotifications] = useState(0)
  const [unreadMessages, setUnreadMessages] = useState(0)
  const pathnameRef = useRef(location.pathname)

  useEffect(() => {
    pathnameRef.current = location.pathname
  }, [location.pathname])

  // Fetch unread counts
  const fetchUnreadCounts = useCallback(async () => {
    try {
      const [notifData, convData] = await Promise.all([
        notificationsAPI.getUnreadCount().catch(() => ({ count: 0 })),
        messagesAPI.getConversations().catch(() => [])
      ])
      
      setUnreadNotifications(notifData?.count || 0)
      
      // Calculate unread messages from conversations
      setUnreadMessages(calculateUnreadMessages(convData))
    } catch (error) {
      console.error('Error fetching unread counts:', error)
    }
  }, [])

  useEffect(() => {
    if (!user) return undefined

    fetchUnreadCounts()

    const handleNotification = () => {
      setUnreadNotifications(prev => prev + 1)
      if (navigator.vibrate) navigator.vibrate(50)
    }

    const handleMessage = () => {
      if (!pathnameRef.current.startsWith('/messages')) {
        setUnreadMessages(prev => prev + 1)
        if (navigator.vibrate) navigator.vibrate(50)
      }
    }

    socket?.on('new_notification', handleNotification)
    socket?.on('new_message', handleMessage)

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        fetchUnreadCounts()
      }
    }

    // Socket handles real-time updates; this is only a low-frequency safety net.
    const interval = setInterval(refreshWhenVisible, 60000)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('online', refreshWhenVisible)

    return () => {
      socket?.off('new_notification', handleNotification)
      socket?.off('new_message', handleMessage)
      clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('online', refreshWhenVisible)
    }
  }, [user, socket, fetchUnreadCounts])

  // Reset notification badge when visiting notifications page
  useEffect(() => {
    if (location.pathname === '/notifications') {
      setUnreadNotifications(0)
    }
    if (location.pathname.startsWith('/messages')) {
      setUnreadMessages(0)
    }
  }, [location.pathname])
  
  const navItems = [
    { icon: Home, path: '/', label: 'Trang chủ', exact: true },
    { icon: Video, path: '/videos', label: 'Video' },
    { icon: Users, path: '/friends', label: 'Bạn bè' },
    { icon: Bell, path: '/notifications', label: 'Thông báo', badge: unreadNotifications },
    { icon: MessageCircle, path: '/messages', label: 'Tin nhắn', badge: unreadMessages },
    { icon: User, path: user ? `/profile/${user.UserId}` : '/profile', label: 'Cá nhân' },
  ]

  // Check if path is active
  const isPathActive = (path, exact) => {
    if (exact) return location.pathname === path
    return location.pathname.startsWith(path)
  }

  // Handle nav click with haptic feedback
  const handleNavClick = () => {
    if (navigator.vibrate) navigator.vibrate(10)
  }

  return (
    <nav className="mobile-bottom-nav" aria-label="Điều hướng chính trên điện thoại">
      {navItems.map(item => (
        <NavLink 
          key={item.path} 
          to={item.path} 
          className={`mobile-nav-item ${isPathActive(item.path, item.exact) ? 'active' : ''}`}
          onClick={handleNavClick}
          aria-label={`${item.label}${item.badge > 0 ? `, ${item.badge} chưa đọc` : ''}`}
        >
          <item.icon size={24} aria-hidden="true" />
          <span aria-hidden="true">{item.label}</span>
          {item.badge > 0 && (
            <span className="nav-badge" aria-hidden="true">
              {item.badge > 99 ? '99+' : item.badge}
            </span>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

export default MobileNav
