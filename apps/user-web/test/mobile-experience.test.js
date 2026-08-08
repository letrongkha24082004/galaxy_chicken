import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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

test('logo mobile dùng chung hiệu ứng rage và không gọi alert hệ thống', async () => {
  const headerSource = await readFile(
    new URL('../src/components/Header/Header.jsx', import.meta.url),
    'utf8'
  )
  const sidebarSource = await readFile(
    new URL('../src/components/Sidebar/Sidebar.jsx', import.meta.url),
    'utf8'
  )

  assert.match(headerSource, /<ChickenRageOverlay/)
  assert.doesNotMatch(headerSource, /\balert\s*\(/)
  assert.match(sidebarSource, /<ChickenRageOverlay/)
  assert.doesNotMatch(sidebarSource, /\beggs\.map\b|\bshowRageMode\b/)
})

test('feed mobile chỉ có một vùng cuộn và vuốt lên không bị pull-to-refresh chặn', async () => {
  const [pullSource, pullStyles, homeStyles, mobileStyles, hardeningStyles] = await Promise.all([
    readFile(new URL('../src/components/PullToRefresh/PullToRefresh.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/PullToRefresh/PullToRefresh.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/Home.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/mobile.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/mobile-hardening.css', import.meta.url), 'utf8')
  ])

  assert.match(pullSource, /findScrollParent/)
  assert.match(pullSource, /if \(diff <= 0\)/)
  assert.doesNotMatch(pullStyles, /overflow-y:\s*(auto|scroll)/)
  assert.doesNotMatch(
    mobileStyles,
    /\.pull-to-refresh-container\s*\{[^}]*overflow-y:\s*(auto|scroll)/
  )
  assert.doesNotMatch(
    homeStyles,
    /height:\s*calc\(var\(--app-viewport-height[^;]*-\s*120px\)/
  )
  assert.match(hardeningStyles, /\.page-content\s*\{[\s\S]*overflow-y:\s*auto/)
  assert.match(hardeningStyles, /touch-action:\s*pan-y pinch-zoom/)
})
