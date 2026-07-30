import { API_CONFIG } from '../config/api'
import { prepareMediaForUpload } from '../utils/mediaOptimization'
import {
  createFinancialOperationKey,
  runFinancialMutation
} from './financialOperation'

export { createFinancialOperationKey } from './financialOperation'

const nativeFetch = globalThis.fetch.bind(globalThis)
const inFlightGets = new Map()
const unresolvedFinancialOperations = new Map()
const FINANCIAL_OPERATION_TTL_MS = 6 * 24 * 60 * 60 * 1000
const FINANCIAL_STORAGE_PREFIX = 'gc:financial-operation:'

const performFetch = async (url, options = {}) => {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  const externalSignal = options.signal
  const abortFromCaller = () => controller.abort(externalSignal.reason)
  if (externalSignal?.aborted) abortFromCaller()
  else externalSignal?.addEventListener('abort', abortFromCaller, { once: true })

  try {
    const response = await nativeFetch(url, {
      ...options,
      credentials: 'include',
      signal: controller.signal,
      headers: options.headers
    })
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('gc:session-expired'))
    }
    if (!response.ok) {
      const payload = await response.clone().json().catch(() => ({}))
      const error = new Error(payload.message || `Yêu cầu thất bại (${response.status})`)
      error.status = response.status
      error.payload = payload
      throw error
    }
    return response
  } finally {
    window.clearTimeout(timeout)
    externalSignal?.removeEventListener('abort', abortFromCaller)
  }
}

/**
 * A financial operation gets exactly one key. Automatic retries reuse that key,
 * so a timeout after commit can only replay the committed result.
 *
 * Ambiguous operations are also retained in sessionStorage under a SHA-256
 * fingerprint. A manual retry or page reload therefore resolves the original
 * operation before a new identical intent can be started.
 */
const fingerprintFinancialOperation = async (url, options) => {
  const input = [
    String(options.method || 'POST').toUpperCase(),
    String(url),
    String(options.body || '')
  ].join('\n')

  if (globalThis.crypto?.subtle && globalThis.TextEncoder) {
    const digest = await globalThis.crypto.subtle.digest(
      'SHA-256',
      new globalThis.TextEncoder().encode(input)
    )
    return Array.from(new Uint8Array(digest), (value) => (
      value.toString(16).padStart(2, '0')
    )).join('')
  }
  return input
}

const readFinancialOperationKey = (fingerprint) => {
  const memoryEntry = unresolvedFinancialOperations.get(fingerprint)
  if (memoryEntry?.expiresAt > Date.now()) return memoryEntry.key
  unresolvedFinancialOperations.delete(fingerprint)

  try {
    const rawEntry = globalThis.sessionStorage?.getItem(
      `${FINANCIAL_STORAGE_PREFIX}${fingerprint}`
    )
    if (!rawEntry) return null
    const entry = JSON.parse(rawEntry)
    if (entry?.expiresAt > Date.now() && typeof entry.key === 'string') {
      unresolvedFinancialOperations.set(fingerprint, entry)
      return entry.key
    }
    globalThis.sessionStorage.removeItem(`${FINANCIAL_STORAGE_PREFIX}${fingerprint}`)
  } catch {
    // Private browsing/storage policy can disable sessionStorage.
  }
  return null
}

const writeFinancialOperationKey = (fingerprint, key) => {
  const entry = {
    key,
    expiresAt: Date.now() + FINANCIAL_OPERATION_TTL_MS
  }
  unresolvedFinancialOperations.set(fingerprint, entry)
  try {
    globalThis.sessionStorage?.setItem(
      `${FINANCIAL_STORAGE_PREFIX}${fingerprint}`,
      JSON.stringify(entry)
    )
  } catch {
    // In-memory retention still protects retries in the current page.
  }
}

const clearFinancialOperationKey = (fingerprint) => {
  unresolvedFinancialOperations.delete(fingerprint)
  try {
    globalThis.sessionStorage?.removeItem(
      `${FINANCIAL_STORAGE_PREFIX}${fingerprint}`
    )
  } catch {
    // Nothing else to clean up when storage is unavailable.
  }
}

const financialMutation = async (url, options, operationKey) => {
  const fingerprint = await fingerprintFinancialOperation(url, options)
  const stableKey = operationKey ||
    readFinancialOperationKey(fingerprint) ||
    createFinancialOperationKey()

  // Persist before sending: navigation can abort the response after the server
  // has already committed the operation.
  writeFinancialOperationKey(fingerprint, stableKey)
  try {
    const response = await runFinancialMutation({
      request: performFetch,
      url,
      options,
      operationKey: stableKey
    })
    clearFinancialOperationKey(fingerprint)
    return response
  } catch (error) {
    if (!error?.operationKey) clearFinancialOperationKey(fingerprint)
    throw error
  }
}

// Nhiều widget có thể yêu cầu cùng một tài nguyên trong cùng một nhịp render.
// Chỉ gộp request GET đang chạy; không cache dữ liệu sau khi request hoàn tất.
const fetch = async (url, options = {}) => {
  const method = String(options.method || 'GET').toUpperCase()
  if (method !== 'GET' || options.signal) {
    return performFetch(url, options)
  }

  const key = String(url)
  let pending = inFlightGets.get(key)
  if (!pending) {
    pending = performFetch(url, options)
    inFlightGets.set(key, pending)
    void pending.then(
      () => {
        if (inFlightGets.get(key) === pending) inFlightGets.delete(key)
      },
      () => {
        if (inFlightGets.get(key) === pending) inFlightGets.delete(key)
      }
    )
  }
  const response = await pending
  return response.clone()
}

const getHeaders = () => {
  return {
    'Content-Type': 'application/json'
  }
}

// Posts API
export const postsAPI = {
  getAll: async (page = 1, limit = 10) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts?page=${page}&limit=${limit}`, {
      headers: getHeaders()
    })
    const data = await res.json()
    // Handle both old format (array) and new format (object with posts)
    if (Array.isArray(data)) {
      return data
    }
    return data.posts || []
  },

  getUserPosts: async (userId, page = 1, limit = 10) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/user/${userId}?page=${page}&limit=${limit}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getById: async (postId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  create: async (content, media = [], privacy = 'public') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content, media, privacy })
    })
    return res.json()
  },

  like: async (postId, reactionType = 'like') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}/like`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ reactionType })
    })
    return res.json()
  },

  toggleLike: async (postId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}/like`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ reactionType: 'like' })
    })
    return res.json()
  },

  getComments: async (postId) => {
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}/comments`, {
        headers: getHeaders()
      })
      if (!res.ok) {
        console.error('Lỗi lấy comments:', res.status)
        return []
      }
      const data = await res.json()
      return Array.isArray(data) ? data : []
    } catch (error) {
      console.error('Lỗi lấy comments:', error)
      return []
    }
  },

  addComment: async (postId, content, parentCommentId = null) => {
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}/comments`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ content, parentCommentId })
      })
      console.log('addComment response status:', res.status, 'ok:', res.ok)
      const data = await res.json()
      console.log('addComment response data:', data)
      if (!res.ok) {
        return { success: false, message: data.message || 'Lỗi thêm comment' }
      }
      return { success: true, comment: data }
    } catch (error) {
      console.error('Lỗi thêm comment:', error)
      return { success: false, message: error.message }
    }
  },

  delete: async (postId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  update: async (postId, content, privacy) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ content, privacy })
    })
    return res.json()
  },

  share: async (postId, caption = '', privacy = 'public') => {
    try {
      const res = await fetch(`${API_CONFIG.backend.baseUrl}/posts/${postId}/share`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ caption, privacy })
      })
      const data = await res.json()
      if (!res.ok) {
        return { success: false, message: data.message || 'Lỗi chia sẻ bài viết' }
      }
      return data
    } catch (error) {
      console.error('Lỗi share:', error)
      return { success: false, message: error.message }
    }
  }
}

// Friends API
export const friendsAPI = {
  getAll: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getSuggestions: async (limit = 10) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/suggestions?limit=${limit}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getRequests: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/requests`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getSentRequests: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/requests/sent`, {
      headers: getHeaders()
    })
    return res.json()
  },

  sendRequest: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/request/${userId}`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  cancelRequest: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/request/${userId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  accept: async (friendshipId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/accept/${friendshipId}`, {
      method: 'PUT',
      headers: getHeaders()
    })
    return res.json()
  },

  reject: async (friendshipId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/reject/${friendshipId}`, {
      method: 'PUT',
      headers: getHeaders()
    })
    return res.json()
  },

  unfriend: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/friends/${userId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  }
}

// Messages API
export const messagesAPI = {
  getConversations: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getMessages: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  createConversation: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/user/${userId}`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  sendMessage: async (conversationId, content, messageType = 'text') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content, messageType })
    })
    return res.json()
  },

  deleteConversation: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  setNickname: async (conversationId, targetUserId, nickname) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/nickname`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ targetUserId, nickname })
    })
    return res.json()
  },

  blockUser: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/block`, {
      method: 'PUT',
      headers: getHeaders()
    })
    return res.json()
  },

  getSharedMedia: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/media`, {
      headers: getHeaders()
    })
    return res.json()
  },

  createGroup: async (groupName, memberIds) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/group`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ groupName, memberIds })
    })
    return res.json()
  },

  getGroupMembers: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/members`, {
      headers: getHeaders()
    })
    return res.json()
  },

  addGroupMembers: async (conversationId, userIds) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/members`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ userIds })
    })
    return res.json()
  },

  leaveGroup: async (conversationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/leave`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  // Tắt/bật thông báo
  muteConversation: async (conversationId, muted) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/conversations/${conversationId}/mute`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ muted })
    })
    return res.json()
  },

  // Reply tin nhắn
  replyMessage: async (messageId, content, messageType = 'text') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}/reply`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content, messageType })
    })
    return res.json()
  },

  // React tin nhắn
  reactMessage: async (messageId, reactionType) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}/react`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ reactionType })
    })
    return res.json()
  },

  // Lấy reactions của tin nhắn
  getReactions: async (messageId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}/reactions`, {
      headers: getHeaders()
    })
    return res.json()
  },

  // Xóa tin nhắn
  deleteMessage: async (messageId, deleteForEveryone = false) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}?deleteForEveryone=${deleteForEveryone}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  // Sửa tin nhắn
  editMessage: async (messageId, content) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ content })
    })
    return res.json()
  },

  // Forward tin nhắn
  forwardMessage: async (messageId, conversationIds) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/messages/messages/${messageId}/forward`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ conversationIds })
    })
    return res.json()
  }
}

// Users API
export const usersAPI = {
  getProfile: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/${userId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  updateProfile: async (data) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/me`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(data)
    })
    return res.json()
  },

  updateAvatar: async (fileName) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/avatar`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ avatar: fileName })
    })
    return res.json()
  },

  updateCover: async (fileName) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/cover`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify({ coverImage: fileName })
    })
    return res.json()
  },

  // Đổi mật khẩu
  changePassword: async (currentPassword, newPassword) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ currentPassword, newPassword })
    })
    return res.json()
  },

  // Đổi email với OTP (3 bước)
  // Bước 1: Xác minh mật khẩu, gửi OTP đến email cũ
  verifyPasswordForEmail: async (password) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/change-email/verify-password`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ password })
    })
    return res.json()
  },

  // Bước 2: Xác minh OTP email cũ
  verifyOldEmailOTP: async (otp) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/change-email/verify-old-otp`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ otp })
    })
    return res.json()
  },

  // Bước 3: Gửi OTP đến email mới
  sendNewEmailOTP: async (newEmail) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/change-email/send-new-otp`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ newEmail })
    })
    return res.json()
  },

  // Bước 4: Xác minh OTP email mới
  verifyNewEmailOTP: async (otp) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/auth/change-email/verify-new-otp`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ otp })
    })
    return res.json()
  },

  updateContact: async (data) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/contact`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(data)
    })
    return res.json()
  },

  search: async (query) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/users/search/${query}`, {
      headers: getHeaders()
    })
    return res.json()
  }
}

// Notifications API
export const notificationsAPI = {
  getAll: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/notifications`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getUnreadCount: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/notifications/unread-count`, {
      headers: getHeaders()
    })
    return res.json()
  },

  markAsRead: async (notificationId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/notifications/${notificationId}/read`, {
      method: 'PUT',
      headers: getHeaders()
    })
    return res.json()
  },

  markAllAsRead: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/notifications/read-all`, {
      method: 'PUT',
      headers: getHeaders()
    })
    return res.json()
  }
}

// Upload API
export const uploadAPI = {
  uploadFile: async (file) => {
    const optimizedFile = await prepareMediaForUpload(file)
    const formData = new FormData()
    formData.append('file', optimizedFile)
    
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/upload`, {
      method: 'POST',
      body: formData
    })
    return res.json()
  }
}

// Stories API
export const storiesAPI = {
  getAll: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getUserStories: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/user/${userId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  create: async (file, caption = '', privacy = 'friends', captionPosition = null, captionRotation = 0) => {
    const optimizedFile = await prepareMediaForUpload(file)
    const formData = new FormData()
    formData.append('media', optimizedFile)
    formData.append('caption', caption)
    formData.append('privacy', privacy)
    if (captionPosition) {
      formData.append('captionX', captionPosition.x)
      formData.append('captionY', captionPosition.y)
      formData.append('captionRotation', captionRotation)
    }
    
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories`, {
      method: 'POST',
      body: formData
    })
    return res.json()
  },

  view: async (storyId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}/view`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  getViewers: async (storyId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}/viewers`, {
      headers: getHeaders()
    })
    return res.json()
  },

  react: async (storyId, reactionType) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}/react`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ reactionType })
    })
    return res.json()
  },

  checkLiked: async (storyId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}/liked`, {
      headers: getHeaders()
    })
    return res.json()
  },

  reply: async (storyId, message) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}/reply`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ message })
    })
    return res.json()
  },

  delete: async (storyId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/stories/${storyId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  }
}

// Search API
export const searchAPI = {
  search: async (query, type = 'all') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search?q=${encodeURIComponent(query)}&type=${type}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  searchHashtags: async (query) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search/hashtags?q=${encodeURIComponent(query)}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getHashtagPosts: async (hashtag, page = 1) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search/hashtags/${encodeURIComponent(hashtag)}/posts?page=${page}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getTrending: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search/trending`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getHistory: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search/history`, {
      headers: getHeaders()
    })
    return res.json()
  },

  clearHistory: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/search/history`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  }
}

// Reports API
export const reportsAPI = {
  create: async (data) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/reports`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    })
    return res.json()
  },

  getMyReports: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/reports/my-reports`, {
      headers: getHeaders()
    })
    return res.json()
  },

  blockUser: async (userId, reason = '') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/reports/block/${userId}`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ reason })
    })
    return res.json()
  },

  unblockUser: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/reports/block/${userId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  getBlockedUsers: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/reports/blocked`, {
      headers: getHeaders()
    })
    return res.json()
  }
}

// Wallet API
export const walletAPI = {
  get: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/wallet`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getTransactions: async (page = 1, type = '') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/wallet/transactions?page=${page}&type=${type}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  deposit: async (amount, paymentMethod, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/wallet/deposit`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ amount, paymentMethod })
    }, operationKey)
    return res.json()
  },

  getGifts: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/wallet/gifts`, {
      headers: getHeaders()
    })
    return res.json()
  },

  sendGift: async (
    receiverId,
    giftId,
    quantity = 1,
    postId = null,
    message = '',
    operationKey
  ) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/wallet/gift`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ receiverId, giftId, quantity, postId, message })
    }, operationKey)
    return res.json()
  },

  requestPayout: async (
    amount,
    bankName,
    bankAccount,
    accountHolder,
    operationKey
  ) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/wallet/payout`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ amount, bankName, bankAccount, accountHolder })
    }, operationKey)
    return res.json()
  },

  getPayouts: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/wallet/payouts`, {
      headers: getHeaders()
    })
    return res.json()
  }
}

// Premium API
export const premiumAPI = {
  getPlans: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/premium/plans`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getStatus: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/premium/status`, {
      headers: getHeaders()
    })
    return res.json()
  },

  subscribe: async (planId, autoRenew = false, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/premium/subscribe`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ planId, autoRenew })
    }, operationKey)
    return res.json()
  },

  cancelAutoRenew: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/premium/cancel-auto-renew`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  }
}

// Boost API
export const boostAPI = {
  boostPost: async (postId, budget, duration, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/boost/${postId}`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ budget, duration })
    }, operationKey)
    return res.json()
  },

  getStatus: async (postId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/boost/${postId}/status`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getHistory: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/boost/history`, {
      headers: getHeaders()
    })
    return res.json()
  },

  cancel: async (boostId, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/boost/${boostId}`, {
      method: 'DELETE',
      headers: getHeaders()
    }, operationKey)
    return res.json()
  }
}


// Ads API
export const adsAPI = {
  // System Ads (từ Admin)
  getSystemAds: async (position = '') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/system${position ? `?position=${position}` : ''}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  recordView: async (adId) => {
    try {
      await fetch(`${API_CONFIG.backend.baseUrl}/ads/system/${adId}/view`, { 
        method: 'POST',
        headers: getHeaders()
      })
    } catch (error) {
      console.error('Error recording ad view:', error)
    }
  },

  recordClick: async (adId) => {
    try {
      await fetch(`${API_CONFIG.backend.baseUrl}/ads/system/${adId}/click`, { 
        method: 'POST',
        headers: getHeaders()
      })
    } catch (error) {
      console.error('Error recording ad click:', error)
    }
  },

  // User Campaigns
  getCampaigns: async (status = '') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/campaigns?status=${status}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getCampaign: async (campaignId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/campaigns/${campaignId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  createCampaign: async (data, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/ads/campaigns`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    }, operationKey)
    return res.json()
  },

  updateCampaign: async (campaignId, data, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/ads/campaigns/${campaignId}`, {
      method: 'PUT',
      headers: getHeaders(),
      body: JSON.stringify(data)
    }, operationKey)
    return res.json()
  },

  deleteCampaign: async (campaignId, operationKey) => {
    const res = await financialMutation(`${API_CONFIG.backend.baseUrl}/ads/campaigns/${campaignId}`, {
      method: 'DELETE',
      headers: getHeaders()
    }, operationKey)
    return res.json()
  },

  toggleCampaign: async (campaignId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/campaigns/${campaignId}/toggle`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  addCreative: async (campaignId, data) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/campaigns/${campaignId}/creatives`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify(data)
    })
    return res.json()
  },

  deleteCreative: async (creativeId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/creatives/${creativeId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  getStats: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/ads/stats`, {
      headers: getHeaders()
    })
    return res.json()
  }
}

// Videos API (GalaxyVideo)
export const videosAPI = {
  getAll: async (type = 'foryou', page = 1, limit = 10) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos?type=${type}&page=${page}&limit=${limit}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getUserVideos: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/user/${userId}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getSaved: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/saved`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getLiked: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/liked`, {
      headers: getHeaders()
    })
    return res.json()
  },

  search: async (query) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/search?q=${encodeURIComponent(query)}`, {
      headers: getHeaders()
    })
    return res.json()
  },

  create: async (videoUrl, caption, hashtags) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ videoUrl, caption, hashtags })
    })
    return res.json()
  },

  delete: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  like: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/like`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  save: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/save`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  view: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/view`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  share: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/share`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  getComments: async (videoId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/comments`, {
      headers: getHeaders()
    })
    return res.json()
  },

  addComment: async (videoId, content) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/${videoId}/comments`, {
      method: 'POST',
      headers: getHeaders(),
      body: JSON.stringify({ content })
    })
    return res.json()
  },

  deleteComment: async (commentId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/comments/${commentId}`, {
      method: 'DELETE',
      headers: getHeaders()
    })
    return res.json()
  },

  follow: async (userId) => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/follow/${userId}`, {
      method: 'POST',
      headers: getHeaders()
    })
    return res.json()
  },

  getFollowing: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/following`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getFollowers: async () => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/followers`, {
      headers: getHeaders()
    })
    return res.json()
  },

  getStats: async (userId = 'me') => {
    const res = await fetch(`${API_CONFIG.backend.baseUrl}/videos/stats/${userId}`, {
      headers: getHeaders()
    })
    return res.json()
  }
}
