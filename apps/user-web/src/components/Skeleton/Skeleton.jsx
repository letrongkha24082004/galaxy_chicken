import './Skeleton.css'

// Base Skeleton component
export function Skeleton({ width, height, borderRadius = '8px', className = '' }) {
  return (
    <div 
      className={`skeleton ${className}`}
      style={{ width, height, borderRadius }}
    />
  )
}

// Post Card Skeleton
export function PostSkeleton() {
  return (
    <div className="skeleton-post">
      <div className="skeleton-post-header">
        <Skeleton width="42px" height="42px" borderRadius="50%" />
        <div className="skeleton-post-info">
          <Skeleton width="120px" height="14px" />
          <Skeleton width="80px" height="12px" />
        </div>
      </div>
      <div className="skeleton-post-content">
        <Skeleton width="100%" height="14px" />
        <Skeleton width="80%" height="14px" />
        <Skeleton width="60%" height="14px" />
      </div>
      <Skeleton width="100%" height="200px" className="skeleton-post-image" />
      <div className="skeleton-post-actions">
        <Skeleton width="60px" height="32px" borderRadius="16px" />
        <Skeleton width="60px" height="32px" borderRadius="16px" />
        <Skeleton width="60px" height="32px" borderRadius="16px" />
      </div>
    </div>
  )
}

// Story Skeleton
export function StorySkeleton() {
  return (
    <div className="skeleton-story">
      <Skeleton width="68px" height="68px" borderRadius="50%" />
      <Skeleton width="50px" height="10px" />
    </div>
  )
}

// Stories Row Skeleton
export function StoriesRowSkeleton({ count = 5 }) {
  return (
    <div className="skeleton-stories-row">
      {Array(count).fill(0).map((_, i) => (
        <StorySkeleton key={i} />
      ))}
    </div>
  )
}

// Conversation Skeleton
export function ConversationSkeleton() {
  return (
    <div className="skeleton-conversation">
      <Skeleton width="55px" height="55px" borderRadius="50%" />
      <div className="skeleton-conv-info">
        <Skeleton width="100px" height="14px" />
        <Skeleton width="150px" height="12px" />
      </div>
      <Skeleton width="40px" height="12px" />
    </div>
  )
}

// Friend Card Skeleton
export function FriendSkeleton() {
  return (
    <div className="skeleton-friend">
      <Skeleton width="60px" height="60px" borderRadius="50%" />
      <div className="skeleton-friend-info">
        <Skeleton width="100px" height="14px" />
        <Skeleton width="70px" height="12px" />
      </div>
      <Skeleton width="36px" height="36px" borderRadius="8px" />
    </div>
  )
}

// Notification Skeleton
export function NotificationSkeleton() {
  return (
    <div className="skeleton-notification">
      <Skeleton width="50px" height="50px" borderRadius="50%" />
      <div className="skeleton-notif-content">
        <Skeleton width="200px" height="14px" />
        <Skeleton width="80px" height="12px" />
      </div>
    </div>
  )
}

// Video Skeleton (TikTok style)
export function VideoSkeleton() {
  return (
    <div className="skeleton-video">
      <Skeleton width="100%" height="100%" borderRadius="0" />
      <div className="skeleton-video-overlay">
        <div className="skeleton-video-info">
          <Skeleton width="120px" height="16px" />
          <Skeleton width="200px" height="14px" />
        </div>
        <div className="skeleton-video-actions">
          <Skeleton width="48px" height="48px" borderRadius="50%" />
          <Skeleton width="48px" height="48px" borderRadius="50%" />
          <Skeleton width="48px" height="48px" borderRadius="50%" />
        </div>
      </div>
    </div>
  )
}

// Profile Header Skeleton
export function ProfileHeaderSkeleton() {
  return (
    <div className="skeleton-profile">
      <Skeleton width="100%" height="180px" borderRadius="0" className="skeleton-cover" />
      <div className="skeleton-profile-info">
        <Skeleton width="120px" height="120px" borderRadius="50%" className="skeleton-avatar" />
        <Skeleton width="150px" height="20px" />
        <Skeleton width="100px" height="14px" />
        <div className="skeleton-profile-stats">
          <Skeleton width="60px" height="40px" />
          <Skeleton width="60px" height="40px" />
          <Skeleton width="60px" height="40px" />
        </div>
      </div>
    </div>
  )
}

export default Skeleton
