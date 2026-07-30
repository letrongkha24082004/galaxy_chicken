import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { UserMinus, Check, X, Search, Loader, MessageCircle, UserPlus, Users, UserX, Heart } from 'lucide-react'
import { friendsAPI, messagesAPI } from '../services/api'
import { getServerUrl } from '../utils/url'
import PullToRefresh from '../components/PullToRefresh/PullToRefresh'
import { FriendSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import './Friends.css'

function Friends() {
  const navigate = useNavigate()
  const toast = useToast()
  const [activeTab, setActiveTab] = useState('friends')
  const [friends, setFriends] = useState([])
  const [requests, setRequests] = useState([])
  const [suggestions, setSuggestions] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    fetchData()
  }, [])

  const fetchData = async () => {
    try {
      const [friendsData, requestsData, suggestionsData] = await Promise.all([
        friendsAPI.getAll(),
        friendsAPI.getRequests(),
        friendsAPI.getSuggestions(10)
      ])
      setFriends(Array.isArray(friendsData) ? friendsData : [])
      setRequests(Array.isArray(requestsData) ? requestsData : [])
      setSuggestions(Array.isArray(suggestionsData) ? suggestionsData : [])
    } catch (error) {
      console.error('Lỗi lấy dữ liệu:', error)
    }
    setLoading(false)
  }

  const handleRefresh = useCallback(async () => {
    await fetchData()
    toast.success('Đã làm mới danh sách')
  }, [])

  const handleAccept = async (friendshipId) => {
    try {
      await friendsAPI.accept(friendshipId)
      toast.success('Đã chấp nhận lời mời kết bạn')
      if (navigator.vibrate) navigator.vibrate(30)
      fetchData()
    } catch (error) {
      console.error('Lỗi chấp nhận:', error)
      toast.error('Không thể chấp nhận lời mời')
    }
  }

  const handleReject = async (friendshipId) => {
    try {
      await friendsAPI.reject(friendshipId)
      setRequests(requests.filter(r => r.FriendshipId !== friendshipId))
      toast.info('Đã từ chối lời mời kết bạn')
    } catch (error) {
      console.error('Lỗi từ chối:', error)
      toast.error('Không thể từ chối lời mời')
    }
  }

  const handleUnfriend = async (userId) => {
    if (window.confirm('Bạn có chắc muốn hủy kết bạn?')) {
      try {
        await friendsAPI.unfriend(userId)
        setFriends(friends.filter(f => f.UserId !== userId))
        toast.info('Đã hủy kết bạn')
      } catch (error) {
        console.error('Lỗi hủy kết bạn:', error)
        toast.error('Không thể hủy kết bạn')
      }
    }
  }

  const handleSendRequest = async (userId) => {
    try {
      await friendsAPI.sendRequest(userId)
      setSuggestions(suggestions.filter(s => s.UserId !== userId))
      toast.success('Đã gửi lời mời kết bạn')
      if (navigator.vibrate) navigator.vibrate(30)
    } catch (error) {
      console.error('Lỗi gửi lời mời:', error)
      toast.error(error.message || 'Không thể gửi lời mời kết bạn')
    }
  }

  const handleMessage = async (userId) => {
    try {
      const result = await messagesAPI.createConversation(userId)
      navigate(`/messages/${result.conversationId}`)
    } catch (error) {
      console.error('Lỗi tạo conversation:', error)
    }
  }

  const filteredFriends = friends.filter(f =>
    f.FullName?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  if (loading) {
    return (
      <div className="friends-page">
        <div className="friends-header">
          <h2>Bạn bè</h2>
        </div>
        <div className="friends-tabs">
          <button className="tab-btn active">Bạn bè</button>
          <button className="tab-btn">Lời mời</button>
          <button className="tab-btn">Gợi ý</button>
        </div>
        <div className="friends-content">
          <div className="friends-grid">
            {[1, 2, 3, 4, 5, 6].map(i => <FriendSkeleton key={i} />)}
          </div>
        </div>
      </div>
    )
  }

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="friends-page">
      <div className="friends-header">
        <h2>Bạn bè</h2>
        <div className="friends-search">
          <Search size={18} />
          <input
            type="text"
            placeholder="Tìm kiếm bạn bè..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      <div className="friends-tabs">
        <button
          className={`tab-btn ${activeTab === 'friends' ? 'active' : ''}`}
          onClick={() => setActiveTab('friends')}
        >
          Bạn bè ({friends.length})
        </button>
        <button
          className={`tab-btn ${activeTab === 'requests' ? 'active' : ''}`}
          onClick={() => setActiveTab('requests')}
        >
          Lời mời ({requests.length})
        </button>
        <button
          className={`tab-btn ${activeTab === 'suggestions' ? 'active' : ''}`}
          onClick={() => setActiveTab('suggestions')}
        >
          Gợi ý
        </button>
      </div>

      <div className="friends-content">
        {activeTab === 'friends' ? (
          <div className="friends-grid">
            {filteredFriends.length === 0 ? (
              <div className="no-friends">
                <Users size={50} />
                <p>Chưa có bạn bè nào</p>
              </div>
            ) : (
              filteredFriends.map(friend => (
                <div key={friend.UserId} className="friend-card">
                  <img
                    src={friend.Avatar && friend.Avatar !== 'default-avatar.png'
                      ? `${getServerUrl()}/uploads/images/${friend.Avatar}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${friend.UserId}`}
                    alt={friend.FullName}
                    className="friend-avatar"
                    onClick={() => navigate(`/profile/${friend.UserId}`)}
                  />
                  <div className="friend-info">
                    <h4 onClick={() => navigate(`/profile/${friend.UserId}`)}>{friend.FullName}</h4>
                    <span className={friend.IsOnline ? 'online' : ''}>
                      {friend.IsOnline ? 'Đang hoạt động' : 'Offline'}
                    </span>
                  </div>
                  <div className="friend-actions">
                    <button className="message-btn" onClick={() => handleMessage(friend.UserId)} title="Nhắn tin">
                      <MessageCircle size={18} />
                    </button>
                    <button className="unfriend-btn" onClick={() => handleUnfriend(friend.UserId)} title="Hủy kết bạn">
                      <UserMinus size={18} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : activeTab === 'requests' ? (
          <div className="requests-list">
            {requests.length === 0 ? (
              <div className="no-requests">
                <Heart size={50} />
                <p>Không có lời mời kết bạn nào</p>
              </div>
            ) : (
              requests.map(request => (
                <div key={request.FriendshipId} className="request-card">
                  <img
                    src={request.Avatar && request.Avatar !== 'default-avatar.png'
                      ? `${getServerUrl()}/uploads/images/${request.Avatar}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${request.UserId}`}
                    alt={request.FullName}
                    className="friend-avatar"
                    onClick={() => navigate(`/profile/${request.UserId}`)}
                  />
                  <div className="friend-info">
                    <h4 onClick={() => navigate(`/profile/${request.UserId}`)}>{request.FullName}</h4>
                    <span>@{request.Username}</span>
                  </div>
                  <div className="request-actions">
                    <button className="accept-btn" onClick={() => handleAccept(request.FriendshipId)}>
                      <Check size={18} />
                      Chấp nhận
                    </button>
                    <button className="reject-btn" onClick={() => handleReject(request.FriendshipId)}>
                      <X size={18} />
                      Từ chối
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="friends-grid">
            {suggestions.length === 0 ? (
              <div className="no-friends">
                <UserPlus size={50} />
                <p>Không có gợi ý nào</p>
              </div>
            ) : (
              suggestions.map(user => (
                <div key={user.UserId} className="friend-card">
                  <img
                    src={user.Avatar && user.Avatar !== 'default-avatar.png'
                      ? `${getServerUrl()}/uploads/images/${user.Avatar}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.UserId}`}
                    alt={user.FullName}
                    className="friend-avatar"
                    onClick={() => navigate(`/profile/${user.UserId}`)}
                  />
                  <div className="friend-info">
                    <h4 onClick={() => navigate(`/profile/${user.UserId}`)}>{user.FullName}</h4>
                    <span>@{user.Username}</span>
                  </div>
                  <div className="friend-actions">
                    <button className="accept-btn" onClick={() => handleSendRequest(user.UserId)}>
                      <UserPlus size={18} />
                      Kết bạn
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
    </PullToRefresh>
  )
}

export default Friends
