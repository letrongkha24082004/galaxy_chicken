import { useState, useEffect, useRef } from 'react';
import { storiesAPI } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { getServerUrl } from '../../utils/url';
import useAccessibleDialog from '../../hooks/useAccessibleDialog';
import './Stories.css';

const Stories = () => {
  const { user } = useAuth();
  const [storyGroups, setStoryGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [currentGroup, setCurrentGroup] = useState(null);
  const [currentStoryIndex, setCurrentStoryIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [createModal, setCreateModal] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState('');
  const [caption, setCaption] = useState('');
  const [captionPosition, setCaptionPosition] = useState({ x: 50, y: 80 }); // % position
  const [captionRotation, setCaptionRotation] = useState(0); // degrees
  const [uploading, setUploading] = useState(false);
  const previewRef = useRef(null);
  const captionRef = useRef(null);
  const rotateStartAngle = useRef(0);
  const [showCamera, setShowCamera] = useState(false);
  const [cameraStream, setCameraStream] = useState(null);
  const [isLiked, setIsLiked] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const progressInterval = useRef(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  
  // Archive stories
  const [archiveModal, setArchiveModal] = useState(false);
  const [archiveStories, setArchiveStories] = useState([]);
  const [archiveUser, setArchiveUser] = useState(null);
  const [loadingArchive, setLoadingArchive] = useState(false);
  const [currentArchiveIndex, setCurrentArchiveIndex] = useState(0);
  const [archiveDragOffset, setArchiveDragOffset] = useState(0);
  const [isDraggingArchive, setIsDraggingArchive] = useState(false);
  const [deletingStoryId, setDeletingStoryId] = useState(null);
  const archiveDragStart = useRef(0);

  useEffect(() => {
    fetchStories();
  }, []);

  useEffect(() => {
    if (!selectedFile) {
      setSelectedPreviewUrl('');
      return undefined;
    }

    const objectUrl = URL.createObjectURL(selectedFile);
    setSelectedPreviewUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [selectedFile]);

  const fetchStories = async () => {
    try {
      const res = await storiesAPI.getAll();
      setStoryGroups(res.storyGroups || []);
    } catch (error) {
      console.error('Error fetching stories:', error);
    } finally {
      setLoading(false);
    }
  };

  const openStoryViewer = (group, index = 0) => {
    setCurrentGroup(group);
    setCurrentStoryIndex(index);
    setViewerOpen(true);
    setProgress(0);
    setIsLiked(false);
    setReplyText('');
    markAsViewed(group.stories[index].StoryId);
    checkStoryLiked(group.stories[index].StoryId);
    startProgress();
  };

  // Mở archive stories của user
  const openArchive = async (group, e) => {
    e.stopPropagation(); // Ngăn click lan ra box
    setArchiveUser(group.user);
    setLoadingArchive(true);
    setArchiveModal(true);
    
    try {
      const res = await storiesAPI.getUserStories(group.user.userId);
      setArchiveStories(res.stories || []);
    } catch (error) {
      console.error('Error fetching archive:', error);
    } finally {
      setLoadingArchive(false);
    }
  };

  const closeArchive = () => {
    setArchiveModal(false);
    setArchiveStories([]);
    setArchiveUser(null);
    setCurrentArchiveIndex(0);
    setArchiveDragOffset(0);
  };

  // Archive drag handlers
  const handleArchiveMouseDown = (e) => {
    setIsDraggingArchive(true);
    archiveDragStart.current = e.clientX;
  };

  const handleArchiveMouseMove = (e) => {
    if (!isDraggingArchive) return;
    const diff = e.clientX - archiveDragStart.current;
    setArchiveDragOffset(diff);
  };

  const handleArchiveMouseUp = () => {
    if (!isDraggingArchive) return;
    
    const threshold = 100;
    if (archiveDragOffset < -threshold && currentArchiveIndex < archiveStories.length - 1) {
      setCurrentArchiveIndex(prev => prev + 1);
    } else if (archiveDragOffset > threshold && currentArchiveIndex > 0) {
      setCurrentArchiveIndex(prev => prev - 1);
    }
    
    setArchiveDragOffset(0);
    setIsDraggingArchive(false);
  };

  const handleArchiveTouchStart = (e) => {
    setIsDraggingArchive(true);
    archiveDragStart.current = e.touches[0].clientX;
  };

  const handleArchiveTouchMove = (e) => {
    if (!isDraggingArchive) return;
    const diff = e.touches[0].clientX - archiveDragStart.current;
    setArchiveDragOffset(diff);
  };

  const handleArchiveTouchEnd = () => {
    handleArchiveMouseUp();
  };

  // Xem story từ archive
  const viewArchiveStory = (story, index) => {
    const archiveGroup = {
      user: archiveUser,
      stories: archiveStories
    };
    setCurrentGroup(archiveGroup);
    setCurrentStoryIndex(index);
    setViewerOpen(true);
    setArchiveModal(false);
    setProgress(0);
    startProgress();
  };

  const closeViewer = () => {
    setViewerOpen(false);
    setCurrentGroup(null);
    setCurrentStoryIndex(0);
    setIsLiked(false);
    setReplyText('');
    clearInterval(progressInterval.current);
  };

  // Kiểm tra đã like story chưa
  const checkStoryLiked = async (storyId) => {
    try {
      const res = await storiesAPI.checkLiked(storyId);
      setIsLiked(res.liked || false);
    } catch (error) {
      console.error('Error checking like:', error);
    }
  };

  // Toggle like story
  const handleLikeStory = async () => {
    if (!currentStory) return;
    try {
      const res = await storiesAPI.react(currentStory.StoryId, 'like');
      if (res.success) {
        setIsLiked(res.liked);
      }
    } catch (error) {
      console.error('Error liking story:', error);
    }
  };

  // Gửi reply story
  const handleReplyStory = async () => {
    if (!currentStory || !replyText.trim() || sendingReply) return;
    
    setSendingReply(true);
    try {
      const res = await storiesAPI.reply(currentStory.StoryId, replyText.trim());
      if (res.success) {
        setReplyText('');
        alert('Đã gửi tin nhắn!');
      } else {
        alert(res.message || 'Lỗi gửi tin nhắn');
      }
    } catch (error) {
      alert('Lỗi gửi tin nhắn');
    } finally {
      setSendingReply(false);
    }
  };

  const startProgress = () => {
    clearInterval(progressInterval.current);
    setProgress(0);
    progressInterval.current = setInterval(() => {
      setProgress(prev => {
        if (prev >= 100) {
          nextStory();
          return 0;
        }
        return prev + 2;
      });
    }, 100);
  };

  const nextStory = () => {
    if (!currentGroup) return;
    
    if (currentStoryIndex < currentGroup.stories.length - 1) {
      const nextIndex = currentStoryIndex + 1;
      setCurrentStoryIndex(nextIndex);
      setProgress(0);
      setIsLiked(false);
      markAsViewed(currentGroup.stories[nextIndex].StoryId);
      checkStoryLiked(currentGroup.stories[nextIndex].StoryId);
    } else {
      const currentGroupIndex = storyGroups.findIndex(g => g.user.userId === currentGroup.user.userId);
      if (currentGroupIndex < storyGroups.length - 1) {
        const nextGroup = storyGroups[currentGroupIndex + 1];
        setCurrentGroup(nextGroup);
        setCurrentStoryIndex(0);
        setProgress(0);
        setIsLiked(false);
        markAsViewed(nextGroup.stories[0].StoryId);
        checkStoryLiked(nextGroup.stories[0].StoryId);
      } else {
        closeViewer();
      }
    }
  };

  const prevStory = () => {
    if (currentStoryIndex > 0) {
      const prevIndex = currentStoryIndex - 1;
      setCurrentStoryIndex(prevIndex);
      setProgress(0);
      setIsLiked(false);
      checkStoryLiked(currentGroup.stories[prevIndex].StoryId);
    } else {
      const currentGroupIndex = storyGroups.findIndex(g => g.user.userId === currentGroup.user.userId);
      if (currentGroupIndex > 0) {
        const prevGroup = storyGroups[currentGroupIndex - 1];
        setCurrentGroup(prevGroup);
        setCurrentStoryIndex(prevGroup.stories.length - 1);
        setProgress(0);
        setIsLiked(false);
        checkStoryLiked(prevGroup.stories[prevGroup.stories.length - 1].StoryId);
      }
    }
  };

  const markAsViewed = async (storyId) => {
    try {
      await storiesAPI.view(storyId);
    } catch (error) {
      console.error('Error marking story as viewed:', error);
    }
  };

  const handleFileSelect = (e) => {
    const file = e.target.files[0];
    if (file) {
      if (file.size > 50 * 1024 * 1024) {
        alert('File quá lớn. Tối đa 50MB');
        return;
      }
      setSelectedFile(file);
      setCreateModal(true);
      // Reset caption position và rotation
      setCaptionPosition({ x: 50, y: 80 });
      setCaptionRotation(0);
    }
  };

  // Caption drag handlers
  const handleCaptionMouseDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    const preview = previewRef.current;
    if (!preview) return;
    
    const rect = preview.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startPosX = captionPosition.x;
    const startPosY = captionPosition.y;
    
    const handleMouseMove = (moveEvent) => {
      const deltaX = ((moveEvent.clientX - startX) / rect.width) * 100;
      const deltaY = ((moveEvent.clientY - startY) / rect.height) * 100;
      
      setCaptionPosition({
        x: Math.max(5, Math.min(95, startPosX + deltaX)),
        y: Math.max(5, Math.min(95, startPosY + deltaY))
      });
    };
    
    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Caption touch handlers (mobile)
  const handleCaptionTouchStart = (e) => {
    e.stopPropagation();
    
    const preview = previewRef.current;
    if (!preview) return;
    
    const touch = e.touches[0];
    const rect = preview.getBoundingClientRect();
    const startX = touch.clientX;
    const startY = touch.clientY;
    const startPosX = captionPosition.x;
    const startPosY = captionPosition.y;
    
    const handleTouchMove = (moveEvent) => {
      const moveTouch = moveEvent.touches[0];
      const deltaX = ((moveTouch.clientX - startX) / rect.width) * 100;
      const deltaY = ((moveTouch.clientY - startY) / rect.height) * 100;
      
      setCaptionPosition({
        x: Math.max(5, Math.min(95, startPosX + deltaX)),
        y: Math.max(5, Math.min(95, startPosY + deltaY))
      });
    };
    
    const handleTouchEnd = () => {
      document.removeEventListener('touchmove', handleTouchMove);
      document.removeEventListener('touchend', handleTouchEnd);
    };
    
    document.addEventListener('touchmove', handleTouchMove);
    document.addEventListener('touchend', handleTouchEnd);
  };

  // Rotate caption
  const handleRotateMouseDown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    
    const captionEl = captionRef.current;
    if (!captionEl) return;
    
    const rect = captionEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    
    const startAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * (180 / Math.PI);
    rotateStartAngle.current = captionRotation - startAngle;
    
    const handleMouseMove = (moveEvent) => {
      const angle = Math.atan2(moveEvent.clientY - centerY, moveEvent.clientX - centerX) * (180 / Math.PI);
      setCaptionRotation(rotateStartAngle.current + angle);
    };
    
    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  // Mở camera
  const openCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      alert('Camera cần kết nối HTTPS khi mở web trên điện thoại. Hãy dùng địa chỉ HTTPS và thử lại.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'user', width: 720, height: 1280 }, 
        audio: false 
      });
      setCameraStream(stream);
      setShowCamera(true);
      
      // Đợi một chút để video element được render
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 100);
    } catch (error) {
      console.error('Không thể truy cập camera:', error);
      alert('Không thể truy cập camera. Vui lòng cho phép quyền truy cập camera.');
    }
  };

  // Đóng camera
  const closeCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
    setShowCamera(false);
  };

  // Chụp ảnh
  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;
    
    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    
    const ctx = canvas.getContext('2d');
    // Lật ảnh ngang (mirror) cho selfie
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0);
    
    canvas.toBlob((blob) => {
      const file = new File([blob], `story_${Date.now()}.jpg`, { type: 'image/jpeg' });
      setSelectedFile(file);
      closeCamera();
      setCreateModal(true);
    }, 'image/jpeg', 0.9);
  };

  const handleCreateStory = async () => {
    if (!selectedFile) return;
    
    setUploading(true);
    try {
      const res = await storiesAPI.create(
        selectedFile, 
        caption, 
        'friends',
        caption ? captionPosition : null,
        captionRotation
      );
      if (res.success) {
        setCreateModal(false);
        setSelectedFile(null);
        setCaption('');
        setCaptionPosition({ x: 50, y: 80 });
        setCaptionRotation(0);
        fetchStories();
      } else {
        alert(res.message || 'Lỗi tạo story');
      }
    } catch (error) {
      alert('Lỗi tạo story');
    } finally {
      setUploading(false);
    }
  };

  const isOwnStoryUser = (userId) => (
    Number.isInteger(Number(userId))
    && Number(userId) === Number(user?.UserId)
  );

  const handleDeleteStory = async (storyId) => {
    if (deletingStoryId !== null) return;
    if (!confirm('Xóa story này?')) return;

    setDeletingStoryId(storyId);
    try {
      const res = await storiesAPI.delete(storyId);
      if (res.success) {
        if (currentStory?.StoryId === storyId) {
          closeViewer();
        }

        setArchiveStories((stories) => {
          const remainingStories = stories.filter((story) => story.StoryId !== storyId);
          setCurrentArchiveIndex((index) => Math.max(0, Math.min(index, remainingStories.length - 1)));
          return remainingStories;
        });
        await fetchStories();
      } else {
        alert(res.message || 'Lỗi xóa story');
      }
    } catch (error) {
      alert('Lỗi xóa story');
    } finally {
      setDeletingStoryId(null);
    }
  };

  const closeCreateStory = () => {
    setCreateModal(false);
    setSelectedFile(null);
    setCaption('');
    setCaptionPosition({ x: 50, y: 80 });
    setCaptionRotation(0);
  };

  const formatTimeAgo = (dateString) => {
    const now = new Date();
    const date = new Date(dateString);
    const diff = Math.floor((now - date) / 1000);
    
    if (diff < 60) return 'Vừa xong';
    if (diff < 3600) return `${Math.floor(diff / 60)} phút trước`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} giờ trước`;
    return `${Math.floor(diff / 86400)} ngày trước`;
  };

  const viewerDialogRef = useAccessibleDialog(viewerOpen, closeViewer);
  const createDialogRef = useAccessibleDialog(createModal && Boolean(selectedFile), closeCreateStory);
  const cameraDialogRef = useAccessibleDialog(showCamera, closeCamera);
  const archiveDialogRef = useAccessibleDialog(archiveModal, closeArchive);

  if (loading) {
    return (
      <div className="stories-container">
        <div className="stories-loading">Đang tải tin mới...</div>
      </div>
    );
  }

  const currentStory = currentGroup?.stories[currentStoryIndex];

  return (
    <div className="stories-container">
      <div className="stories-header">
        <h3>Tin mới nhất</h3>
      </div>

      <div className="stories-list">
        {/* Nút tạo story - mở camera */}
        <div className="story-item create-story" onClick={openCamera}>
          <div className="story-avatar">
            <span>📷</span>
          </div>
          <div className="story-info">
            <span className="story-username">Tạo tin của bạn</span>
            <span className="story-time">Chụp ảnh ngay</span>
          </div>
        </div>

        {/* Danh sách stories */}
        {storyGroups.length === 0 ? (
          <div className="stories-empty">
            Chưa có tin mới nào từ bạn bè
          </div>
        ) : (
          storyGroups.map(group => (
            <div 
              key={group.user.userId} 
              className={`story-item ${group.hasUnviewed ? 'unviewed' : ''}`}
              onClick={() => openStoryViewer(group)}
              style={{
                backgroundImage: `url(${getServerUrl()}${group.stories[0].MediaUrl})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center'
              }}
            >
              <div className="story-overlay"></div>
              <div className="story-avatar" onClick={(e) => openArchive(group, e)} title="Xem tất cả tin">
                <img 
                  src={group.user.avatar && group.user.avatar !== 'default-avatar.png'
                    ? `${getServerUrl()}/uploads/images/${group.user.avatar}`
                    : `https://api.dicebear.com/7.x/avataaars/svg?seed=${group.user.userId}`} 
                  alt="" 
                />
              </div>
              <div className="story-info">
                <span className="story-username">{group.user.fullName}</span>
                <span className="story-time">
                  {formatTimeAgo(group.stories[0].CreatedAt)}
                </span>
              </div>
              {group.stories.length > 1 && (
                <span className="story-count">{group.stories.length} tin</span>
              )}
              {isOwnStoryUser(group.user.userId) && (
                <button
                  type="button"
                  className="story-card-delete-btn"
                  aria-label="Xóa story này"
                  title="Xóa story"
                  disabled={deletingStoryId === group.stories[0].StoryId}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleDeleteStory(group.stories[0].StoryId);
                  }}
                >
                  {deletingStoryId === group.stories[0].StoryId ? '…' : '🗑️'}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Story Viewer Modal */}
      {viewerOpen && currentStory && (
        <div className="story-viewer">
          <div className="story-viewer-overlay" onClick={closeViewer} />
          
          <div ref={viewerDialogRef} className="story-viewer-content" role="dialog" aria-modal="true" aria-label="Xem tin" tabIndex={-1}>
            <div className="story-progress-container">
              {currentGroup.stories.map((_, idx) => (
                <div key={idx} className="story-progress-bar">
                  <div 
                    className="story-progress-fill"
                    style={{ 
                      width: idx < currentStoryIndex ? '100%' : 
                             idx === currentStoryIndex ? `${progress}%` : '0%' 
                    }}
                  />
                </div>
              ))}
            </div>

            <div className="story-viewer-header">
              <img 
                src={currentGroup.user.avatar && currentGroup.user.avatar !== 'default-avatar.png'
                  ? `${getServerUrl()}/uploads/images/${currentGroup.user.avatar}`
                  : `https://api.dicebear.com/7.x/avataaars/svg?seed=${currentGroup.user.userId}`} 
                alt="" 
              />
              <div className="story-user-info">
                <span className="story-user-name">{currentGroup.user.fullName}</span>
                <span className="story-time-viewer">
                  {formatTimeAgo(currentStory.CreatedAt)}
                </span>
              </div>
              <button className="story-close-btn" onClick={closeViewer} aria-label="Đóng tin">✕</button>
            </div>

            <div className="story-media">
              {currentStory.MediaType === 'video' ? (
                <video src={`${getServerUrl()}${currentStory.MediaUrl}`} autoPlay muted loop playsInline preload="auto" />
              ) : (
                <img src={`${getServerUrl()}${currentStory.MediaUrl}`} alt="" decoding="async" />
              )}
              
              {currentStory.Caption && (
                <div 
                  className="story-caption"
                  style={{
                    left: `${currentStory.CaptionX || 50}%`,
                    top: `${currentStory.CaptionY || 80}%`,
                    bottom: 'auto',
                    transform: `translate(-50%, -50%) rotate(${currentStory.CaptionRotation || 0}deg)`
                  }}
                >
                  {currentStory.Caption}
                </div>
              )}
            </div>

            <button type="button" className="story-nav story-nav-prev" onClick={prevStory} aria-label="Tin trước" />
            <button type="button" className="story-nav story-nav-next" onClick={nextStory} aria-label="Tin tiếp theo" />

            {isOwnStoryUser(currentGroup.user.userId) && (
              <div className="story-viewer-footer">
                <span className="story-views">👁️ {currentStory.ViewCount || 0} lượt xem</span>
                <button
                  type="button"
                  onClick={() => handleDeleteStory(currentStory.StoryId)}
                  className="story-delete-btn"
                  disabled={deletingStoryId === currentStory.StoryId}
                >
                  {deletingStoryId === currentStory.StoryId ? 'Đang xóa…' : '🗑️ Xóa'}
                </button>
              </div>
            )}

            {/* Like & Reply cho story của người khác */}
            {!isOwnStoryUser(currentGroup.user.userId) && (
              <div className="story-interact-footer">
                <div className="story-reply-input">
                  <input
                    type="text"
                    placeholder="Trả lời tin..."
                    aria-label="Trả lời tin"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleReplyStory()}
                  />
                  <button 
                    className="story-send-btn" 
                    onClick={handleReplyStory}
                    disabled={!replyText.trim() || sendingReply}
                  >
                    {sendingReply ? '...' : '➤'}
                  </button>
                </div>
                <button 
                  className={`story-like-btn ${isLiked ? 'liked' : ''}`}
                  onClick={handleLikeStory}
                >
                  {isLiked ? '❤️' : '🤍'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Story Modal */}
      {createModal && selectedFile && (
        <div className="create-story-modal">
          <div className="create-story-overlay" onClick={closeCreateStory} />
          <div ref={createDialogRef} className="create-story-content" role="dialog" aria-modal="true" aria-labelledby="create-story-title" tabIndex={-1}>
            <h3 id="create-story-title">Tạo tin mới</h3>
            
            <div className="story-preview" ref={previewRef}>
              {selectedFile.type.startsWith('video/') ? (
                <video src={selectedPreviewUrl} controls playsInline preload="metadata" />
              ) : (
                <img src={selectedPreviewUrl} alt="" decoding="async" />
              )}
              
              {/* Draggable & Rotatable Caption */}
              {caption && (
                <div 
                  ref={captionRef}
                  className="story-caption-editable"
                  style={{
                    left: `${captionPosition.x}%`,
                    top: `${captionPosition.y}%`,
                    transform: `translate(-50%, -50%) rotate(${captionRotation}deg)`
                  }}
                  onMouseDown={handleCaptionMouseDown}
                  onTouchStart={handleCaptionTouchStart}
                >
                  <span>{caption}</span>
                  <div 
                    className="caption-rotate-handle"
                    onMouseDown={handleRotateMouseDown}
                  >
                    ↻
                  </div>
                </div>
              )}
            </div>

            <input
              type="text"
              className="caption-input"
              placeholder="Thêm chú thích... (kéo để di chuyển)"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={100}
            />

            <div className="create-story-actions">
              <button onClick={closeCreateStory} className="btn-cancel">Hủy</button>
              <button onClick={handleCreateStory} disabled={uploading} className="btn-create">
                {uploading ? 'Đang đăng...' : 'Đăng tin'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Camera Modal */}
      {showCamera && (
        <div className="camera-modal">
          <div className="camera-overlay" onClick={closeCamera} />
          <div ref={cameraDialogRef} className="camera-content" role="dialog" aria-modal="true" aria-labelledby="camera-title" tabIndex={-1}>
            <div className="camera-header">
              <h3 id="camera-title">📷 Chụp ảnh Story</h3>
              <button className="camera-close" onClick={closeCamera} aria-label="Đóng camera">✕</button>
            </div>
            
            <div className="camera-view">
              <video 
                ref={videoRef} 
                autoPlay 
                playsInline 
                muted
                style={{ transform: 'scaleX(-1)' }}
              />
              <canvas ref={canvasRef} style={{ display: 'none' }} />
            </div>
            
            <div className="camera-controls">
              <button className="capture-btn" onClick={capturePhoto} aria-label="Chụp ảnh">
                <span className="capture-icon"></span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Archive Stories Modal - Swipeable Cards */}
      {archiveModal && (
        <div className="archive-modal">
          <div className="archive-overlay" onClick={closeArchive} />
          <div ref={archiveDialogRef} className="archive-content" role="dialog" aria-modal="true" aria-labelledby="archive-title" tabIndex={-1}>
            <button className="archive-close" onClick={closeArchive} aria-label="Đóng kho tin">✕</button>
            
            <div className="archive-user-header">
              <img 
                src={archiveUser?.avatar && archiveUser.avatar !== 'default-avatar.png'
                  ? `${getServerUrl()}/uploads/images/${archiveUser.avatar}`
                  : `https://api.dicebear.com/7.x/avataaars/svg?seed=${archiveUser?.userId}`}
                alt=""
              />
              <div>
                <h3 id="archive-title">{archiveUser?.fullName}</h3>
                <span>{archiveStories.length} tin đã đăng</span>
              </div>
            </div>

            {loadingArchive ? (
              <div className="archive-loading">Đang tải...</div>
            ) : archiveStories.length === 0 ? (
              <div className="archive-empty">Chưa có tin nào</div>
            ) : (
              <div 
                className="archive-cards-container"
                onMouseDown={handleArchiveMouseDown}
                onMouseMove={handleArchiveMouseMove}
                onMouseUp={handleArchiveMouseUp}
                onMouseLeave={handleArchiveMouseUp}
                onTouchStart={handleArchiveTouchStart}
                onTouchMove={handleArchiveTouchMove}
                onTouchEnd={handleArchiveTouchEnd}
              >
                <div 
                  className="archive-cards-wrapper"
                  style={{ 
                    transform: `translateX(${-currentArchiveIndex * 280 + archiveDragOffset}px)` 
                  }}
                >
                  {archiveStories.map((story, index) => {
                    const distance = Math.abs(index - currentArchiveIndex);
                    const scale = distance === 0 ? 1 : Math.max(0.7, 1 - distance * 0.15);
                    const opacity = distance === 0 ? 1 : Math.max(0.5, 1 - distance * 0.25);
                    
                    return (
                      <div 
                        key={story.StoryId} 
                        className={`archive-card ${index === currentArchiveIndex ? 'active' : ''}`}
                        style={{
                          transform: `scale(${scale})`,
                          opacity: opacity,
                          zIndex: archiveStories.length - distance
                        }}
                        onClick={() => !isDraggingArchive && setCurrentArchiveIndex(index)}
                      >
                        <div className="archive-card-media">
                          {story.MediaType === 'video' ? (
                            <video src={`${getServerUrl()}${story.MediaUrl}`} preload="none" muted playsInline />
                          ) : (
                            <img src={`${getServerUrl()}${story.MediaUrl}`} alt="" loading="lazy" decoding="async" />
                          )}
                          {story.Caption && (
                            <div 
                              className="archive-card-caption"
                              style={{
                                left: `${story.CaptionX || 50}%`,
                                top: `${story.CaptionY || 80}%`,
                                transform: `translate(-50%, -50%) rotate(${story.CaptionRotation || 0}deg)`
                              }}
                            >
                              {story.Caption}
                            </div>
                          )}
                        </div>
                        <div className="archive-card-info">
                          <span className="archive-card-time">{formatTimeAgo(story.CreatedAt)}</span>
                          <span className="archive-card-views">👁 {story.ViewCount || 0}</span>
                        </div>
                        {isOwnStoryUser(archiveUser?.userId) && (
                          <button
                            type="button"
                            className="archive-card-delete-btn"
                            aria-label="Xóa story này"
                            title="Xóa story"
                            disabled={deletingStoryId === story.StoryId}
                            onMouseDown={(event) => event.stopPropagation()}
                            onTouchStart={(event) => event.stopPropagation()}
                            onClick={(event) => {
                              event.stopPropagation();
                              handleDeleteStory(story.StoryId);
                            }}
                          >
                            {deletingStoryId === story.StoryId ? '…' : '🗑️'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                
                {/* Indicators */}
                <div className="archive-indicators">
                  {archiveStories.map((_, index) => (
                    <span 
                      key={index} 
                      className={`archive-indicator ${index === currentArchiveIndex ? 'active' : ''}`}
                      onClick={() => setCurrentArchiveIndex(index)}
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="archive-nav-hint">
              ← Kéo để xem thêm →
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Stories;
