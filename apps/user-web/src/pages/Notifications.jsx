import React, { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Heart, MessageCircle, UserPlus, Share2, Check, Trash2, Loader } from 'lucide-react'
import { notificationsAPI } from '../services/api'
import { getServerUrl } from '../config/api'
import PullToRefresh from '../components/PullToRefresh/PullToRefresh'
import { NotificationSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import './Notifications.css'

function Notifications() {
  const navigate = useNavigate()
  const toast = useToast()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchNotifications()
  }, [])

  const fetchNotifications = async () => {
    try {
      const data = await notificationsAPI.getAll()
      setNotifications(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy thông báo:', error)
    }
    setLoading(false)
  }

  const handleRefresh = useCallback(async () => {
    await fetchNotifications()
    toast.success('Đã làm mới thông báo')
  }, [])

  const getIcon = (type) => {
    switch (type) {
      case 'like': return <Heart size={18} fill="#ff69b4" color="#ff69b4" />
      case 'comment': return <MessageCircle size={18} color="#4ecdc4" />
      case 'friend_request':
      case 'friend_accepted': return <UserPlus size={18} color="#a855f7" />
      case 'share': return <Share2 size={18} color="#f59e0b" />
      default: return null
    }
  }

  const markAsRead = async (id) => {
    try {
      await notificationsAPI.markAsRead(id)
      setNotifications(notifications.map(n =>
        n.NotificationId === id ? { ...n, IsRead: true } : n
      ))
    } catch (error) {
      console.error('Lỗi đánh dấu đã đọc:', error)
    }
  }

  const markAllAsRead = async () => {
    try {
      await notificationsAPI.markAllAsRead()
      setNotifications(notifications.map(n => ({ ...n, IsRead: true })))
      toast.success('Đã đánh dấu tất cả đã đọc')
    } catch (error) {
      console.error('Lỗi đánh dấu tất cả:', error)
      toast.error('Không thể đánh dấu đã đọc')
    }
  }

  const handleClick = (notification) => {
    if (!notification.IsRead) {
      markAsRead(notification.NotificationId)
    }
    
    // Chuyển trang dựa vào loại thông báo
    if (notification.Type === 'like' || notification.Type === 'comment' || notification.Type === 'share') {
      // Like, comment, share -> chuyển đến bài viết cụ thể
      if (notification.EntityId) {
        navigate(`/?post=${notification.EntityId}`)
      }
    } else if (notification.Type === 'friend_request' || notification.Type === 'friend_accepted') {
      // Lời mời kết bạn -> chuyển đến trang cá nhân người gửi
      navigate(`/profile/${notification.ActorId}`)
    }
  }

  const getAvatarUrl = (notification) => {
    if (notification.ActorAvatar && notification.ActorAvatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${notification.ActorAvatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${notification.ActorId}`
  }

  const formatTime = (dateString) => {
    const date = new Date(dateString)
    const now = new Date()
    const diff = Math.floor((now - date) / 1000)
    
    if (diff < 60) return 'Vừa xong'
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`
    return `${Math.floor(diff / 86400)} ngày trước`
  }

  const unreadCount = notifications.filter(n => !n.IsRead).length

  if (loading) {
    return (
      <div className="notifications-page">
        <div className="notifications-header">
          <h2>Thông báo</h2>
        </div>
        <div className="notifications-list">
          {[1, 2, 3, 4, 5].map(i => <NotificationSkeleton key={i} />)}
        </div>
      </div>
    )
  }

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="notifications-page">
      <div className="notifications-header">
        <h2>Thông báo</h2>
        <button className="mark-all-btn" onClick={markAllAsRead} disabled={unreadCount === 0}>
          <Check size={16} />
          Đánh dấu tất cả đã đọc ({unreadCount})
        </button>
      </div>

      <div className="notifications-list">
        {notifications.length === 0 ? (
          <div className="no-notifications">
            <p>Chưa có thông báo nào</p>
          </div>
        ) : (
          notifications.map(notification => (
            <div
              key={notification.NotificationId}
              className={`notification-item ${!notification.IsRead ? 'unread' : ''}`}
              onClick={() => handleClick(notification)}
            >
              <div className="notification-avatar">
                <img
                  src={getAvatarUrl(notification)}
                  alt={notification.ActorName}
                />
                <span className="notification-icon">{getIcon(notification.Type)}</span>
              </div>
              <div className="notification-content">
                <p>
                  <strong>{notification.ActorName}</strong> {notification.Content}
                </p>
                <span className="notification-time">{formatTime(notification.CreatedAt)}</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
    </PullToRefresh>
  )
}

export default Notifications
