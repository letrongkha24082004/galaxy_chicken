const test = require('node:test')
const assert = require('node:assert/strict')
const {
  HARD_MAX_UPLOAD_BYTES,
  containsBannedWord,
  normalizeSystemSettings
} = require('../src/services/systemSettings')

test('system settings are parsed and clamped to safe runtime limits', () => {
  const settings = normalizeSystemSettings([
    { SettingKey: 'max_post_length', SettingValue: '8000' },
    { SettingKey: 'max_comment_length', SettingValue: '100' },
    { SettingKey: 'max_file_size', SettingValue: '999999999' },
    { SettingKey: 'story_duration_hours', SettingValue: '48' },
    { SettingKey: 'maintenance_mode', SettingValue: '1' },
    { SettingKey: 'allowed_image_types', SettingValue: 'jpg,png,exe' },
    { SettingKey: 'banned_words', SettingValue: '[" Spam ","spam","lừa đảo"]' }
  ])

  assert.equal(settings.maxPostLength, 5000)
  assert.equal(settings.maxCommentLength, 100)
  assert.equal(settings.maxFileSize, HARD_MAX_UPLOAD_BYTES)
  assert.equal(settings.storyDurationHours, 48)
  assert.equal(settings.maintenanceMode, true)
  assert.deepEqual(settings.bannedWords, ['spam', 'lừa đảo'])
})

test('banned-word matching respects word boundaries and Unicode text', () => {
  assert.equal(containsBannedWord('Đây là một vụ LỪA ĐẢO!', ['lừa đảo']), true)
  assert.equal(containsBannedWord('classic', ['ass']), false)
})
