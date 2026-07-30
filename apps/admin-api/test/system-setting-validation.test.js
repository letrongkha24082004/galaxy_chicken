const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MAX_FILE_BYTES,
  normalizeSystemSetting
} = require('../src/services/systemSettingValidation')

test('numeric system settings are bounded by runtime capabilities', () => {
  assert.equal(normalizeSystemSetting('max_post_length', '2500'), '2500')
  assert.equal(normalizeSystemSetting('max_post_length', '5001'), null)
  assert.equal(normalizeSystemSetting('max_file_size', String(MAX_FILE_BYTES)), String(MAX_FILE_BYTES))
  assert.equal(normalizeSystemSetting('max_file_size', String(MAX_FILE_BYTES + 1)), null)
  assert.equal(normalizeSystemSetting('maintenance_mode', 'true'), null)
})

test('upload extension settings only accept supported formats', () => {
  assert.equal(normalizeSystemSetting('allowed_image_types', 'PNG, jpg,png'), 'png,jpg')
  assert.equal(normalizeSystemSetting('allowed_image_types', 'png,exe'), null)
  assert.equal(normalizeSystemSetting('allowed_video_types', 'mp4,webm'), 'mp4,webm')
})
