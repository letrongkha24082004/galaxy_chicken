import { getServerUrl } from '../../utils/url'
import { useState, useEffect } from 'react'
import { X, Search, Users, Camera, Check } from 'lucide-react'
import { friendsAPI, messagesAPI } from '../../services/api'
import useAccessibleDialog from '../../hooks/useAccessibleDialog'
import './CreateGroupModal.css'

function CreateGroupModal({ onClose, onGroupCreated }) {
  const dialogRef = useAccessibleDialog(true, onClose)
  const [step, setStep] = useState(1) // 1: chọn thành viên, 2: đặt tên nhóm
  const [friends, setFriends] = useState([])
  const [selectedFriends, setSelectedFriends] = useState([])
  const [searchQuery, setSearchQuery] = useState('')
  const [groupName, setGroupName] = useState('')
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    fetchFriends()
  }, [])

  const fetchFriends = async () => {
    setLoading(true)
    try {
      const data = await friendsAPI.getAll()
      setFriends(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy danh sách bạn bè:', error)
    }
    setLoading(false)
  }

  const toggleFriend = (friend) => {
    if (selectedFriends.find(f => f.UserId === friend.UserId)) {
      setSelectedFriends(selectedFriends.filter(f => f.UserId !== friend.UserId))
    } else {
      setSelectedFriends([...selectedFriends, friend])
    }
  }

  const handleNext = () => {
    if (selectedFriends.length < 2) {
      alert('Vui lòng chọn ít nhất 2 người để tạo nhóm')
      return
    }
    setStep(2)
  }

  const handleCreateGroup = async () => {
    if (!groupName.trim()) {
      alert('Vui lòng nhập tên nhóm')
      return
    }

    setCreating(true)
    try {
      const memberIds = selectedFriends.map(f => f.UserId)
      const result = await messagesAPI.createGroup(groupName, memberIds)
      if (result.conversationId) {
        onGroupCreated(result.conversationId)
        onClose()
      }
    } catch (error) {
      console.error('Lỗi tạo nhóm:', error)
      alert('Không thể tạo nhóm. Vui lòng thử lại.')
    }
    setCreating(false)
  }

  const filteredFriends = friends.filter(f =>
    f.FullName?.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const getAvatarUrl = (user) => {
    if (user?.Avatar && user.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${user.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId || 'default'}`
  }

  return (
    <div className="create-group-overlay" onClick={onClose}>
      <div ref={dialogRef} className="create-group-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Tạo nhóm trò chuyện" tabIndex={-1}>
        <div className="modal-header">
          <h2>{step === 1 ? 'Tạo nhóm chat' : 'Đặt tên nhóm'}</h2>
          <button className="close-btn" onClick={onClose} aria-label="Đóng tạo nhóm">
            <X size={24} aria-hidden="true" />
          </button>
        </div>

        {step === 1 ? (
          <>
            {/* Selected members preview */}
            {selectedFriends.length > 0 && (
              <div className="selected-members">
                {selectedFriends.map(friend => (
                  <div key={friend.UserId} className="selected-member" onClick={() => toggleFriend(friend)}>
                    <img src={getAvatarUrl(friend)} alt="" />
                    <span className="remove-badge">×</span>
                  </div>
                ))}
              </div>
            )}

            {/* Search */}
            <div className="search-box">
              <Search size={18} />
              <input
                type="text"
                placeholder="Tìm kiếm bạn bè..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            {/* Friends list */}
            <div className="friends-list">
              {loading ? (
                <div className="loading">Đang tải...</div>
              ) : filteredFriends.length === 0 ? (
                <div className="no-friends">
                  {searchQuery ? 'Không tìm thấy bạn bè' : 'Chưa có bạn bè'}
                </div>
              ) : (
                filteredFriends.map(friend => (
                  <div
                    key={friend.UserId}
                    className={`friend-item ${selectedFriends.find(f => f.UserId === friend.UserId) ? 'selected' : ''}`}
                    onClick={() => toggleFriend(friend)}
                  >
                    <img src={getAvatarUrl(friend)} alt="" />
                    <div className="friend-info">
                      <h4>{friend.FullName}</h4>
                      <span>@{friend.Username}</span>
                    </div>
                    <div className="checkbox">
                      {selectedFriends.find(f => f.UserId === friend.UserId) && <Check size={16} />}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="modal-footer">
              <span className="selected-count">
                Đã chọn {selectedFriends.length} người
              </span>
              <button
                className="next-btn"
                onClick={handleNext}
                disabled={selectedFriends.length < 2}
              >
                Tiếp theo
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Group info */}
            <div className="group-info-form">
              <div className="group-avatar-placeholder">
                <Users size={40} />
              </div>
              
              <input
                type="text"
                className="group-name-input"
                placeholder="Nhập tên nhóm..."
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                autoFocus
              />

              <div className="members-preview">
                <h4>Thành viên ({selectedFriends.length + 1})</h4>
                <div className="members-avatars">
                  {selectedFriends.slice(0, 5).map(friend => (
                    <img key={friend.UserId} src={getAvatarUrl(friend)} alt="" title={friend.FullName} />
                  ))}
                  {selectedFriends.length > 5 && (
                    <span className="more-count">+{selectedFriends.length - 5}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="modal-footer">
              <button className="back-btn" onClick={() => setStep(1)}>
                Quay lại
              </button>
              <button
                className="create-btn"
                onClick={handleCreateGroup}
                disabled={creating || !groupName.trim()}
              >
                {creating ? 'Đang tạo...' : 'Tạo nhóm'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default CreateGroupModal
