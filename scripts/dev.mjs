// Runs the API (node --watch, :8097) and the Vite dev server (:5173, proxies /api) together.
// `npm run dev:mock` also starts the fake Jellyfin on :8096 and points the app at it (users alice/alice, bob/bob).
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'

const useMock = process.argv.includes('--mock')
// One session secret per dev run: `node --watch` restarts keep it, so saving a file does not sign you out.
const serverEnv = {
  ...process.env,
  SESSION_SECRET: process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'),
  ...(useMock ? { JELLYFIN_URL: 'http://127.0.0.1:8096' } : {}),
}

const processes = [
  ...(useMock
    ? [spawn('npm', ['run', 'dev', '-w', '@wtw/mock-jellyfin'], { stdio: 'inherit' })]
    : []),
  spawn('npm', ['run', 'dev', '-w', '@wtw/server'], { stdio: 'inherit', env: serverEnv }),
  spawn('npm', ['run', 'dev', '-w', '@wtw/web'], { stdio: 'inherit' }),
]

function stopAll(code = 0) {
  for (const child of processes) if (child.exitCode === null) child.kill('SIGTERM')
  process.exit(code)
}

for (const child of processes) child.on('exit', (code) => stopAll(code ?? 0))
process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))
