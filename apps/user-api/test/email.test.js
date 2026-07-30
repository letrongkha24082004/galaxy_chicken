const test = require('node:test')
const assert = require('node:assert/strict')
const {
  EMAIL_PATTERN,
  createEmailTemplate,
  escapeHtml,
  generateOTP
} = require('../src/config/email')
const { hashOtp } = require('../src/services/otpChallengeStore')

test('generateOTP luôn tạo mã gồm đúng 6 chữ số', () => {
  for (let index = 0; index < 100; index += 1) {
    assert.match(generateOTP(), /^\d{6}$/)
  }
})

test('mẫu email không cho phép chèn HTML từ dữ liệu người dùng', () => {
  const maliciousName = '<img src=x onerror=alert(1)>'
  const html = createEmailTemplate(maliciousName, 'Nội dung <script>x</script>', '123456')

  assert.doesNotMatch(html, /<img src=x/)
  assert.doesNotMatch(html, /<script>x<\/script>/)
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.equal(escapeHtml(`A&B"'`), 'A&amp;B&quot;&#039;')
})

test('chỉ chấp nhận địa chỉ email có cấu trúc hợp lệ', () => {
  assert.equal(EMAIL_PATTERN.test('user@example.com'), true)
  assert.equal(EMAIL_PATTERN.test('invalid-address'), false)
  assert.equal(EMAIL_PATTERN.test('user @example.com'), false)
})

test('OTP được băm theo từng phiên và không lưu dưới dạng rõ', () => {
  const otp = '123456'
  const firstHash = hashOtp('register:user@example.com', otp)
  const repeatedHash = hashOtp('register:user@example.com', otp)
  const otherChallengeHash = hashOtp('reset:user@example.com', otp)

  assert.match(firstHash, /^[a-f0-9]{64}$/)
  assert.equal(firstHash, repeatedHash)
  assert.notEqual(firstHash, otp)
  assert.notEqual(firstHash, otherChallengeHash)
})
