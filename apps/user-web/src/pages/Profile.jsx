import { getServerUrl, getAvatarUrl, getMediaUrl, getCoverUrl } from '../utils/url'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { 
  Camera, Edit3, Heart, MessageCircle, MoreHorizontal, 
  UserPlus, MessageSquare, Loader, UserCheck, 
  X, Check, Trash2, Globe, Lock, Users, UserX, 
  Send, Image as ImageIcon, Briefcase, MapPin, Mail, Calendar, Info
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { usersAPI, postsAPI, friendsAPI, messagesAPI, uploadAPI } from '../services/api'
import PullToRefresh from '../components/PullToRefresh/PullToRefresh'
import { ProfileHeaderSkeleton, PostSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import './Profile.css'

function Profile() {
  const { userId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const { user: currentUser, refreshUser } = useAuth()
  const [profile, setProfile] = useState(null)
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [isEditing, setIsEditing] = useState(false)
  const [editForm, setEditForm] = useState({})
  const [friendStatus, setFriendStatus] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [friendsList, setFriendsList] = useState([])
  const [showImageViewer, setShowImageViewer] = useState(null)
  const [postMenuOpen, setPostMenuOpen] = useState(null)
  const [showComments, setShowComments] = useState({})
  const [comments, setComments] = useState({})
  const [newComment, setNewComment] = useState({})
  const [activeTab, setActiveTab] = useState('posts')
  const [showPhotoMenu, setShowPhotoMenu] = useState(false)
  
  const avatarInputRef = useRef(null)
  const coverInputRef = useRef(null)
  const editDialogRef = useAccessibleDialog(isEditing, () => setIsEditing(false))
  const imageDialogRef = useAccessibleDialog(Boolean(showImageViewer), () => setShowImageViewer(null))

  const isOwnProfile = userId === 'me' || userId === String(currentUser?.UserId)

  useEffect(() => {
    fetchProfile()
  }, [userId])

  const fetchProfile = async () => {
    setLoading(true)
    try {
      if (isOwnProfile) {
        setProfile(currentUser)
        setEditForm({
          fullName: currentUser?.FullName || '',
          bio: currentUser?.Bio || '',
          location: currentUser?.Location || '',
          workplace: currentUser?.Workplace || ''
        })
      } else {
        const profileData = await usersAPI.getProfile(userId)
        setProfile(profileData)
        
        const friends = await friendsAPI.getAll()
        const isFriend = friends.some(f => f.UserId === parseInt(userId))
        if (isFriend) {
          setFriendStatus('friend')
        } else {
          const sentRequests = await friendsAPI.getSentRequests()
          const isPending = sentRequests.some(r => r.UserId === parseInt(userId))
          setFriendStatus(isPending ? 'pending' : 'none')
        }
      }
      
      const friendsData = await friendsAPI.getAll()
      setFriendsList(friendsData || [])
      
      const targetUserId = isOwnProfile ? currentUser?.UserId : parseInt(userId)
      const postsData = await postsAPI.getUserPosts(targetUserId)
      setPosts(Array.isArray(postsData) ? postsData : [])
    } catch (error) {
      console.error('Lỗi lấy profile:', error)
    }
    setLoading(false)
  }

  const handleSaveProfile = async () => {
    try {
      await usersAPI.updateProfile(editForm)
      await refreshUser()
      setProfile(prev => ({ ...prev, ...editForm, FullName: editForm.fullName, Bio: editForm.bio }))
      setIsEditing(false)
    } catch (error) {
      alert('Không thể cập nhật thông tin')
    }
  }

  const handleAvatarChange = async (e) => {
    const file = e.target.files[0]
    if (!file || !file.type.startsWith('image/')) return
    setUploading(true)
    try {
      const uploadResult = await uploadAPI.uploadFile(file)
      if (uploadResult.success && uploadResult.file) {
        await usersAPI.updateAvatar(uploadResult.file.FileName)
        await refreshUser()
        setProfile(prev => ({ ...prev, Avatar: uploadResult.file.FileName }))
      }
    } catch (error) {
      console.error('Lỗi upload avatar:', error)
    }
    setUploading(false)
    e.target.value = ''
  }

  const handleCoverChange = async (e) => {
    const file = e.target.files[0]
    if (!file || !file.type.startsWith('image/')) return
    setUploading(true)
    try {
      const uploadResult = await uploadAPI.uploadFile(file)
      if (uploadResult.success && uploadResult.file) {
        await usersAPI.updateCover(uploadResult.file.FileName)
        await refreshUser()
        setProfile(prev => ({ ...prev, CoverImage: uploadResult.file.FileName }))
      }
    } catch (error) {
      console.error('Lỗi upload cover:', error)
    }
    setUploading(false)
    e.target.value = ''
  }

  const handleAddFriend = async () => {
    try {
      const result = await friendsAPI.sendRequest(userId)
      if (result.friendshipId) setFriendStatus('pending')
    } catch (error) {
      console.error('Lỗi gửi lời mời:', error)
    }
  }

  const handleUnfriend = async () => {
    if (!window.confirm('Bạn có chắc muốn hủy kết bạn?')) return
    try {
      await friendsAPI.unfriend(userId)
      setFriendStatus('none')
    } catch (error) {
      console.error('Lỗi hủy kết bạn:', error)
    }
  }

  const handleMessage = async () => {
    try {
      const result = await messagesAPI.createConversation(userId)
      navigate(`/messages/${result.conversationId}`)
    } catch (error) {
      console.error('Lỗi tạo conversation:', error)
    }
  }

  const handleLikePost = async (postId) => {
    try {
      const result = await postsAPI.toggleLike(postId)
      setPosts(posts.map(post => {
        if (post.PostId === postId) {
          return { ...post, IsLiked: result.liked ? 1 : 0, ReactionCount: result.likesCount }
        }
        return post
      }))
    } catch (error) {
      console.error('Lỗi like:', error)
    }
  }

  const handleDeletePost = async (postId) => {
    if (!window.confirm('Bạn có chắc muốn xóa bài viết này?')) return
    try {
      await postsAPI.delete(postId)
      setPosts(prev => prev.filter(p => p.PostId !== postId))
      setPostMenuOpen(null)
    } catch (error) {
      console.error('Lỗi xóa bài:', error)
    }
  }

  const toggleComments = async (postId) => {
    if (showComments[postId]) {
      setShowComments({ ...showComments, [postId]: false })
    } else {
      setShowComments({ ...showComments, [postId]: true })
      try {
        const data = await postsAPI.getComments(postId)
        setComments({ ...comments, [postId]: data })
      } catch (error) {
        console.error('Lỗi lấy comments:', error)
      }
    }
  }

  const handleAddComment = async (postId) => {
    if (!newComment[postId]?.trim()) return
    try {
      const result = await postsAPI.addComment(postId, newComment[postId])
      if (result.success && result.comment) {
        setComments(prev => ({ ...prev, [postId]: [...(prev[postId] || []), result.comment] }))
        setNewComment({ ...newComment, [postId]: '' })
        setPosts(posts.map(post => post.PostId === postId ? { ...post, CommentCount: (post.CommentCount || 0) + 1 } : post))
      }
    } catch (error) {
      console.error('Lỗi thêm comment:', error)
    }
  }

  const formatTime = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    date.setHours(date.getHours() - 7)
    const now = new Date()
    const diff = Math.floor((now - date) / 1000)
    if (diff < 60) return 'Vừa xong'
    if (diff < 3600) return `${Math.floor(diff / 60)} phút`
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ`
    return date.toLocaleDateString('vi-VN')
  }

  const getAvatarUrl = (user) => {
    if (user?.Avatar && user.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${user.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId || user?.FullName}`
  }

  const getCoverUrl = (user) => {
    if (user?.CoverImage && user.CoverImage !== 'default-cover.png') {
      return `${getServerUrl()}/uploads/images/${user.CoverImage}`
    }
    return 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=1200&h=400&fit=crop'
  }

  if (loading) {
    return <div className="profile-page loading"><Loader className="spinner" size={40} /></div>
  }

  if (!profile) {
    return (
      <div className="profile-page">
        <div className="pf-not-found"><UserX size={60} /><h2>Không tìm thấy người dùng</h2></div>
      </div>
    )
  }

  return (
    <div className="profile-page">
      {uploading && (
        <div className="pf-upload-overlay"><Loader className="spinner" size={40} /><p>Đang tải lên...</p></div>
      )}
      
      <input type="file" ref={avatarInputRef} onChange={handleAvatarChange} accept="image/*" hidden />
      <input type="file" ref={coverInputRef} onChange={handleCoverChange} accept="image/*" hidden />
      
      {/* Header */}
      <div className="pf-header">
        <div className="pf-avatar-wrap">
          <img src={getAvatarUrl(profile)} alt={profile.FullName} className="pf-avatar" onClick={() => setShowImageViewer(getAvatarUrl(profile))} />
        </div>
        
        <div className="pf-cover">
          <img src={getCoverUrl(profile)} alt="Cover" />
          
          {/* Name overlay on cover */}
          <div className="pf-name-overlay">
            <h2>{profile.FullName}</h2>
            <span><Users size={14} /> {friendsList.length} bạn bè</span>
          </div>
          
          {isOwnProfile && (
            <div className="pf-photo-menu-wrap">
              <button className="pf-photo-btn" onClick={() => setShowPhotoMenu(!showPhotoMenu)}>
                <Camera size={14} />
              </button>
              {showPhotoMenu && (
                <div className="pf-photo-dropdown">
                  <button onClick={() => { avatarInputRef.current?.click(); setShowPhotoMenu(false); }}>
                    <ImageIcon size={14} /> Đổi ảnh đại diện
                  </button>
                  <button onClick={() => { coverInputRef.current?.click(); setShowPhotoMenu(false); }}>
                    <ImageIcon size={14} /> Đổi ảnh bìa
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Navbar */}
      <div className="pf-navbar">
        <div className="pf-tabs">
          <div className={`pf-tab ${activeTab === 'posts' ? 'active' : ''}`} onClick={() => setActiveTab('posts')}>Bài viết</div>
          <div className={`pf-tab ${activeTab === 'about' ? 'active' : ''}`} onClick={() => setActiveTab('about')}>Giới thiệu</div>
          <div className={`pf-tab ${activeTab === 'photos' ? 'active' : ''}`} onClick={() => setActiveTab('photos')}>Ảnh</div>
          <div className={`pf-tab ${activeTab === 'videos' ? 'active' : ''}`} onClick={() => setActiveTab('videos')}>Video</div>
          <div className={`pf-tab ${activeTab === 'friends' ? 'active' : ''}`} onClick={() => setActiveTab('friends')}>Bạn bè</div>
        </div>
        
        <div className="pf-actions">
          {isOwnProfile ? (
            <button className="pf-btn-secondary" onClick={() => setIsEditing(true)}>
              <Edit3 size={14} /> Sửa
            </button>
          ) : (
            <>
              {friendStatus === 'friend' ? (
                <div className="pf-friend-dropdown">
                  <button className="pf-btn-secondary"><UserCheck size={14} /> Bạn bè</button>
                  <div className="pf-dropdown-menu">
                    <button onClick={handleUnfriend}><UserX size={14} /> Hủy kết bạn</button>
                  </div>
                </div>
              ) : friendStatus === 'pending' ? (
                <button className="pf-btn-secondary">Đã gửi</button>
              ) : (
                <button className="pf-btn-primary" onClick={handleAddFriend}><UserPlus size={14} /> Kết bạn</button>
              )}
              <button className="pf-btn-secondary" onClick={handleMessage} aria-label={`Nhắn tin cho ${profile.FullName}`}><MessageSquare size={14} aria-hidden="true" /></button>
            </>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="pf-content">
        {activeTab === 'posts' && (
          <div className="pf-posts-scroll">
            {posts.length === 0 ? (
              <div className="pf-empty">
                <ImageIcon size={40} />
                <p>Chưa có bài viết</p>
              </div>
            ) : (
              posts.map(post => (
                <div key={post.PostId} className="pf-post">
                  <div className="pf-post-header">
                    <img src={getAvatarUrl(profile)} alt="" />
                    <div className="pf-post-info">
                      <h4>{profile.FullName}</h4>
                      <span>{formatTime(post.CreatedAt)} · {post.Privacy === 'public' ? <Globe size={10} /> : <Lock size={10} />}</span>
                    </div>
                    {isOwnProfile && (
                      <div className="pf-post-menu">
                        <button onClick={() => setPostMenuOpen(postMenuOpen === post.PostId ? null : post.PostId)}>
                          <MoreHorizontal size={16} />
                        </button>
                        {postMenuOpen === post.PostId && (
                          <div className="pf-dropdown">
                            <button onClick={() => handleDeletePost(post.PostId)}><Trash2 size={14} /> Xóa</button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  
                  {post.Content && <p className="pf-post-text">{post.Content}</p>}
                  
                  {post.Media && post.Media.length > 0 && (
                    <div className="pf-post-media">
                      {post.Media[0].MediaType === 'image' ? (
                        <img src={`${getServerUrl()}${post.Media[0].MediaUrl}`} alt="" onClick={() => setShowImageViewer(`${getServerUrl()}${post.Media[0].MediaUrl}`)} />
                      ) : (
                        <video src={`${getServerUrl()}${post.Media[0].MediaUrl}`} controls />
                      )}
                    </div>
                  )}
                  
                  <div className="pf-post-stats">
                    <span><Heart size={12} fill="#ff69b4" color="#ff69b4" /> {post.ReactionCount || 0}</span>
                    <span>{post.CommentCount || 0} bình luận</span>
                  </div>
                  
                  <div className="pf-post-actions">
                    <button className={post.IsLiked ? 'liked' : ''} onClick={() => handleLikePost(post.PostId)}>
                      <Heart size={14} fill={post.IsLiked ? '#ff69b4' : 'none'} /> Thích
                    </button>
                    <button onClick={() => toggleComments(post.PostId)}>
                      <MessageCircle size={14} /> Bình luận
                    </button>
                  </div>

                  {showComments[post.PostId] && (
                    <div className="pf-comments">
                      <div className="pf-comment-input">
                        <img src={getAvatarUrl(currentUser)} alt="" />
                        <input 
                          type="text" 
                          placeholder="Viết bình luận..." 
                          value={newComment[post.PostId] || ''} 
                          onChange={(e) => setNewComment({ ...newComment, [post.PostId]: e.target.value })} 
                          onKeyDown={(e) => e.key === 'Enter' && handleAddComment(post.PostId)} 
                        />
                        <button onClick={() => handleAddComment(post.PostId)}><Send size={12} /></button>
                      </div>
                      {comments[post.PostId]?.map(comment => (
                        <div key={comment.CommentId} className="pf-comment">
                          <img src={getAvatarUrl(comment)} alt="" />
                          <div>
                            <strong>{comment.FullName}</strong>
                            <p>{comment.Content}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'about' && (
          <div className="pf-about">
            <div className="pf-about-card">
              <div className="pf-about-header">
                <h3>Giới thiệu</h3>
              </div>
              
              {profile.Bio && (
                <div className="pf-about-bio">
                  <p>"{profile.Bio}"</p>
                </div>
              )}
              
              <div className="pf-about-list">
                {profile.Workplace && (
                  <div className="pf-about-item">
                    <div className="pf-about-icon"><Briefcase size={16} /></div>
                    <div className="pf-about-info">
                      <span className="pf-about-label">Làm việc tại</span>
                      <p className="pf-about-value">{profile.Workplace}</p>
                    </div>
                  </div>
                )}
                
                {profile.Location && (
                  <div className="pf-about-item">
                    <div className="pf-about-icon"><MapPin size={16} /></div>
                    <div className="pf-about-info">
                      <span className="pf-about-label">Sống tại</span>
                      <p className="pf-about-value">{profile.Location}</p>
                    </div>
                  </div>
                )}
                
                {profile.Email && (
                  <div className="pf-about-item">
                    <div className="pf-about-icon"><Mail size={16} /></div>
                    <div className="pf-about-info">
                      <span className="pf-about-label">Email</span>
                      <p className="pf-about-value">{profile.Email}</p>
                    </div>
                  </div>
                )}
                
                {profile.CreatedAt && (
                  <div className="pf-about-item">
                    <div className="pf-about-icon"><Calendar size={16} /></div>
                    <div className="pf-about-info">
                      <span className="pf-about-label">Tham gia</span>
                      <p className="pf-about-value">{(() => { const d = new Date(profile.CreatedAt); d.setHours(d.getHours() - 7); return d.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }); })()}</p>
                    </div>
                  </div>
                )}
              </div>
              
              {!profile.Bio && !profile.Workplace && !profile.Location && (
                <div className="pf-about-empty">
                  <Info size={40} />
                  <p>Chưa có thông tin giới thiệu</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'photos' && (
          <div className="pf-photos">
            {posts.filter(p => p.Media?.some(m => m.MediaType === 'image')).length === 0 ? (
              <div className="pf-empty">
                <ImageIcon size={40} />
                <p>Chưa có ảnh</p>
              </div>
            ) : (
              posts.filter(p => p.Media?.some(m => m.MediaType === 'image')).map(post => (
                post.Media?.filter(m => m.MediaType === 'image').map((media, idx) => (
                  <div key={`${post.PostId}-${idx}`} className="pf-photo" onClick={() => setShowImageViewer(`${getServerUrl()}${media.MediaUrl}`)}>
                    <img src={`${getServerUrl()}${media.MediaUrl}`} alt="" />
                  </div>
                ))
              ))
            )}
          </div>
        )}

        {activeTab === 'videos' && (
          <div className="pf-videos">
            {posts.filter(p => p.Media?.some(m => m.MediaType === 'video')).length === 0 ? (
              <div className="pf-empty">
                <ImageIcon size={40} />
                <p>Chưa có video</p>
              </div>
            ) : (
              posts.filter(p => p.Media?.some(m => m.MediaType === 'video')).map(post => (
                post.Media?.filter(m => m.MediaType === 'video').map((media, idx) => (
                  <div key={`${post.PostId}-${idx}`} className="pf-video">
                    <video src={`${getServerUrl()}${media.MediaUrl}`} controls />
                  </div>
                ))
              ))
            )}
          </div>
        )}

        {activeTab === 'friends' && (
          <div className="pf-friends">
            {friendsList.length === 0 ? (
              <div className="pf-empty">
                <Users size={40} />
                <p>Chưa có bạn bè</p>
              </div>
            ) : (
              friendsList.map(friend => (
                <div key={friend.UserId} className="pf-friend" onClick={() => navigate(`/profile/${friend.UserId}`)}>
                  <img src={getAvatarUrl(friend)} alt={friend.FullName} />
                  <div>
                    <h4>{friend.FullName}</h4>
                    <span>@{friend.Username}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {isEditing && (
        <div className="pf-modal-overlay" onClick={() => setIsEditing(false)}>
          <div ref={editDialogRef} className="pf-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chỉnh sửa trang cá nhân" tabIndex={-1}>
            <div className="pf-modal-header">
              <h3>Chỉnh sửa</h3>
              <button onClick={() => setIsEditing(false)}><X size={16} /></button>
            </div>
            <div className="pf-modal-body">
              <label>Tên</label>
              <input type="text" value={editForm.fullName} onChange={e => setEditForm({ ...editForm, fullName: e.target.value })} />
              <label>Tiểu sử</label>
              <textarea value={editForm.bio} onChange={e => setEditForm({ ...editForm, bio: e.target.value })} rows={2} />
              <label>Nơi làm việc</label>
              <input type="text" value={editForm.workplace} onChange={e => setEditForm({ ...editForm, workplace: e.target.value })} />
              <label>Nơi sống</label>
              <input type="text" value={editForm.location} onChange={e => setEditForm({ ...editForm, location: e.target.value })} />
            </div>
            <div className="pf-modal-footer">
              <button className="pf-btn-secondary" onClick={() => setIsEditing(false)}>Hủy</button>
              <button className="pf-btn-primary" onClick={handleSaveProfile}><Check size={14} /> Lưu</button>
            </div>
          </div>
        </div>
      )}

      {/* Image Viewer */}
      {showImageViewer && (
        <div ref={imageDialogRef} className="pf-viewer" onClick={() => setShowImageViewer(null)} role="dialog" aria-modal="true" aria-label="Xem ảnh" tabIndex={-1}>
          <button aria-label="Đóng ảnh"><X size={20} aria-hidden="true" /></button>
          <img src={showImageViewer} alt="" onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  )
}

export default Profile
