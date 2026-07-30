import React, { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useSearchParams, useNavigate } from 'react-router-dom'
import { Image, Video, Heart, MessageCircle, Share2, MoreHorizontal, Send, X, Loader, Trash2, Edit3, Globe, Users, Lock, Search } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useSocket } from '../context/SocketContext'
import { getServerUrl, getAvatarUrl, getMediaUrl } from '../utils/url'
import { postsAPI, uploadAPI, friendsAPI, messagesAPI, adsAPI } from '../services/api'
import Stories from '../components/Stories/Stories'
import PullToRefresh from '../components/PullToRefresh/PullToRefresh'
import { PostSkeleton, StoriesRowSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import ImageViewer from '../components/ImageViewer/ImageViewer'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import './Home.css'

function FeedAd({ ad, onClick }) {
  const cardRef = useRef(null)

  useEffect(() => {
    const card = cardRef.current
    if (!card) return undefined
    let viewTimer
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
        viewTimer = window.setTimeout(() => {
          adsAPI.recordView(ad.AdId).catch(() => {})
          observer.disconnect()
        }, 1000)
      } else if (viewTimer) {
        window.clearTimeout(viewTimer)
        viewTimer = undefined
      }
    }, { threshold: [0.5] })
    observer.observe(card)
    return () => {
      observer.disconnect()
      if (viewTimer) window.clearTimeout(viewTimer)
    }
  }, [ad.AdId])

  return (
    <div
      ref={cardRef}
      className="ad-card"
      onClick={() => onClick(ad)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onClick(ad)
      }}
      role="link"
      tabIndex={0}
    >
      <div className="ad-label">Được tài trợ</div>
      {ad.ImageUrl && (
        <img src={getMediaUrl(ad.ImageUrl)} alt="" className="ad-image" loading="lazy" />
      )}
      <div className="ad-content">
        <h4>{ad.Title}</h4>
        <p>{ad.Content}</p>
        {ad.LinkUrl && <span className="ad-cta">Tìm hiểu thêm →</span>}
      </div>
    </div>
  )
}

function Home() {
  const { user } = useAuth()
  const { socket } = useSocket()
  const [searchParams] = useSearchParams()
  const { postId: routePostId } = useParams()
  const navigate = useNavigate()
  const toast = useToast()
  const [postContent, setPostContent] = useState('')
  const [posts, setPosts] = useState([])
  const [loading, setLoading] = useState(true)
  const [posting, setPosting] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState([])
  const [selectedFilePreviews, setSelectedFilePreviews] = useState([])
  const [showComments, setShowComments] = useState({})
  const [comments, setComments] = useState({})
  const [newComment, setNewComment] = useState({})
  const [showPostMenu, setShowPostMenu] = useState(null)
  const [editingPost, setEditingPost] = useState(null)
  const [editContent, setEditContent] = useState('')
  const [editPrivacy, setEditPrivacy] = useState('public')
  const [postPrivacy, setPostPrivacy] = useState('public')
  const [shareModal, setShareModal] = useState(null)
  const [shareCaption, setShareCaption] = useState('')
  const [sharePrivacy, setSharePrivacy] = useState('public')
  const [sharing, setSharing] = useState(false)
  const [shareTab, setShareTab] = useState('feed') // 'feed' or 'message'
  const [friendsList, setFriendsList] = useState([])
  const [selectedFriends, setSelectedFriends] = useState([])
  const [friendSearch, setFriendSearch] = useState('')
  const [systemAds, setSystemAds] = useState([])
  const [imageViewer, setImageViewer] = useState(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const fileInputRef = useRef(null)
  const observerRef = useRef(null)
  const lastPostRef = useRef(null)
  const shareDialogRef = useAccessibleDialog(Boolean(shareModal), () => setShareModal(null))

  useEffect(() => {
    fetchPosts()
    fetchSystemAds()
  }, [])

  useEffect(() => {
    const previews = selectedFiles.map((file) => (
      file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
    ))
    setSelectedFilePreviews(previews)

    return () => {
      previews.forEach((preview) => {
        if (preview) URL.revokeObjectURL(preview)
      })
    }
  }, [selectedFiles])

  // Infinite scroll observer
  useEffect(() => {
    if (loading) return
    
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loadingMore) {
          loadMorePosts()
        }
      },
      { threshold: 0.1 }
    )
    
    if (lastPostRef.current) {
      observer.observe(lastPostRef.current)
    }
    
    observerRef.current = observer
    
    return () => observer.disconnect()
  }, [loading, hasMore, loadingMore, posts.length])

  // Pull to refresh handler
  const handleRefresh = useCallback(async () => {
    setPage(1)
    setHasMore(true)
    await fetchPosts()
    toast.success('Đã làm mới bảng tin')
  }, [])

  // Load more posts for infinite scroll
  const loadMorePosts = async () => {
    if (loadingMore || !hasMore) return
    setLoadingMore(true)
    try {
      const data = await postsAPI.getAll(page + 1)
      if (Array.isArray(data) && data.length > 0) {
        setPosts(prev => [...prev, ...data])
        setPage(prev => prev + 1)
        if (data.length < 10) setHasMore(false)
      } else {
        setHasMore(false)
      }
    } catch (error) {
      console.error('Lỗi tải thêm bài viết:', error)
    }
    setLoadingMore(false)
  }

  // Socket.IO for real-time posts
  useEffect(() => {
    if (!socket) return undefined

    // Listen for new posts from other users
    const handlePostCreated = (data) => {
      if (data.post && data.post.UserId !== user?.UserId) {
        setPosts(prev => [data.post, ...prev])
      }
    }

    // Listen for post updates (likes, comments)
    const handlePostUpdated = (data) => {
      if (data.postId) {
        setPosts(prev => prev.map(post => {
          if (post.PostId === data.postId) {
            return { ...post, ...data.updates }
          }
          return post
        }))
      }
    }

    // Listen for post deletions
    const handlePostDeleted = (data) => {
      if (data.postId) {
        setPosts(prev => prev.filter(post => post.PostId !== data.postId))
      }
    }

    socket.on('post_created', handlePostCreated)
    socket.on('post_updated', handlePostUpdated)
    socket.on('post_deleted', handlePostDeleted)

    return () => {
      socket.off('post_created', handlePostCreated)
      socket.off('post_updated', handlePostUpdated)
      socket.off('post_deleted', handlePostDeleted)
    }
  }, [socket, user?.UserId])

  // Hỗ trợ cả liên kết cũ ?post=id và liên kết chuẩn /post/:postId.
  useEffect(() => {
    const requestedPostId = routePostId || searchParams.get('post')
    if (!requestedPostId || loading) return undefined

    let cancelled = false
    let highlightTimer
    let scrollTimer

    const revealPost = async () => {
      try {
        if (!posts.some((post) => Number(post.PostId) === Number(requestedPostId))) {
          const requestedPost = await postsAPI.getById(requestedPostId)
          if (cancelled) return
          setPosts((previous) => (
            previous.some((post) => Number(post.PostId) === Number(requestedPostId))
              ? previous
              : [requestedPost, ...previous]
          ))
        }

        scrollTimer = window.setTimeout(() => {
          const postElement = document.getElementById(`post-${requestedPostId}`)
          if (cancelled || !postElement) return
          postElement.scrollIntoView({ behavior: 'smooth', block: 'center' })
          postElement.classList.add('highlight-post')
          highlightTimer = window.setTimeout(
            () => postElement.classList.remove('highlight-post'),
            3000
          )
        }, 100)
      } catch (error) {
        if (!cancelled) {
          toast.error(error.message || 'Không thể mở bài viết được chia sẻ')
        }
      }
    }

    void revealPost()
    return () => {
      cancelled = true
      if (scrollTimer) window.clearTimeout(scrollTimer)
      if (highlightTimer) window.clearTimeout(highlightTimer)
    }
  }, [routePostId, searchParams, loading])

  const fetchPosts = async () => {
    try {
      const data = await postsAPI.getAll()
      setPosts(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy bài viết:', error)
    }
    setLoading(false)
  }

  const fetchSystemAds = async () => {
    try {
      const res = await adsAPI.getSystemAds('feed')
      if (res.success) {
        setSystemAds(res.ads || [])
      }
    } catch (error) {
      console.error('Lỗi lấy quảng cáo:', error)
    }
  }

  const handleAdClick = (ad) => {
    try {
      const destination = new URL(String(ad.LinkUrl || ''), window.location.origin)
      if (destination.protocol === 'https:' || destination.protocol === 'http:') {
        adsAPI.recordClick(ad.AdId).catch(() => {})
        window.open(destination.href, '_blank', 'noopener,noreferrer')
      }
    } catch {
      // Bỏ qua URL quảng cáo không hợp lệ.
    }
  }

  const handleLike = async (postId) => {
    try {
      const result = await postsAPI.like(postId)
      setPosts(posts.map(post => {
        if (post.PostId === postId) {
          return {
            ...post,
            IsLiked: result.liked ? 1 : 0,
            ReactionCount: result.likesCount !== undefined ? result.likesCount : (result.liked ? (post.ReactionCount || 0) + 1 : Math.max((post.ReactionCount || 1) - 1, 0))
          }
        }
        return post
      }))
      // Haptic feedback
      if (navigator.vibrate) navigator.vibrate(30)
    } catch (error) {
      console.error('Lỗi like:', error)
      toast.error('Không thể thích bài viết')
    }
  }

  const handleFileSelect = (e) => {
    const files = Array.from(e.target.files)
    setSelectedFiles(prev => [...prev, ...files])
  }

  const removeFile = (index) => {
    setSelectedFiles(prev => prev.filter((_, i) => i !== index))
  }

  const handlePost = async () => {
    if (!postContent.trim() && selectedFiles.length === 0) return
    
    setPosting(true)
    try {
      let media = []
      
      for (const file of selectedFiles) {
        try {
          const result = await uploadAPI.uploadFile(file)
          if (result.success && result.file) {
            media.push({
              type: result.file.FileType,
              url: result.file.FileUrl,
              fileName: result.file.OriginalName
            })
          }
        } catch (uploadError) {
          console.error('Lỗi upload file:', uploadError)
        }
      }

      const result = await postsAPI.create(postContent, media, postPrivacy)
      
      if (result.success && result.post) {
        setPostContent('')
        setSelectedFiles([])
        setPostPrivacy('public')
        // Thêm bài viết mới vào đầu danh sách
        setPosts(prevPosts => [result.post, ...prevPosts])
        toast.success('Đăng bài thành công!')
      } else {
        toast.error(result.message || 'Có lỗi khi đăng bài')
      }
    } catch (error) {
      console.error('Lỗi đăng bài:', error)
      toast.error('Không thể đăng bài. Vui lòng thử lại.')
    }
    setPosting(false)
  }

  const toggleComments = async (postId) => {
    if (showComments[postId]) {
      setShowComments({ ...showComments, [postId]: false })
    } else {
      setShowComments({ ...showComments, [postId]: true })
      // Luôn fetch comments mới từ server khi mở
      try {
        const data = await postsAPI.getComments(postId)
        setComments({ ...comments, [postId]: data })
      } catch (error) {
        console.error('Lỗi lấy comments:', error)
        setComments({ ...comments, [postId]: [] })
      }
    }
  }

  const handleAddComment = async (postId) => {
    if (!newComment[postId]?.trim()) return
    
    try {
      const result = await postsAPI.addComment(postId, newComment[postId])
      
      if (result.success && result.comment) {
        // Thêm comment mới vào danh sách hiện tại thay vì fetch lại
        setComments(prev => ({
          ...prev,
          [postId]: [...(prev[postId] || []), result.comment]
        }))
        setNewComment({ ...newComment, [postId]: '' })
        
        setPosts(posts.map(post => {
          if (post.PostId === postId) {
            return { ...post, CommentCount: (post.CommentCount || 0) + 1 }
          }
          return post
        }))
      } else {
        console.error('Lỗi thêm comment:', result.message)
        // Nếu có lỗi, thử fetch lại comments từ server
        const data = await postsAPI.getComments(postId)
        setComments(prev => ({ ...prev, [postId]: data }))
      }
    } catch (error) {
      console.error('Lỗi thêm comment:', error)
    }
  }

  const handleDeletePost = async (postId) => {
    if (!window.confirm('Bạn có chắc muốn xóa bài viết này?')) return
    
    try {
      const result = await postsAPI.delete(postId)
      if (result.success || result.message) {
        setPosts(posts.filter(p => p.PostId !== postId))
        setShowPostMenu(null)
        toast.success('Đã xóa bài viết')
      }
    } catch (error) {
      console.error('Lỗi xóa bài:', error)
      toast.error('Không thể xóa bài viết')
    }
  }

  const handleEditPost = (post) => {
    setEditingPost(post.PostId)
    setEditContent(post.Content || '')
    setEditPrivacy(post.Privacy || 'public')
    setShowPostMenu(null)
  }

  const handleSaveEdit = async () => {
    if (!editingPost) return
    
    try {
      const result = await postsAPI.update(editingPost, editContent, editPrivacy)
      if (result.success || result.message) {
        setPosts(posts.map(p => 
          p.PostId === editingPost 
            ? { ...p, Content: editContent, Privacy: editPrivacy }
            : p
        ))
        setEditingPost(null)
        setEditContent('')
        toast.success('Đã cập nhật bài viết')
      }
    } catch (error) {
      console.error('Lỗi cập nhật bài:', error)
      toast.error('Không thể cập nhật bài viết')
    }
  }

  const handleSharePost = async () => {
    if (!shareModal) return
    setSharing(true)
    try {
      const result = await postsAPI.share(shareModal.PostId, shareCaption, sharePrivacy)
      if (result.success && result.post) {
        setPosts([result.post, ...posts])
        setShareModal(null)
        setShareCaption('')
        setSharePrivacy('public')
        toast.success('Đã chia sẻ bài viết')
      } else {
        toast.error(result.message || 'Không thể chia sẻ bài viết')
      }
    } catch (error) {
      console.error('Lỗi share:', error)
      toast.error('Không thể chia sẻ bài viết')
    }
    setSharing(false)
  }

  const openShareModal = async (post) => {
    // Không cho share bài private
    if (post.Privacy === 'private') {
      toast.warning('Không thể chia sẻ bài viết riêng tư')
      return
    }
    setShareModal(post)
    setShareCaption('')
    setSharePrivacy('public')
    setShareTab('feed')
    setSelectedFriends([])
    setFriendSearch('')
    
    // Load danh sách bạn bè
    try {
      const friends = await friendsAPI.getAll()
      setFriendsList(Array.isArray(friends) ? friends : [])
    } catch (error) {
      console.error('Lỗi lấy danh sách bạn bè:', error)
      setFriendsList([])
    }
  }

  const toggleFriendSelect = (friendId) => {
    setSelectedFriends(prev => 
      prev.includes(friendId) 
        ? prev.filter(id => id !== friendId)
        : [...prev, friendId]
    )
  }

  const handleShareToMessage = async () => {
    if (selectedFriends.length === 0) {
      alert('Vui lòng chọn ít nhất một người bạn')
      return
    }
    
    setSharing(true)
    try {
      const postLink = `${window.location.origin}/post/${shareModal.PostId}`
      const messageContent = shareCaption 
        ? `${shareCaption}\n\n📎 Bài viết: ${postLink}`
        : `📎 Đã chia sẻ một bài viết: ${postLink}`
      
      for (const friendId of selectedFriends) {
        // Tạo hoặc lấy conversation với friend
        const convResult = await messagesAPI.createConversation(friendId)
        if (convResult.conversationId) {
          // Gửi tin nhắn với link bài viết
          await messagesAPI.sendMessage(convResult.conversationId, messageContent, 'text')
        }
      }
      
      toast.success(`Đã gửi bài viết đến ${selectedFriends.length} người bạn`)
      setShareModal(null)
      setShareCaption('')
      setSelectedFriends([])
    } catch (error) {
      console.error('Lỗi gửi tin nhắn:', error)
      toast.error('Không thể gửi tin nhắn. Vui lòng thử lại.')
    }
    setSharing(false)
  }

  const filteredFriends = friendsList.filter(friend => 
    friend.FullName?.toLowerCase().includes(friendSearch.toLowerCase())
  )

  const getPrivacyIcon = (privacy) => {
    switch (privacy) {
      case 'friends': return <Users size={14} />
      case 'private': return <Lock size={14} />
      default: return <Globe size={14} />
    }
  }

  const getPrivacyLabel = (privacy) => {
    switch (privacy) {
      case 'friends': return 'Bạn bè'
      case 'private': return 'Chỉ mình tôi'
      default: return 'Công khai'
    }
  }

  const formatTime = (dateString) => {
    if (!dateString) return ''
    // Server lưu thời gian bị lệch, cần trừ 7 giờ
    const date = new Date(dateString)
    date.setHours(date.getHours() - 7)
    return date.toLocaleString('vi-VN', {
      day: '2-digit',
      month: '2-digit', 
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    })
  }

  // Open image viewer
  const openImageViewer = (media, index = 0) => {
    const images = media.filter(m => m.MediaType === 'image').map(m => ({
      url: `${getServerUrl()}${m.MediaUrl}`,
      name: m.MediaUrl.split('/').pop()
    }))
    if (images.length > 0) {
      setImageViewer({ images, index })
    }
  }

  if (loading) {
    return (
      <div className="home">
        <div className="home-main">
          <div className="home-feed">
            <div className="create-post skeleton-create-post">
              <div className="skeleton-avatar"></div>
              <div className="skeleton-input"></div>
            </div>
            {[1, 2, 3].map(i => <PostSkeleton key={i} />)}
          </div>
          <div className="home-sidebar">
            <StoriesRowSkeleton count={4} />
          </div>
        </div>
      </div>
    )
  }

  return (
    <PullToRefresh onRefresh={handleRefresh}>
    <div className="home">
      <div className="home-main">
        <div className="home-feed">
          <div className="create-post">
        <div className="create-post-header">
          <img 
            src={user?.Avatar && user.Avatar !== 'default-avatar.png' 
              ? `${getServerUrl()}/uploads/images/${user.Avatar}` 
              : `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId}`} 
            alt="Avatar" 
            className="post-avatar" 
          />
          <textarea
            placeholder="Bạn đang nghĩ gì? ✨"
            value={postContent}
            onChange={(e) => setPostContent(e.target.value)}
          />
        </div>
        
        {selectedFiles.length > 0 && (
          <div className="selected-files">
            {selectedFiles.map((file, index) => (
              <div key={index} className="selected-file">
                {file.type.startsWith('image/') ? (
                  <img src={selectedFilePreviews[index]} alt="" decoding="async" />
                ) : (
                  <div className="file-icon">{file.name}</div>
                )}
                <button className="remove-file" onClick={() => removeFile(index)} aria-label={`Xóa ${file.name}`}>
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
        
        <div className="create-post-actions">
          <div className="post-options">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileSelect}
              accept="image/*,video/*"
              multiple
              hidden
            />
            <button className="post-option" onClick={() => fileInputRef.current?.click()}>
              <Image size={20} />
              <span>Ảnh</span>
            </button>
            <button className="post-option" onClick={() => fileInputRef.current?.click()}>
              <Video size={20} />
              <span>Video</span>
            </button>
            <div className="privacy-selector">
              <select value={postPrivacy} onChange={(e) => setPostPrivacy(e.target.value)}>
                <option value="public">🌍 Công khai</option>
                <option value="friends">👥 Bạn bè</option>
                <option value="private">🔒 Chỉ mình tôi</option>
              </select>
            </div>
          </div>
          <button className="post-btn" onClick={handlePost} disabled={posting}>
            {posting ? <Loader className="spinner" size={18} /> : 'Đăng bài'}
          </button>
        </div>
      </div>

      <div className="posts-feed">
        {posts.length === 0 ? (
          <div className="no-posts">
            <p>Chưa có bài viết nào. Hãy là người đầu tiên đăng bài! 🐔</p>
          </div>
        ) : (
          posts.map((post, index) => (
            <React.Fragment key={post.PostId}>
              {/* Hiển thị quảng cáo sau mỗi 3 bài viết */}
              {index > 0 && index % 3 === 0 && systemAds.length > 0 && (
                <FeedAd
                  ad={systemAds[Math.floor(index / 3) % systemAds.length]}
                  onClick={handleAdClick}
                />
              )}
              
              <div 
                id={`post-${post.PostId}`} 
                className="post-card"
                ref={index === posts.length - 1 ? lastPostRef : null}
              >
              <div className="post-header">
                <img 
                  src={post.Avatar && post.Avatar !== 'default-avatar.png'
                    ? `${getServerUrl()}/uploads/images/${post.Avatar}`
                    : `https://api.dicebear.com/7.x/avataaars/svg?seed=${post.UserId}`} 
                  alt={post.FullName} 
                  className="post-avatar clickable" 
                  loading="lazy"
                  decoding="async"
                  onClick={() => navigate(`/profile/${post.UserId}`)}
                />
                <div className="post-info">
                  <h4 className="clickable" onClick={() => navigate(`/profile/${post.UserId}`)}>{post.FullName}</h4>
                  <div className="post-meta">
                    <span>{formatTime(post.CreatedAt)}</span>
                    <span className="privacy-badge">
                      {getPrivacyIcon(post.Privacy)}
                      {getPrivacyLabel(post.Privacy)}
                    </span>
                  </div>
                </div>
                {post.UserId === user?.UserId && (
                  <div className="post-menu-container">
                    <button className="post-menu" onClick={() => setShowPostMenu(showPostMenu === post.PostId ? null : post.PostId)}>
                      <MoreHorizontal size={20} />
                    </button>
                    {showPostMenu === post.PostId && (
                      <div className="post-menu-dropdown">
                        <button onClick={() => handleEditPost(post)}>
                          <Edit3 size={16} />
                          Chỉnh sửa bài viết
                        </button>
                        <button className="delete-btn" onClick={() => handleDeletePost(post.PostId)}>
                          <Trash2 size={16} />
                          Xóa bài viết
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              
              {post.Content && !editingPost && <p className="post-content">{post.Content}</p>}
              
              {editingPost === post.PostId && (
                <div className="edit-post-form">
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    placeholder="Nội dung bài viết..."
                  />
                  <div className="edit-post-options">
                    <select value={editPrivacy} onChange={(e) => setEditPrivacy(e.target.value)}>
                      <option value="public">🌍 Công khai</option>
                      <option value="friends">👥 Bạn bè</option>
                      <option value="private">🔒 Chỉ mình tôi</option>
                    </select>
                    <div className="edit-actions">
                      <button className="cancel-btn" onClick={() => setEditingPost(null)}>Hủy</button>
                      <button className="save-btn" onClick={handleSaveEdit}>Lưu</button>
                    </div>
                  </div>
                </div>
              )}

              {/* Hiển thị bài gốc nếu là shared post */}
              {post.OriginalPost && (
                <div className="shared-post">
                  <div className="shared-post-header">
                    <img 
                      src={post.OriginalPost.Avatar && post.OriginalPost.Avatar !== 'default-avatar.png'
                        ? `${getServerUrl()}/uploads/images/${post.OriginalPost.Avatar}`
                        : `https://api.dicebear.com/7.x/avataaars/svg?seed=${post.OriginalPost.UserId}`} 
                      alt={post.OriginalPost.FullName} 
                      loading="lazy"
                      decoding="async"
                    />
                    <div>
                      <h5>{post.OriginalPost.FullName}</h5>
                      <span>{formatTime(post.OriginalPost.CreatedAt)}</span>
                    </div>
                  </div>
                  {post.OriginalPost.Content && <p className="shared-post-content">{post.OriginalPost.Content}</p>}
                  {post.OriginalPost.Media && post.OriginalPost.Media.length > 0 && (
                    <div className="post-media">
                      {post.OriginalPost.Media.map((media, idx) => (
                        media.MediaType === 'image' ? (
                          <img key={idx} src={`${getServerUrl()}${media.MediaUrl}`} alt="" className="post-image" loading="lazy" decoding="async" />
                        ) : media.MediaType === 'video' ? (
                          <video key={idx} src={`${getServerUrl()}${media.MediaUrl}`} controls preload="metadata" playsInline className="post-video" />
                        ) : null
                      ))}
                    </div>
                  )}
                </div>
              )}
              
              {/* Media của bài viết (không phải shared) */}
              {!post.OriginalPost && post.Media && post.Media.length > 0 && (
                <div className="post-media" onClick={() => openImageViewer(post.Media)}>
                  {post.Media.map((media, idx) => (
                    media.MediaType === 'image' ? (
                      <img key={idx} src={`${getServerUrl()}${media.MediaUrl}`} alt="" className="post-image" loading="lazy" decoding="async" />
                    ) : media.MediaType === 'video' ? (
                      <video key={idx} src={`${getServerUrl()}${media.MediaUrl}`} controls preload="metadata" playsInline className="post-video" />
                    ) : null
                  ))}
                </div>
              )}
              
              <div className="post-stats">
                <span>{post.ReactionCount || 0} lượt thích</span>
                <span>{post.CommentCount || 0} bình luận</span>
                {post.ShareCount > 0 && <span>{post.ShareCount} lượt chia sẻ</span>}
              </div>
              
              <div className="post-actions">
                <button className={`action-btn ${post.IsLiked ? 'liked' : ''}`} onClick={() => handleLike(post.PostId)}>
                  <Heart size={20} fill={post.IsLiked ? '#ff69b4' : 'none'} />
                  <span>Thích</span>
                </button>
                <button className="action-btn" onClick={() => toggleComments(post.PostId)}>
                  <MessageCircle size={20} />
                  <span>Bình luận</span>
                </button>
                <button className="action-btn" onClick={() => openShareModal(post)}>
                  <Share2 size={20} />
                  <span>Chia sẻ</span>
                </button>
              </div>

              {showComments[post.PostId] && (
                <div className="comments-section">
                  <div className="comment-input">
                    <img 
                      src={user?.Avatar && user.Avatar !== 'default-avatar.png'
                        ? `${getServerUrl()}/uploads/images/${user.Avatar}`
                        : `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId}`} 
                      alt="" 
                    />
                    <input
                      type="text"
                      placeholder="Viết bình luận..."
                      aria-label="Viết bình luận"
                      value={newComment[post.PostId] || ''}
                      onChange={(e) => setNewComment({ ...newComment, [post.PostId]: e.target.value })}
                      onKeyDown={(e) => e.key === 'Enter' && handleAddComment(post.PostId)}
                    />
                    <button onClick={() => handleAddComment(post.PostId)} aria-label="Gửi bình luận">
                      <Send size={18} aria-hidden="true" />
                    </button>
                  </div>
                  
                  <div className="comments-list">
                    {comments[post.PostId]?.map(comment => (
                      <div key={comment.CommentId} className="comment-item">
                        <img 
                          src={comment.Avatar && comment.Avatar !== 'default-avatar.png'
                            ? `${getServerUrl()}/uploads/images/${comment.Avatar}`
                            : `https://api.dicebear.com/7.x/avataaars/svg?seed=${comment.UserId}`} 
                          alt="" 
                        />
                        <div className="comment-content">
                          <strong>{comment.FullName}</strong>
                          <p>{comment.Content}</p>
                          <span>{formatTime(comment.CreatedAt)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            </React.Fragment>
          ))
        )}
      </div>
      
      {/* Loading more indicator */}
      {loadingMore && (
        <div className="loading-more">
          <Loader className="spinner" size={24} />
          <span>Đang tải thêm...</span>
        </div>
      )}
        </div>

        {/* Stories Sidebar */}
        <div className="home-sidebar">
          <Stories />
        </div>
      </div>

      {/* Image Viewer */}
      {imageViewer && (
        <ImageViewer 
          images={imageViewer.images}
          initialIndex={imageViewer.index}
          onClose={() => setImageViewer(null)}
        />
      )}

      {/* Share Modal */}
      {shareModal && (
        <div className="share-modal-overlay" onClick={() => setShareModal(null)}>
          <div ref={shareDialogRef} className="share-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="share-modal-title" tabIndex={-1}>
            <div className="share-modal-header">
              <h3 id="share-modal-title">Chia sẻ bài viết</h3>
              <button className="close-modal" onClick={() => setShareModal(null)} aria-label="Đóng chia sẻ">
                <X size={22} aria-hidden="true" />
              </button>
            </div>

            {/* Share Tabs */}
            <div className="share-tabs">
              <button 
                className={`share-tab ${shareTab === 'feed' ? 'active' : ''}`}
                onClick={() => setShareTab('feed')}
              >
                <Share2 size={18} />
                Chia sẻ lên trang cá nhân
              </button>
              <button 
                className={`share-tab ${shareTab === 'message' ? 'active' : ''}`}
                onClick={() => setShareTab('message')}
              >
                <Send size={18} />
                Gửi trong tin nhắn
              </button>
            </div>
            
            <div className="share-modal-body">
              {shareTab === 'feed' ? (
                <>
                  <div className="share-user-info">
                    <img 
                      src={user?.Avatar && user.Avatar !== 'default-avatar.png'
                        ? `${getServerUrl()}/uploads/images/${user.Avatar}`
                        : `https://api.dicebear.com/7.x/avataaars/svg?seed=${user?.UserId}`} 
                      alt="" 
                    />
                    <div>
                      <strong>{user?.FullName}</strong>
                      <select value={sharePrivacy} onChange={(e) => setSharePrivacy(e.target.value)}>
                        <option value="public">🌍 Công khai</option>
                        <option value="friends">👥 Bạn bè</option>
                      </select>
                    </div>
                  </div>
                  
                  <textarea
                    placeholder="Viết gì đó về bài viết này..."
                    value={shareCaption}
                    onChange={(e) => setShareCaption(e.target.value)}
                  />
                </>
              ) : (
                <>
                  <div className="share-friend-search">
                    <Search size={18} />
                    <input
                      type="text"
                      placeholder="Tìm kiếm bạn bè..."
                      aria-label="Tìm kiếm bạn bè để chia sẻ"
                      value={friendSearch}
                      onChange={(e) => setFriendSearch(e.target.value)}
                    />
                  </div>
                  
                  <div className="share-friends-list">
                    {filteredFriends.length === 0 ? (
                      <p className="no-friends">Không tìm thấy bạn bè</p>
                    ) : (
                      filteredFriends.map(friend => (
                        <div 
                          key={friend.UserId} 
                          className={`share-friend-item ${selectedFriends.includes(friend.UserId) ? 'selected' : ''}`}
                          onClick={() => toggleFriendSelect(friend.UserId)}
                          role="checkbox"
                          aria-checked={selectedFriends.includes(friend.UserId)}
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              toggleFriendSelect(friend.UserId)
                            }
                          }}
                        >
                          <img 
                            src={friend.Avatar && friend.Avatar !== 'default-avatar.png'
                              ? `${getServerUrl()}/uploads/images/${friend.Avatar}`
                              : `https://api.dicebear.com/7.x/avataaars/svg?seed=${friend.UserId}`} 
                            alt="" 
                          />
                          <span>{friend.FullName}</span>
                          <div className={`friend-checkbox ${selectedFriends.includes(friend.UserId) ? 'checked' : ''}`}>
                            {selectedFriends.includes(friend.UserId) && '✓'}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                  
                  {selectedFriends.length > 0 && (
                    <div className="selected-count">
                      Đã chọn {selectedFriends.length} người bạn
                    </div>
                  )}
                  
                  <textarea
                    placeholder="Thêm lời nhắn (tùy chọn)..."
                    value={shareCaption}
                    onChange={(e) => setShareCaption(e.target.value)}
                    className="share-message-input"
                  />
                </>
              )}
              
              <div className="share-preview">
                <div className="share-preview-header">
                  <img 
                    src={shareModal.Avatar && shareModal.Avatar !== 'default-avatar.png'
                      ? `${getServerUrl()}/uploads/images/${shareModal.Avatar}`
                      : `https://api.dicebear.com/7.x/avataaars/svg?seed=${shareModal.UserId}`} 
                    alt="" 
                  />
                  <div>
                    <strong>{shareModal.FullName}</strong>
                    <span>{formatTime(shareModal.CreatedAt)}</span>
                  </div>
                </div>
                {shareModal.Content && <p>{shareModal.Content}</p>}
                {shareModal.Media && shareModal.Media.length > 0 && (
                  <img src={`${getServerUrl()}${shareModal.Media[0].MediaUrl}`} alt="" className="share-preview-image" loading="lazy" decoding="async" />
                )}
              </div>
            </div>
            
            <div className="share-modal-footer">
              {shareTab === 'feed' ? (
                <button className="share-btn" onClick={handleSharePost} disabled={sharing}>
                  {sharing ? <Loader className="spinner" size={18} /> : 'Chia sẻ ngay'}
                </button>
              ) : (
                <button 
                  className="share-btn" 
                  onClick={handleShareToMessage} 
                  disabled={sharing || selectedFriends.length === 0}
                >
                  {sharing ? <Loader className="spinner" size={18} /> : `Gửi đến ${selectedFriends.length} người`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
    </PullToRefresh>
  )
}

export default Home
