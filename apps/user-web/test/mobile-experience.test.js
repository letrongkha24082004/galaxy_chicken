import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calculateUnreadMessages,
  getOptimizedDimensions,
  getViewportMetrics,
  shouldLoadAdjacentMedia
} from '../src/utils/mobileExperience.js'

test('nhận biết bàn phím ảo từ VisualViewport', () => {
  assert.deepEqual(getViewportMetrics(800, 500, 0), {
    visibleHeight: 500,
    keyboardInset: 300,
    keyboardOpen: true
  })
  assert.equal(getViewportMetrics(800, 760, 0).keyboardOpen, false)
})

test('không tạo keyboard inset âm khi thanh trình duyệt thay đổi', () => {
  assert.equal(getViewportMetrics(700, 720, 0).keyboardInset, 0)
})

test('thu nhỏ ảnh lớn và giữ nguyên tỉ lệ', () => {
  assert.deepEqual(getOptimizedDimensions(4096, 2048), { width: 2048, height: 1024 })
  assert.deepEqual(getOptimizedDimensions(800, 600), { width: 800, height: 600 })
})

test('tổng tin nhắn chưa đọc luôn là số không âm', () => {
  assert.equal(calculateUnreadMessages([{ UnreadCount: 2 }, { UnreadCount: '3' }, { UnreadCount: -4 }]), 5)
  assert.equal(calculateUnreadMessages(null), 0)
})

test('chỉ tải video đang xem và video liền kề', () => {
  assert.equal(shouldLoadAdjacentMedia(4, 5), true)
  assert.equal(shouldLoadAdjacentMedia(6, 5), true)
  assert.equal(shouldLoadAdjacentMedia(7, 5), false)
})
