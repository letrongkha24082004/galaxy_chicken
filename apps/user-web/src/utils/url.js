import { getServerUrl as getConfiguredServerUrl } from '../config/api'

// Get server base URL (without the API suffix).
export const getServerUrl = () => {
  return getConfiguredServerUrl()
}

// Get full URL for uploads
export const getUploadUrl = (path) => {
  if (!path) return ''
  if (path.startsWith('http')) return path
  const serverUrl = getServerUrl()
  return `${serverUrl}${path.startsWith('/') ? '' : '/'}${path}`
}

// Get avatar URL
export const getAvatarUrl = (avatar, seed) => {
  if (avatar && avatar !== 'default-avatar.png') {
    const avatarPath = String(avatar)
    return getUploadUrl(
      avatarPath.startsWith('/') || /^https?:\/\//i.test(avatarPath)
        ? avatarPath
        : `/uploads/images/${avatarPath}`
    )
  }
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed || 'default'}`
}

// Get cover image URL
export const getCoverUrl = (cover) => {
  if (cover && cover !== 'default-cover.png') {
    const coverPath = String(cover)
    return getUploadUrl(
      coverPath.startsWith('/') || /^https?:\/\//i.test(coverPath)
        ? coverPath
        : `/uploads/images/${coverPath}`
    )
  }
  return 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=1200&h=400&fit=crop'
}

// Get media URL (images, videos)
export const getMediaUrl = (mediaUrl) => {
  if (!mediaUrl) return ''
  if (mediaUrl.startsWith('http')) return mediaUrl
  return `${getServerUrl()}${mediaUrl.startsWith('/') ? '' : '/'}${mediaUrl}`
}

// Format timestamps in the product timezone without mutating the source time.
export const formatTime = (dateString) => {
  if (!dateString) return ''
  const date = new Date(dateString)
  return date.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit', 
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
}

// Format relative time (vừa xong, 5 phút trước, etc.)
export const formatRelativeTime = (dateString) => {
  if (!dateString) return ''
  const date = new Date(dateString)
  
  const now = new Date()
  const diff = now - date
  const seconds = Math.floor(diff / 1000)
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  if (seconds < 60) return 'Vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  if (hours < 24) return `${hours} giờ trước`
  if (days < 7) return `${days} ngày trước`
  
  return date.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
}

// Format date only.
export const formatDate = (dateString) => {
  if (!dateString) return ''
  const date = new Date(dateString)
  return date.toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  })
}
