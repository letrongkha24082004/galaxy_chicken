const assert = require('node:assert/strict')
const test = require('node:test')

const {
  blockPredicate,
  postAccessPredicate,
  storyAccessPredicate
} = require('../src/services/contentAccess')
const {
  parseCookies,
  readSessionToken
} = require('../src/security/sessionCookie')
const { hasValidSignature } = require('../src/services/uploadSecurity')
const { isAllowedOrigin } = require('../src/middleware/security')
const { normalizeProfilePatch } = require('../src/services/profileUpdate')
const { safeRun } = require('../src/jobs/maintenance')

test('quyền nội dung kiểm tra block theo cả hai chiều', () => {
  const predicate = blockPredicate('p.UserId', 'viewerId')
  assert.match(predicate, /blocked\.UserId = @viewerId/)
  assert.match(predicate, /blocked\.BlockedUserId = p\.UserId/)
  assert.match(predicate, /blocked\.UserId = p\.UserId/)
  assert.match(predicate, /blocked\.BlockedUserId = @viewerId/)
})

test('bài viết riêng tư chỉ đi qua nhánh chủ sở hữu', () => {
  const predicate = postAccessPredicate('post', 'viewerId')
  assert.match(predicate, /post\.UserId = @viewerId/)
  assert.match(predicate, /post\.Privacy = 'public'/)
  assert.match(predicate, /post\.Privacy = 'friends'/)
  assert.doesNotMatch(predicate, /post\.Privacy = 'private'/)
})

test('story luôn kiểm tra hết hạn và danh sách bạn thân', () => {
  const predicate = storyAccessPredicate('story', 'viewerId')
  assert.match(predicate, /story\.ExpiresAt > GETDATE\(\)/)
  assert.match(predicate, /story\.Privacy = 'close_friends'/)
  assert.match(predicate, /closeFriend\.FriendId = @viewerId/)
})

test('cookie parser giải mã giá trị và bearer hợp lệ có ưu tiên', () => {
  assert.deepEqual(parseCookies('a=1; gc_user_session=hello%20world'), {
    a: '1',
    gc_user_session: 'hello world'
  })
  assert.equal(parseCookies('gc_user_session=%E0%A4%A').gc_user_session, '%E0%A4%A')
  const bearerRequest = {
    get: () => 'Bearer api-token',
    headers: { cookie: 'gc_user_session=cookie-token' }
  }
  assert.equal(readSessionToken(bearerRequest), 'api-token')

  const nullBearerRequest = {
    get: () => 'Bearer null',
    headers: { cookie: 'gc_user_session=cookie-token' }
  }
  assert.equal(readSessionToken(nullBearerRequest), 'cookie-token')
})

test('chữ ký file phải khớp MIME khai báo', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const fakePng = Buffer.from('not a png')
  const mp4 = Buffer.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70])

  assert.equal(hasValidSignature('image/png', png), true)
  assert.equal(hasValidSignature('image/png', fakePng), false)
  assert.equal(hasValidSignature('video/mp4', mp4), true)
  assert.equal(hasValidSignature('application/octet-stream', png), false)
})

test('development cho phép frontend trên mạng LAN nhưng vẫn chặn origin lạ', () => {
  assert.equal(isAllowedOrigin('http://192.168.1.95:3000'), true)
  assert.equal(isAllowedOrigin('http://10.0.0.25:3000'), true)
  assert.equal(isAllowedOrigin('https://evil.example:3000'), false)
  assert.equal(isAllowedOrigin('http://192.168.1.95:4000'), false)
})

test('profile patch chỉ chứa trường client gửi và hỗ trợ website, phone', () => {
  assert.deepEqual(
    normalizeProfilePatch({ website: 'https://example.test', phone: '0123456789' }),
    [
      { field: 'website', column: 'Website', value: 'https://example.test' },
      { field: 'phone', column: 'Phone', value: '0123456789' }
    ]
  )
  assert.deepEqual(
    normalizeProfilePatch({ bio: '', location: null }),
    [
      { field: 'bio', column: 'Bio', value: null },
      { field: 'location', column: 'Location', value: null }
    ]
  )
})

test('maintenance không chạy chồng cùng một job', async () => {
  let release
  let calls = 0
  const gate = new Promise(resolve => { release = resolve })
  const runner = safeRun('non-overlap-test', async () => {
    calls += 1
    await gate
  })

  const firstRun = runner()
  await Promise.resolve()
  await runner()
  assert.equal(calls, 1)

  release()
  await firstRun
})
