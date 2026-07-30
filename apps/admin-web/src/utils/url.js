// Admin frontend URL utilities. Private user media is always proxied through
// the authenticated admin API instead of relying on a user-session cookie.
const getAdminApiBaseUrl = () => {
  return (import.meta.env.VITE_ADMIN_API_BASE_URL || '/api').replace(/\/+$/, '');
};

export const joinUrl = (baseUrl, path) => {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedBase = (baseUrl || '').replace(/\/+$/, '');
  return `${normalizedBase}${path.startsWith('/') ? '' : '/'}${path}`;
};

const getAdminMediaUrl = (value) => {
  if (!value) return '';
  let mediaPath = String(value);
  if (/^https?:\/\//i.test(mediaPath)) {
    try {
      mediaPath = new URL(mediaPath).pathname;
    } catch {
      return value;
    }
  }
  if (!mediaPath.startsWith('/uploads/')) return value;
  return joinUrl(getAdminApiBaseUrl(), `/admin/media/${mediaPath.slice('/uploads/'.length)}`);
};

// Get avatar URL
export const getAvatarUrl = (avatar, seed) => {
  if (avatar && avatar !== 'default-avatar.png') {
    if (/^https?:\/\//i.test(avatar) && !avatar.includes('/uploads/')) return avatar;
    const path = avatar.startsWith('/uploads/') ? avatar : `/uploads/images/${avatar}`;
    return getAdminMediaUrl(path);
  }
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${seed || 'default'}`;
};

// Get upload URL for any file
export const getUploadUrl = (path) => {
  if (!path) return '';
  return getAdminMediaUrl(path);
};

// Get media URL (images, videos)
export const getMediaUrl = (mediaUrl) => {
  if (!mediaUrl) return '';
  return getAdminMediaUrl(mediaUrl);
};

export default getAdminApiBaseUrl;


// Database timestamps are formatted in the application timezone without manual offsets.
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

// Format date only (không có giờ)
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
