const MAX_FILE_BYTES = 50 * 1024 * 1024
const IMAGE_TYPES = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])
const VIDEO_TYPES = new Set(['mp4', 'webm', 'mov'])

const integerSetting = (value, minimum, maximum) => {
  if (!/^\d+$/.test(String(value))) return null
  const number = Number(value)
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) return null
  return String(number)
}

const fileTypeSetting = (value, allowed) => {
  const values = [...new Set(String(value)
    .split(',')
    .map((item) => item.trim().toLowerCase().replace(/^\./, ''))
    .filter(Boolean))]
  if (!values.length || values.some((item) => !allowed.has(item))) return null
  return values.join(',')
}

const normalizeSystemSetting = (key, value) => {
  const raw = String(value)
  let normalized
  switch (key) {
    case 'app_name':
      normalized = raw.trim()
      if (!normalized || normalized.length > 100) return null
      return normalized
    case 'app_version':
      normalized = raw.trim()
      if (!normalized || normalized.length > 50 || !/^[0-9A-Za-z._+-]+$/.test(normalized)) {
        return null
      }
      return normalized
    case 'max_post_length':
      return integerSetting(raw, 1, 5000)
    case 'max_comment_length':
      return integerSetting(raw, 1, 2000)
    case 'max_file_size':
      return integerSetting(raw, 1024, MAX_FILE_BYTES)
    case 'story_duration_hours':
      return integerSetting(raw, 1, 168)
    case 'allowed_image_types':
      return fileTypeSetting(raw, IMAGE_TYPES)
    case 'allowed_video_types':
      return fileTypeSetting(raw, VIDEO_TYPES)
    case 'maintenance_mode':
      return ['0', '1'].includes(raw.trim()) ? raw.trim() : null
    default:
      return null
  }
}

module.exports = {
  MAX_FILE_BYTES,
  normalizeSystemSetting
}
