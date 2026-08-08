import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const publicDirectory = fileURLToPath(new URL('../public/', import.meta.url))

const readPngSize = async (fileName) => {
  const buffer = await readFile(`${publicDirectory}/${fileName}`)
  assert.equal(buffer.toString('ascii', 1, 4), 'PNG')
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20)
  }
}

test('manifest chỉ khai báo biểu tượng đúng kích thước thực tế', async () => {
  const manifest = JSON.parse(await readFile(`${publicDirectory}/manifest.json`, 'utf8'))
  const expectedIcons = new Map([
    ['/app-icon-192.png', 192],
    ['/app-icon-512.png', 512]
  ])

  assert.equal(manifest.orientation, 'any')
  assert.equal(manifest.icons.length, expectedIcons.size)

  for (const icon of manifest.icons) {
    const expectedSize = expectedIcons.get(icon.src)
    assert.ok(expectedSize, `Biểu tượng không mong đợi: ${icon.src}`)
    assert.equal(icon.sizes, `${expectedSize}x${expectedSize}`)
    assert.deepEqual(
      await readPngSize(icon.src.replace(/^\//, '')),
      { width: expectedSize, height: expectedSize }
    )
  }
})

test('Apple touch icon có kích thước chuẩn 180px', async () => {
  assert.deepEqual(await readPngSize('apple-touch-icon.png'), { width: 180, height: 180 })
})

test('development dọn service worker/cache và worker không cache module Vite', async () => {
  const [mainSource, workerSource] = await Promise.all([
    readFile(new URL('../src/main.jsx', import.meta.url), 'utf8'),
    readFile(`${publicDirectory}/sw.js`, 'utf8')
  ])

  assert.match(mainSource, /getRegistrations\(\)/)
  assert.match(mainSource, /cacheName\.startsWith\('galaxy-chicken-'\)/)
  assert.match(workerSource, /url\.pathname\.startsWith\('\/src\/'\)/)
  assert.match(workerSource, /url\.pathname\.startsWith\('\/@'\)/)
})
