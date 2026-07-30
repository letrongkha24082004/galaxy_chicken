import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { extname, join, resolve } from 'node:path'

const root = resolve(process.argv[2] ?? 'src')
const ignored = new Set(['node_modules', 'dist', 'build', 'coverage'])
const extensions = new Set(['.js', '.cjs', '.mjs'])

function collect(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (ignored.has(entry.name)) return []
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return collect(path)
    return extensions.has(extname(entry.name)) ? [path] : []
  })
}

const failures = []
for (const file of collect(root)) {
  const result = spawnSync(process.execPath, ['--check', file], {
    encoding: 'utf8'
  })
  if (result.status !== 0) failures.push(`${file}\n${result.stderr}`)
}

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}

console.log(`JavaScript syntax passed for ${root}`)
