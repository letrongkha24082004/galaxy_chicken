const normalizeBaseUrl = (value) => value.replace(/\/+$/, '')
const apiBaseUrl = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL || '/api')

export const API_CONFIG = Object.freeze({
  backend: Object.freeze({
    baseUrl: apiBaseUrl
  }),
  integrations: Object.freeze({
    capabilitiesUrl: `${apiBaseUrl}/integrations/capabilities`,
    weatherUrl: `${apiBaseUrl}/integrations/weather`,
    chatUrl: `${apiBaseUrl}/integrations/ai/chat`
  }),
  googleMaps: Object.freeze({
    apiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || ''
  })
})

export const getServerUrl = () => {
  if (/^https?:\/\//i.test(apiBaseUrl)) {
    return apiBaseUrl.replace(/\/api$/, '')
  }
  return window.location.origin
}

export const getUploadUrl = (path) => {
  if (!path) return ''
  if (/^https?:\/\//i.test(path)) return path
  return `${getServerUrl()}${path.startsWith('/') ? '' : '/'}${path}`
}

export const getAvatarUrl = (avatar, seed) => {
  if (avatar && avatar !== 'default-avatar.png') {
    const avatarPath = String(avatar)
    return getUploadUrl(
      avatarPath.startsWith('/') || /^https?:\/\//i.test(avatarPath)
        ? avatarPath
        : `/uploads/images/${avatarPath}`
    )
  }
  return `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(seed || 'default')}`
}
