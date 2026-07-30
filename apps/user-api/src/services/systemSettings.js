const { getConnection } = require('../config/database')

const CACHE_TTL_MS = 30_000
const HARD_MAX_UPLOAD_BYTES = 50 * 1024 * 1024

const DEFAULT_SETTINGS = Object.freeze({
  appName: 'Galaxy Chicken',
  appVersion: '3.0.0',
  maxPostLength: 5000,
  maxCommentLength: 2000,
  maxFileSize: HARD_MAX_UPLOAD_BYTES,
  storyDurationHours: 24,
  allowedImageTypes: ['jpg', 'jpeg', 'png', 'gif', 'webp'],
  allowedVideoTypes: ['mp4', 'webm', 'mov'],
  maintenanceMode: false,
  bannedWords: []
})

let cachedSettings
let cacheExpiresAt = 0
let loadingPromise

const boundedInteger = (value, fallback, minimum, maximum) => {
  const number = Number.parseInt(value, 10)
  if (!Number.isInteger(number)) return fallback
  return Math.min(Math.max(number, minimum), maximum)
}

const extensionList = (value, fallback) => {
  if (!value) return [...fallback]
  const extensions = [...new Set(String(value)
    .split(',')
    .map((extension) => extension.trim().toLowerCase().replace(/^\./, ''))
    .filter((extension) => /^[a-z0-9]{2,10}$/.test(extension)))]
  return extensions.length ? extensions : [...fallback]
}

const parseBannedWords = (value) => {
  if (!value) return []
  try {
    const parsed = JSON.parse(value)
    if (!Array.isArray(parsed)) return []
    return [...new Set(parsed
      .map((word) => String(word).normalize('NFKC').trim().toLowerCase())
      .filter(Boolean))]
      .slice(0, 500)
  } catch {
    return []
  }
}

const normalizeSystemSettings = (rows = []) => {
  const values = Object.fromEntries(rows.map((row) => [row.SettingKey, row.SettingValue]))
  return Object.freeze({
    appName: String(values.app_name || DEFAULT_SETTINGS.appName).slice(0, 100),
    appVersion: String(values.app_version || DEFAULT_SETTINGS.appVersion).slice(0, 50),
    maxPostLength: boundedInteger(
      values.max_post_length,
      DEFAULT_SETTINGS.maxPostLength,
      1,
      5000
    ),
    maxCommentLength: boundedInteger(
      values.max_comment_length,
      DEFAULT_SETTINGS.maxCommentLength,
      1,
      2000
    ),
    maxFileSize: boundedInteger(
      values.max_file_size,
      DEFAULT_SETTINGS.maxFileSize,
      1024,
      HARD_MAX_UPLOAD_BYTES
    ),
    storyDurationHours: boundedInteger(
      values.story_duration_hours,
      DEFAULT_SETTINGS.storyDurationHours,
      1,
      168
    ),
    allowedImageTypes: extensionList(
      values.allowed_image_types,
      DEFAULT_SETTINGS.allowedImageTypes
    ),
    allowedVideoTypes: extensionList(
      values.allowed_video_types,
      DEFAULT_SETTINGS.allowedVideoTypes
    ),
    maintenanceMode: ['1', 'true', 'yes', 'on'].includes(
      String(values.maintenance_mode || '').trim().toLowerCase()
    ),
    bannedWords: parseBannedWords(values.banned_words)
  })
}

const loadSystemSettings = async () => {
  const pool = await getConnection()
  const result = await pool.request().query(`
    SELECT SettingKey, SettingValue
    FROM SystemSettings
    WHERE SettingKey IN (
      'app_name',
      'app_version',
      'max_post_length',
      'max_comment_length',
      'max_file_size',
      'story_duration_hours',
      'allowed_image_types',
      'allowed_video_types',
      'maintenance_mode',
      'banned_words'
    )
  `)
  cachedSettings = normalizeSystemSettings(result.recordset)
  cacheExpiresAt = Date.now() + CACHE_TTL_MS
  return cachedSettings
}

const getSystemSettings = async () => {
  if (cachedSettings && cacheExpiresAt > Date.now()) return cachedSettings
  if (!loadingPromise) {
    loadingPromise = loadSystemSettings().finally(() => {
      loadingPromise = undefined
    })
  }
  return loadingPromise
}

const clearSystemSettingsCache = () => {
  cacheExpiresAt = 0
}

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const containsBannedWord = (value, bannedWords) => {
  const content = String(value || '').normalize('NFKC').toLowerCase()
  return bannedWords.some((word) => {
    const escaped = escapeRegex(word)
    return new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped}($|[^\\p{L}\\p{N}_])`, 'iu')
      .test(content)
  })
}

module.exports = {
  DEFAULT_SETTINGS,
  HARD_MAX_UPLOAD_BYTES,
  clearSystemSettingsCache,
  containsBannedWord,
  getSystemSettings,
  normalizeSystemSettings
}
