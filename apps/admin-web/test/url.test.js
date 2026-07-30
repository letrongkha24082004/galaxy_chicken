import test from 'node:test'
import assert from 'node:assert/strict'
import { joinUrl } from '../src/utils/url.js'

test('ghép URL không tạo dấu gạch chéo thừa', () => {
  assert.equal(joinUrl('http://localhost:5000/', '/uploads/a.png'), 'http://localhost:5000/uploads/a.png')
  assert.equal(joinUrl('http://localhost:5000', 'uploads/a.png'), 'http://localhost:5000/uploads/a.png')
})

test('giữ nguyên URL tuyệt đối và hỗ trợ proxy cùng origin', () => {
  assert.equal(joinUrl('', '/uploads/a.png'), '/uploads/a.png')
  assert.equal(joinUrl('http://localhost:5000', 'https://cdn.example/a.png'), 'https://cdn.example/a.png')
})
