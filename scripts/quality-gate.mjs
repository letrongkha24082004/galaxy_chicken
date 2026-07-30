import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const sourceRoot = fileURLToPath(new URL('../apps/', import.meta.url))
const errors = []
const warnings = []

const ignoredDirectories = new Set(['node_modules', 'dist', 'build', 'coverage', 'uploads'])
const sourceExtensions = new Set(['.js', '.jsx', '.mjs', '.json', '.html', '.css', '.sql'])

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []

  for (const entry of entries) {
    if (ignoredDirectories.has(entry.name)) continue
    const path = join(directory, entry.name)
    if (entry.isDirectory()) files.push(...await walk(path))
    else files.push(path)
  }

  return files
}

const files = await walk(sourceRoot)
for (const file of files) {
  const extension = file.slice(file.lastIndexOf('.'))
  if (!sourceExtensions.has(extension)) continue

  const info = await stat(file)
  const path = relative(root, file).replaceAll('\\', '/')
  if (info.size === 0) warnings.push(`${path}: tệp rỗng`)

  const content = await readFile(file, 'utf8')
  if (/\b(DB_PASSWORD|JWT_SECRET)\s*\|\|\s*['"][^'"]+['"]/.test(content)) {
    errors.push(`${path}: có thông tin bí mật mặc định trong mã nguồn`)
  }
  if (/apiKey:\s*['"][^'"]{12,}['"]/.test(content) || /sk-or-v1-[A-Za-z0-9_-]+/.test(content)) {
    errors.push(`${path}: có API key viết trực tiếp trong mã nguồn`)
  }
  if (/trycloudflare\.com/.test(content) && !path.endsWith('.example')) {
    warnings.push(`${path}: còn URL Cloudflare tạm thời`)
  }
}

if (warnings.length) {
  console.warn(`Quality warnings (${warnings.length}):`)
  warnings.forEach((warning) => console.warn(`- ${warning}`))
}

if (errors.length) {
  console.error(`Quality errors (${errors.length}):`)
  errors.forEach((error) => console.error(`- ${error}`))
  process.exit(1)
}

console.log(`Quality gate passed (${files.length} files checked).`)
