const test = require('node:test')
const assert = require('node:assert/strict')
const {
  callKey,
  createMemoryCallStore
} = require('../src/realtime/infrastructure')

test('call keys are stable regardless of caller order', () => {
  assert.equal(callKey(9, 2), '2:9')
  assert.equal(callKey(2, 9), '2:9')
})

test('memory call store tracks and removes calls by participant', async () => {
  const store = createMemoryCallStore()
  await store.set({ callerId: 2, receiverId: 9, createdAt: Date.now() })
  assert.equal((await store.get(9, 2)).callerId, 2)
  assert.deepEqual(await store.deleteForUser(9), [2])
  assert.equal(await store.get(2, 9), null)
})
