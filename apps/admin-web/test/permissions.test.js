import test from 'node:test'
import assert from 'node:assert/strict'

import {
  hasAnyPermission,
  hasPermission,
  isSuperAdmin
} from '../src/utils/permissions.js'

test('super admin luôn vượt qua kiểm tra quyền', () => {
  const admin = { role: 'super_admin', permissions: [] }
  assert.equal(isSuperAdmin(admin), true)
  assert.equal(hasPermission(admin, 'manage_users'), true)
  assert.equal(hasAnyPermission(admin, ['manage_settings']), true)
})

test('admin thường chỉ truy cập quyền được cấp', () => {
  const admin = { role: 'moderator', permissions: ['manage_reports'] }
  assert.equal(hasPermission(admin, 'manage_reports'), true)
  assert.equal(hasPermission(admin, 'manage_finance'), false)
  assert.equal(hasAnyPermission(admin, ['manage_users', 'manage_reports']), true)
})

test('quyền all và dữ liệu quyền lỗi được xử lý an toàn', () => {
  assert.equal(hasPermission({ role: 'admin', permissions: ['all'] }, 'manage_ads'), true)
  assert.equal(hasPermission({ role: 'admin', permissions: null }, 'manage_ads'), false)
  assert.equal(hasPermission(null, 'manage_ads'), false)
})
