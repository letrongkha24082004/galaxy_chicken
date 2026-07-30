const test = require('node:test')
const assert = require('node:assert/strict')
const { parsePermissions, requirePermission } = require('../src/middleware/adminAuth')
const { validateSystemNotification } = require('../src/services/notificationValidation')

test('parsePermissions handles valid and malformed JSON safely', () => {
  assert.deepEqual(parsePermissions('["manage_users"]'), ['manage_users'])
  assert.deepEqual(parsePermissions('{"manage_users":true}'), [])
  assert.deepEqual(parsePermissions('not-json'), [])
})

test('super admin bypasses granular permissions', () => {
  let called = false
  requirePermission('manage_finance')(
    { admin: { Role: 'super_admin', Permissions: '[]' } },
    {},
    () => { called = true }
  )
  assert.equal(called, true)
})

test('regular admin is denied without permission', () => {
  let statusCode
  const response = {
    status(code) {
      statusCode = code
      return this
    },
    json() {}
  }
  requirePermission('manage_finance')(
    { admin: { Role: 'moderator', Permissions: '["manage_users"]' } },
    response,
    () => assert.fail('next không được gọi')
  )
  assert.equal(statusCode, 403)
})

test('system notification rejects invalid target and database overflow', () => {
  assert.match(
    validateSystemNotification({
      title: 'Thông báo',
      content: 'Nội dung',
      targetType: 'typo'
    }).error,
    /targetType/
  )

  assert.match(
    validateSystemNotification({
      title: 'T'.repeat(100),
      content: 'C'.repeat(399),
      targetType: 'all'
    }).error,
    /500/
  )
})

test('system notification returns the exact persisted content', () => {
  assert.deepEqual(
    validateSystemNotification({
      title: ' Tiêu đề ',
      content: ' Nội dung ',
      targetType: 'active'
    }),
    {
      title: 'Tiêu đề',
      content: 'Nội dung',
      targetType: 'active',
      notificationContent: 'Tiêu đề: Nội dung'
    }
  )
})
