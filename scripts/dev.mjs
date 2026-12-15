// Runs the API (node --watch, port 8097) and the Vite dev server (port 5173, proxies /api) together.
import { spawn } from 'node:child_process'

const processes = [
  spawn('npm', ['run', 'dev', '-w', '@wtw/server'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '-w', '@wtw/web'], { stdio: 'inherit' }),
]

function stopAll(code = 0) {
  for (const child of processes) if (child.exitCode === null) child.kill('SIGTERM')
  process.exit(code)
}

for (const child of processes) child.on('exit', (code) => stopAll(code ?? 0))
process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))
