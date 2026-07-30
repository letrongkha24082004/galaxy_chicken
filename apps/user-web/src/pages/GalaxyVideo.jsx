import { getServerUrl } from '../utils/url'
import { authenticatedFetch as fetch } from '../utils/authenticatedFetch'
import useAccessibleDialog from '../hooks/useAccessibleDialog'
import { shouldLoadAdjacentMedia } from '../utils/mobileExperience'
import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { 
  Heart, MessageCircle, Share2, Music2, Plus, Play, Volume2, VolumeX, 
  ChevronUp, ChevronDown, X, Send, Loader, Copy, Facebook, Link2,
  Bookmark, BookmarkCheck, Search, Trash2
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { uploadAPI } from '../services/api'
import { VideoSkeleton } from '../components/Skeleton/Skeleton'
import { useToast } from '../components/Toast/Toast'
import './GalaxyVideo.css'

function GalaxyVideo() {
  const { user } = useAuth()
  const toast = useToast()
  const { videoId: routeVideoId } = useParams()
  const [searchParams] = useSearchParams()
  const requestedVideoValue = Number(routeVideoId || searchParams.get('v'))
  const requestedVideoId = Number.isInteger(requestedVideoValue) && requestedVideoValue > 0
    ? requestedVideoValue
    : null
  const [videos, setVideos] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [loading, setLoading] = useState(true)
  const [showUpload, setShowUpload] = useState(false)
  const [showComments, setShowComments] = useState(false)
  const [showShare, setShowShare] = useState(false)
  const [isPlaying, setIsPlaying] = useState(true)
  const [isMuted, setIsMuted] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadCaption, setUploadCaption] = useState('')
  const [uploadHashtags, setUploadHashtags] = useState('')
  const [comments, setComments] = useState([])
  const [loadingComments, setLoadingComments] = useState(false)
  const [newComment, setNewComment] = useState('')
  const [sendingComment, setSendingComment] = useState(false)
  const [activeTab, setActiveTab] = useState('foryou') // foryou, following, search, profile
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [myVideos, setMyVideos] = useState([])
  const [savedVideos, setSavedVideos] = useState([])
  const [likedVideos, setLikedVideos] = useState([])
  const [profileTab, setProfileTab] = useState('videos') // videos, saved, liked
  const [userStats, setUserStats] = useState(null)
  const [previewFile, setPreviewFile] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [videoOrientations, setVideoOrientations] = useState({}) // Track landscape/portrait
  
  const videoRefs = useRef([])
  const containerRef = useRef(null)
  const fileInputRef = useRef(null)
  const touchStartY = useRef(0)
  const lastScrollTime = useRef(0)
  const videoFetchSequenceRef = useRef(0)
  const closeUploadDialog = () => {
    setShowUpload(false)
    setPreviewFile(null)
  }
  const uploadDialogRef = useAccessibleDialog(showUpload, closeUploadDialog)
  const commentsDialogRef = useAccessibleDialog(showComments, () => setShowComments(false))
  const shareDialogRef = useAccessibleDialog(showShare, () => setShowShare(false))

  useEffect(() => {
    if (!previewFile) {
      setPreviewUrl('')
      return undefined
    }

    const objectUrl = URL.createObjectURL(previewFile)
    setPreviewUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [previewFile])

  useEffect(() => {
    fetchVideos()
  }, [activeTab, requestedVideoId])

  useEffect(() => {
    videoRefs.current.forEach((video, index) => {
      if (video) {
        if (index === currentIndex && isPlaying && activeTab !== 'search' && activeTab !== 'profile') {
          video.play().catch(() => {})
        } else {
          video.pause()
        }
        video.muted = isMuted
      }
    })
  }, [currentIndex, isPlaying, isMuted, activeTab])

  // Mark video as viewed
  useEffect(() => {
    if (videos[currentIndex] && activeTab !== 'search' && activeTab !== 'profile') {
      const video = videos[currentIndex]
      fetch(`${getServerUrl()}/api/videos/${video.VideoId}/view`, {
        method: 'POST'
      }).catch(() => {})
    }
  }, [currentIndex, videos, activeTab])

  const fetchVideos = async () => {
    const requestId = ++videoFetchSequenceRef.current
    if (activeTab === 'search' || activeTab === 'profile') return
    
    setLoading(true)
    try {
      const pageSize = requestedVideoId && activeTab === 'foryou' ? 50 : 10
      const maxPages = requestedVideoId && activeTab === 'foryou' ? 10 : 1
      const loadedVideos = []
      let targetIndex = -1

      for (let page = 1; page <= maxPages; page += 1) {
        const res = await fetch(
          `${getServerUrl()}/api/videos?type=${activeTab}&page=${page}&limit=${pageSize}`
        )
        if (!res.ok) {
          const payload = await res.json().catch(() => ({}))
          throw new Error(payload.message || 'Không thể tải danh sách video')
        }

        const pageVideos = await res.json()
        if (!Array.isArray(pageVideos)) break
        loadedVideos.push(...pageVideos)
        targetIndex = requestedVideoId
          ? loadedVideos.findIndex((video) => Number(video.VideoId) === requestedVideoId)
          : 0

        if (targetIndex >= 0 || pageVideos.length < pageSize) break
      }

      if (requestId !== videoFetchSequenceRef.current) return
      setVideos(loadedVideos)
      setCurrentIndex(targetIndex >= 0 ? targetIndex : 0)

      if (requestedVideoId && activeTab === 'foryou' && targetIndex < 0) {
        toast.error('Không tìm thấy video được chia sẻ hoặc bạn không có quyền xem video này')
      }
    } catch (error) {
      if (requestId !== videoFetchSequenceRef.current) return
      console.error('Lỗi lấy videos:', error)
      setVideos([])
      toast.error(error.message || 'Không thể tải danh sách video')
    }
    if (requestId === videoFetchSequenceRef.current) setLoading(false)
  }

  const fetchMyVideos = async () => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/user/me`)
      const data = await res.json()
      setMyVideos(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy my videos:', error)
    }
  }

  const fetchSavedVideos = async () => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/saved`)
      const data = await res.json()
      setSavedVideos(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy saved videos:', error)
    }
  }

  const fetchLikedVideos = async () => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/liked`)
      const data = await res.json()
      setLikedVideos(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi lấy liked videos:', error)
    }
  }

  const fetchUserStats = async () => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/stats/me`)
      const data = await res.json()
      setUserStats(data)
    } catch (error) {
      console.error('Lỗi lấy stats:', error)
    }
  }

  useEffect(() => {
    if (activeTab === 'profile') {
      fetchMyVideos()
      fetchSavedVideos()
      fetchLikedVideos()
      fetchUserStats()
    }
  }, [activeTab])

  const handleSearch = async () => {
    if (!searchQuery.trim()) return
    setSearching(true)
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/search?q=${encodeURIComponent(searchQuery)}`)
      const data = await res.json()
      setSearchResults(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Lỗi tìm kiếm:', error)
    }
    setSearching(false)
  }

  const handleScroll = useCallback((direction) => {
    const now = Date.now()
    if (now - lastScrollTime.current < 300) return
    lastScrollTime.current = now

    if (direction === 'up' && currentIndex > 0) {
      setCurrentIndex(prev => prev - 1)
    } else if (direction === 'down' && currentIndex < videos.length - 1) {
      setCurrentIndex(prev => prev + 1)
    }
  }, [currentIndex, videos.length])

  const handleWheel = (e) => {
    if (e.deltaY > 0) handleScroll('down')
    else handleScroll('up')
  }

  const handleTouchStart = (e) => {
    touchStartY.current = e.touches[0].clientY
  }

  const handleTouchEnd = (e) => {
    const touchEndY = e.changedTouches[0].clientY
    const diff = touchStartY.current - touchEndY
    if (Math.abs(diff) > 50) {
      if (diff > 0) handleScroll('down')
      else handleScroll('up')
    }
  }

  const handleLike = async (videoId) => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/${videoId}/like`, {
        method: 'POST'
      })
      const data = await res.json()
      
      setVideos(prev => prev.map(v => 
        v.VideoId === videoId 
          ? { ...v, IsLiked: data.liked ? 1 : 0, LikeCount: data.liked ? (v.LikeCount || 0) + 1 : Math.max(0, (v.LikeCount || 0) - 1) }
          : v
      ))
    } catch (error) {
      console.error('Lỗi like:', error)
    }
  }

  const handleSave = async (videoId) => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/${videoId}/save`, {
        method: 'POST'
      })
      const data = await res.json()
      
      setVideos(prev => prev.map(v => 
        v.VideoId === videoId 
          ? { ...v, IsSaved: data.saved ? 1 : 0 }
          : v
      ))
    } catch (error) {
      console.error('Lỗi save:', error)
    }
  }

  const handleFollow = async (userId) => {
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/follow/${userId}`, {
        method: 'POST'
      })
      const data = await res.json()
      
      setVideos(prev => prev.map(v => 
        v.UserId === userId 
          ? { ...v, IsFollowing: data.following ? 1 : 0 }
          : v
      ))
    } catch (error) {
      console.error('Lỗi follow:', error)
    }
  }

  const handleDeleteVideo = async (videoId) => {
    if (!window.confirm('Bạn có chắc muốn xóa video này?')) return
    try {
      await fetch(`${getServerUrl()}/api/videos/${videoId}`, {
        method: 'DELETE'
      })
      setMyVideos(prev => prev.filter(v => v.VideoId !== videoId))
      setVideos(prev => prev.filter(v => v.VideoId !== videoId))
      toast.success('Đã xóa video')
    } catch (error) {
      console.error('Lỗi xóa video:', error)
      toast.error(error.message || 'Không thể xóa video')
    }
  }

  const handleFileSelect = (e) => {
    const file = e.target.files[0]
    if (!file) return
    if (!file.type.startsWith('video/')) {
      alert('Vui lòng chọn file video')
      return
    }
    if (file.size > 50 * 1024 * 1024) {
      alert('File quá lớn. Tối đa 50MB')
      return
    }
    setPreviewFile(file)
    setShowUpload(true)
  }

  const handleUpload = async () => {
    if (!previewFile) return
    setUploading(true)
    try {
      const uploadResult = await uploadAPI.uploadFile(previewFile)
      if (uploadResult.success) {
        const res = await fetch(`${getServerUrl()}/api/videos`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            videoUrl: uploadResult.file.FileUrl,
            caption: uploadCaption,
            hashtags: uploadHashtags
          })
        })
        
        if (res.ok) {
          alert('Đăng video thành công!')
          setShowUpload(false)
          setUploadCaption('')
          setUploadHashtags('')
          setPreviewFile(null)
          fetchVideos()
          if (activeTab === 'profile') fetchMyVideos()
        }
      }
    } catch (error) {
      console.error('Lỗi upload:', error)
      alert('Không thể đăng video')
    }
    setUploading(false)
  }

  const handleComment = async () => {
    if (!newComment.trim() || sendingComment) return
    const currentVideo = videos[currentIndex]
    if (!currentVideo) return

    setSendingComment(true)
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/${currentVideo.VideoId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content: newComment })
      })

      if (res.ok) {
        const newCommentObj = {
          CommentId: Date.now(),
          Content: newComment,
          CreatedAt: new Date().toISOString(),
          UserId: user?.UserId,
          FullName: user?.FullName,
          Avatar: user?.Avatar
        }
        setComments(prev => [newCommentObj, ...prev])
        setNewComment('')
        setVideos(prev => prev.map(v => 
          v.VideoId === currentVideo.VideoId 
            ? { ...v, CommentCount: (v.CommentCount || 0) + 1 }
            : v
        ))
      }
    } catch (error) {
      console.error('Lỗi gửi comment:', error)
    }
    setSendingComment(false)
  }

  const fetchComments = async (videoId) => {
    setLoadingComments(true)
    try {
      const res = await fetch(`${getServerUrl()}/api/videos/${videoId}/comments`)
      const data = await res.json()
      setComments(Array.isArray(data) ? data : [])
    } catch (error) {
      setComments([])
    }
    setLoadingComments(false)
  }

  const openComments = () => {
    const currentVideo = videos[currentIndex]
    if (currentVideo) {
      fetchComments(currentVideo.VideoId)
      setShowComments(true)
    }
  }

  const handleShare = async (type) => {
    const currentVideo = videos[currentIndex]
    if (!currentVideo) return

    // Record share
    fetch(`${getServerUrl()}/api/videos/${currentVideo.VideoId}/share`, {
      method: 'POST'
    }).catch(() => {})

    const videoUrl = `${window.location.origin}/videos/${currentVideo.VideoId}`
    const shareText = `Xem video hay trên GalaxyVideo: ${currentVideo.Caption || 'Video thú vị!'}`

    switch (type) {
      case 'copy':
        navigator.clipboard.writeText(videoUrl)
        alert('Đã sao chép link!')
        break
      case 'facebook':
        window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(videoUrl)}`, '_blank', 'noopener,noreferrer')
        break
      case 'twitter':
        window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(videoUrl)}`, '_blank', 'noopener,noreferrer')
        break
      default:
        break
    }
    setShowShare(false)
  }

  const playVideoFromGrid = (videoList, index) => {
    setVideos(videoList)
    setCurrentIndex(index)
    setActiveTab('foryou')
    setIsPlaying(true)
  }

  const formatTime = (dateString) => {
    if (!dateString) return ''
    const date = new Date(dateString)
    const now = new Date()
    const diff = Math.floor((now - date) / 1000)
    if (diff < 60) return 'Vừa xong'
    if (diff < 3600) return `${Math.floor(diff / 60)} phút`
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ`
    return `${Math.floor(diff / 86400)} ngày`
  }

  const getAvatarUrl = (item) => {
    if (item?.Avatar && item.Avatar !== 'default-avatar.png') {
      return `${getServerUrl()}/uploads/images/${item.Avatar}`
    }
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${item?.UserId || 'default'}`
  }

  const formatCount = (count) => {
    if (count >= 1000000) return (count / 1000000).toFixed(1) + 'M'
    if (count >= 1000) return (count / 1000).toFixed(1) + 'K'
    return count || 0
  }

  if (loading && activeTab !== 'search' && activeTab !== 'profile') {
    return (
      <div className="galaxy-video-page loading">
        <Loader className="spinner" size={40} />
      </div>
    )
  }

  const currentVideo = videos[currentIndex]

  return (
    <div className="galaxy-video-page">
      {/* Top Tab Navigation */}
      <div className="gv-tabs">
        <div className="gv-tabs-center">
          <button 
            className={`gv-tab-btn ${activeTab === 'foryou' ? 'active' : ''}`}
            onClick={() => setActiveTab('foryou')}
          >
            Dành cho bạn
          </button>
          <button 
            className={`gv-tab-btn ${activeTab === 'following' ? 'active' : ''}`}
            onClick={() => setActiveTab('following')}
          >
            Đang follow
          </button>
          <button 
            className={`gv-tab-btn ${activeTab === 'search' ? 'active' : ''}`}
            onClick={() => setActiveTab('search')}
          >
            Tìm kiếm
          </button>
          <button 
            className={`gv-tab-btn ${activeTab === 'profile' ? 'active' : ''}`}
            onClick={() => setActiveTab('profile')}
          >
            Hồ sơ
          </button>
        </div>
        
        <button className="gv-upload-top-btn" onClick={() => fileInputRef.current?.click()}>
          <Plus size={18} />
          Đăng video
        </button>
        <input type="file" ref={fileInputRef} onChange={handleFileSelect} accept="video/*" hidden />
      </div>

      {/* Main Content */}
      <div className="gv-main">
        {/* Search Tab */}
        {activeTab === 'search' && (
          <div className="gv-search-page">
            <div className="gv-search-header">
              <div className="gv-search-box">
                <Search size={20} />
                <input
                  type="text"
                  placeholder="Tìm kiếm video, người dùng..."
                  aria-label="Tìm kiếm video hoặc người dùng"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
                />
                <button onClick={handleSearch} disabled={searching}>
                  {searching ? <Loader className="spinner" size={18} /> : 'Tìm'}
                </button>
              </div>
            </div>
            
            <div className="gv-search-results">
              {searchResults.length === 0 ? (
                <div className="gv-empty">
                  <Search size={50} />
                  <p>Tìm kiếm video theo caption, hashtag hoặc tên người dùng</p>
                </div>
              ) : (
                <div className="gv-video-grid">
                  {searchResults.map((video, index) => (
                    <div 
                      key={video.VideoId} 
                      className="gv-grid-item"
                      onClick={() => playVideoFromGrid(searchResults, index)}
                    >
                      <video src={`${getServerUrl()}${video.VideoUrl}`} preload="none" muted playsInline />
                      <div className="gv-grid-overlay">
                        <span><Play size={14} /> {formatCount(video.ViewCount)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Profile Tab */}
        {activeTab === 'profile' && (
          <div className="gv-profile-page">
            <div className="gv-profile-header">
              <img src={getAvatarUrl(user)} alt="" className="gv-profile-avatar" decoding="async" />
              <div className="gv-profile-info">
                <h2>@{user?.Username || 'user'}</h2>
                <p>{user?.FullName}</p>
              </div>
              <div className="gv-profile-stats">
                <div className="gv-stat">
                  <strong>{formatCount(userStats?.FollowingCount || 0)}</strong>
                  <span>Đang follow</span>
                </div>
                <div className="gv-stat">
                  <strong>{formatCount(userStats?.FollowerCount || 0)}</strong>
                  <span>Follower</span>
                </div>
                <div className="gv-stat">
                  <strong>{formatCount(userStats?.TotalLikes || 0)}</strong>
                  <span>Thích</span>
                </div>
              </div>
            </div>

            <div className="gv-profile-tabs">
              <button 
                className={profileTab === 'videos' ? 'active' : ''}
                onClick={() => setProfileTab('videos')}
              >
                Video ({myVideos.length})
              </button>
              <button 
                className={profileTab === 'saved' ? 'active' : ''}
                onClick={() => setProfileTab('saved')}
              >
                <Bookmark size={16} /> Đã lưu ({savedVideos.length})
              </button>
              <button 
                className={profileTab === 'liked' ? 'active' : ''}
                onClick={() => setProfileTab('liked')}
              >
                <Heart size={16} /> Đã thích ({likedVideos.length})
              </button>
            </div>

            <div className="gv-profile-content">
              {profileTab === 'videos' && (
                myVideos.length === 0 ? (
                  <div className="gv-empty">
                    <Plus size={50} />
                    <p>Bạn chưa đăng video nào</p>
                    <button onClick={() => fileInputRef.current?.click()}>Đăng video đầu tiên</button>
                  </div>
                ) : (
                  <div className="gv-video-grid">
                    {myVideos.map((video, index) => (
                      <div key={video.VideoId} className="gv-grid-item my-video">
                        <video 
                          src={`${getServerUrl()}${video.VideoUrl}`}
                          preload="none"
                          muted
                          playsInline
                          onClick={() => playVideoFromGrid(myVideos, index)}
                        />
                        <div className="gv-grid-overlay">
                          <span><Play size={14} /> {formatCount(video.ViewCount)}</span>
                        </div>
                        <button 
                          className="gv-delete-btn"
                          onClick={(e) => { e.stopPropagation(); handleDeleteVideo(video.VideoId); }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              )}

              {profileTab === 'saved' && (
                savedVideos.length === 0 ? (
                  <div className="gv-empty">
                    <Bookmark size={50} />
                    <p>Chưa có video đã lưu</p>
                  </div>
                ) : (
                  <div className="gv-video-grid">
                    {savedVideos.map((video, index) => (
                      <div 
                        key={video.VideoId} 
                        className="gv-grid-item"
                        onClick={() => playVideoFromGrid(savedVideos, index)}
                      >
                        <video src={`${getServerUrl()}${video.VideoUrl}`} preload="none" muted playsInline />
                        <div className="gv-grid-overlay">
                          <span><Play size={14} /> {formatCount(video.ViewCount)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {profileTab === 'liked' && (
                likedVideos.length === 0 ? (
                  <div className="gv-empty">
                    <Heart size={50} />
                    <p>Chưa có video đã thích</p>
                  </div>
                ) : (
                  <div className="gv-video-grid">
                    {likedVideos.map((video, index) => (
                      <div 
                        key={video.VideoId} 
                        className="gv-grid-item"
                        onClick={() => playVideoFromGrid(likedVideos, index)}
                      >
                        <video src={`${getServerUrl()}${video.VideoUrl}`} preload="none" muted playsInline />
                        <div className="gv-grid-overlay">
                          <span><Play size={14} /> {formatCount(video.ViewCount)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {/* Video Feed */}
        {(activeTab === 'foryou' || activeTab === 'following') && (
          <>
            {videos.length === 0 ? (
              <div className="gv-no-videos">
                <div className="gv-no-videos-icon">🎥</div>
                <h3>{activeTab === 'following' ? 'Chưa có video từ người bạn follow' : 'Chưa có video nào'}</h3>
                <p>{activeTab === 'following' ? 'Hãy follow thêm người để xem video của họ!' : 'Hãy là người đầu tiên đăng video!'}</p>
                <button className="gv-first-upload-btn" onClick={() => fileInputRef.current?.click()}>
                  <Plus size={18} /> Đăng video
                </button>
              </div>
            ) : (
              <div 
                className="gv-video-feed"
                ref={containerRef}
                onWheel={handleWheel}
                onTouchStart={handleTouchStart}
                onTouchEnd={handleTouchEnd}
              >
                <div 
                  className="gv-video-slider"
                  style={{ transform: `translate3d(0, -${currentIndex * 100}%, 0)` }}
                >
                  {videos.map((video, index) => (
                    <div 
                      key={video.VideoId} 
                      className="gv-video-item"
                    >
                      {/* Video Player */}
                      <div className="gv-video-wrapper">
                        <video
                          ref={el => videoRefs.current[index] = el}
                          src={shouldLoadAdjacentMedia(index, currentIndex) ? `${getServerUrl()}${video.VideoUrl}` : undefined}
                          preload={index === currentIndex ? 'auto' : 'metadata'}
                          autoPlay={index === currentIndex && isPlaying}
                          loop
                          playsInline
                          muted={isMuted}
                          onClick={() => setIsPlaying(!isPlaying)}
                          className={`gv-video-player ${videoOrientations[video.VideoId] || ''}`}
                          onLoadedMetadata={(e) => {
                            const v = e.target
                            const orientation = v.videoWidth > v.videoHeight ? 'landscape' : 'portrait'
                            setVideoOrientations(prev => ({ ...prev, [video.VideoId]: orientation }))
                          }}
                          onCanPlay={(event) => {
                            if (index === currentIndex && isPlaying) {
                              event.currentTarget.play().catch(() => {})
                            }
                          }}
                        />
                        
                        {!isPlaying && index === currentIndex && (
                          <div className="gv-play-overlay" onClick={() => setIsPlaying(true)}>
                            <Play size={60} fill="white" />
                          </div>
                        )}
                      </div>

                      {/* Video Info - Bottom */}
                      <div className="gv-video-info">
                      <div className="gv-author-row">
                        <img src={getAvatarUrl(video)} alt="" className="gv-author-avatar" loading="lazy" decoding="async" />
                        <span className="gv-author-name">@{video.Username || 'user'}</span>
                        {video.UserId !== user?.UserId && (
                          <button 
                            className={`gv-follow-btn ${video.IsFollowing ? 'following' : ''}`}
                            onClick={(e) => { e.stopPropagation(); handleFollow(video.UserId); }}
                          >
                            {video.IsFollowing ? 'Đang follow' : 'Follow'}
                          </button>
                        )}
                      </div>
                      <p className="gv-caption">{video.Caption || ''}</p>
                      {video.Hashtags && <p className="gv-hashtags">{video.Hashtags}</p>}
                      <div className="gv-music-row">
                        <Music2 size={14} />
                        <span>{video.MusicName || 'Nhạc gốc'}</span>
                      </div>
                    </div>

                    {/* Action Buttons - Right Side */}
                    <div className="gv-actions">
                      <button className={`gv-action ${video.IsLiked ? 'liked' : ''}`} onClick={() => handleLike(video.VideoId)}>
                        <Heart size={28} fill={video.IsLiked ? 'var(--primary-pink)' : 'none'} />
                        <span>{formatCount(video.LikeCount)}</span>
                      </button>
                      <button className="gv-action" onClick={openComments}>
                        <MessageCircle size={28} />
                        <span>{formatCount(video.CommentCount)}</span>
                      </button>
                      <button className={`gv-action ${video.IsSaved ? 'saved' : ''}`} onClick={() => handleSave(video.VideoId)}>
                        {video.IsSaved ? <BookmarkCheck size={28} /> : <Bookmark size={28} />}
                        <span>Lưu</span>
                      </button>
                      <button className="gv-action" onClick={() => setShowShare(true)}>
                        <Share2 size={28} />
                        <span>Chia sẻ</span>
                      </button>
                    </div>
                  </div>
                  ))}
                </div>

                {/* Navigation */}
                <div className="gv-nav">
                  <button onClick={() => handleScroll('up')} disabled={currentIndex === 0}>
                    <ChevronUp size={24} />
                  </button>
                  <span>{currentIndex + 1}/{videos.length}</span>
                  <button onClick={() => handleScroll('down')} disabled={currentIndex === videos.length - 1}>
                    <ChevronDown size={24} />
                  </button>
                </div>

                {/* Mute Button */}
                <button className="gv-mute" onClick={() => setIsMuted(!isMuted)}>
                  {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Upload Modal */}
      {showUpload && (
        <div className="gv-modal-overlay" onClick={closeUploadDialog}>
          <div ref={uploadDialogRef} className="gv-upload-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Đăng video mới" tabIndex={-1}>
            <button className="gv-close-modal" onClick={closeUploadDialog} aria-label="Đóng cửa sổ đăng video">
              <X size={24} aria-hidden="true" />
            </button>
            <h2>🎬 Đăng video mới</h2>
            
            {previewFile ? (
              <div className="gv-upload-preview">
                <video src={previewUrl} controls preload="metadata" playsInline />
              </div>
            ) : (
              <div className="gv-upload-area" onClick={() => fileInputRef.current?.click()}>
                <Plus size={50} />
                <span>Chọn video để tải lên</span>
                <small>MP4, WebM (tối đa 100MB)</small>
              </div>
            )}

            <textarea
              placeholder="Viết caption cho video..."
              value={uploadCaption}
              onChange={e => setUploadCaption(e.target.value)}
              className="gv-caption-input"
            />
            
            <input
              type="text"
              placeholder="#hashtag1 #hashtag2..."
              value={uploadHashtags}
              onChange={e => setUploadHashtags(e.target.value)}
              className="gv-hashtag-input"
            />

            <button 
              className="gv-submit-upload"
              onClick={handleUpload}
              disabled={!previewFile || uploading}
            >
              {uploading ? <><Loader className="spinner" size={18} /> Đang đăng...</> : 'Đăng video'}
            </button>
          </div>
        </div>
      )}

      {/* Comments Modal */}
      {showComments && (
        <div className="gv-modal-overlay" onClick={() => setShowComments(false)}>
          <div ref={commentsDialogRef} className="gv-comments-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Bình luận video" tabIndex={-1}>
            <div className="gv-comments-header">
              <h3>{formatCount(currentVideo?.CommentCount || 0)} bình luận</h3>
              <button onClick={() => setShowComments(false)} aria-label="Đóng bình luận"><X size={22} aria-hidden="true" /></button>
            </div>
            <div className="gv-comments-list">
              {loadingComments ? (
                <div className="gv-loading"><Loader className="spinner" size={30} /></div>
              ) : comments.length === 0 ? (
                <p className="gv-no-comments">Chưa có bình luận nào</p>
              ) : (
                comments.map(comment => (
                  <div key={comment.CommentId} className="gv-comment-item">
                    <img src={getAvatarUrl(comment)} alt="" />
                    <div className="gv-comment-content">
                      <div className="gv-comment-header">
                        <span className="gv-comment-author">{comment.FullName}</span>
                        <span className="gv-comment-time">{formatTime(comment.CreatedAt)}</span>
                      </div>
                      <p>{comment.Content}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="gv-comment-input">
              <img src={getAvatarUrl(user)} alt="" />
              <input
                type="text"
                placeholder="Thêm bình luận..."
                value={newComment}
                onChange={e => setNewComment(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleComment()}
              />
              <button onClick={handleComment} disabled={sendingComment || !newComment.trim()}>
                {sendingComment ? <Loader className="spinner" size={18} /> : <Send size={20} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Share Modal */}
      {showShare && (
        <div className="gv-modal-overlay" onClick={() => setShowShare(false)}>
          <div ref={shareDialogRef} className="gv-share-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Chia sẻ video" tabIndex={-1}>
            <div className="gv-share-header">
              <h3>Chia sẻ video</h3>
              <button onClick={() => setShowShare(false)} aria-label="Đóng chia sẻ"><X size={22} aria-hidden="true" /></button>
            </div>
            <div className="gv-share-options">
              <button onClick={() => handleShare('copy')}>
                <div className="gv-share-icon copy"><Copy size={24} /></div>
                <span>Sao chép</span>
              </button>
              <button onClick={() => handleShare('facebook')}>
                <div className="gv-share-icon facebook"><Facebook size={24} /></div>
                <span>Facebook</span>
              </button>
              <button onClick={() => handleShare('twitter')}>
                <div className="gv-share-icon twitter">
                  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
                  </svg>
                </div>
                <span>Twitter/X</span>
              </button>
            </div>
            <div className="gv-share-link">
              <Link2 size={18} />
              <input 
                type="text" 
                value={`${window.location.origin}/videos/${currentVideo?.VideoId}`}
                readOnly
              />
              <button onClick={() => handleShare('copy')}>Sao chép</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default GalaxyVideo
