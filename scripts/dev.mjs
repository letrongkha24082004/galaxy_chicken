import { spawn } from 'node:child_process'

const services = [
  ['user-api', '@galaxy-chicken/user-api'],
  ['admin-api', '@galaxy-chicken/admin-api'],
  ['user-web', '@galaxy-chicken/user-web'],
  ['admin-web', '@galaxy-chicken/admin-web']
]

const npmExecPath = process.env.npm_execpath
const npmCommand = npmExecPath
  ? process.execPath
  : process.platform === 'win32'
    ? 'npm.cmd'
    : 'npm'

const children = services.map(([label, workspace]) => {
  const args = npmExecPath
    ? [npmExecPath, 'run', 'dev', '--workspace', workspace]
    : ['run', 'dev', '--workspace', workspace]
  const child = spawn(
    npmCommand,
    args,
    {
      env: { ...process.env, FORCE_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: !npmExecPath && process.platform === 'win32'
    }
  )

  const relay = (stream, writer) => {
    let pending = ''
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      pending += chunk
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ''
      for (const line of lines) writer(`[${label}] ${line}\n`)
    })
    stream.on('end', () => {
      if (pending) writer(`[${label}] ${pending}\n`)
    })
  }

  relay(child.stdout, process.stdout.write.bind(process.stdout))
  relay(child.stderr, process.stderr.write.bind(process.stderr))

  child.on('exit', (code, signal) => {
    if (code && code !== 0) {
      process.stderr.write(`[${label}] exited with code ${code}\n`)
      shutdown(signal ?? 'SIGTERM', code)
    }
  })

  return child
})

let stopping = false
function shutdown(signal = 'SIGTERM', exitCode = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (!child.killed) child.kill(signal)
  }
  setTimeout(() => process.exit(exitCode), 250).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
