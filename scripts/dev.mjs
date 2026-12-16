// Runs the API (node --watch, :8097) and the Vite dev server (:5173, proxies /api) together.
// `npm run dev:mock` also starts the fake Jellyfin on :8096 and points the app at it (users alice, bob and carol,
// password = name), with its fake Trakt API for "fans also liked".
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'

const useMock = process.argv.includes('--mock')
// Ports are configurable so several stacks can run side by side (e.g. one against a real Jellyfin, one on the mock).
const apiPort = process.env.PORT ?? '8097'
const mockPort = process.env.MOCK_JELLYFIN_PORT ?? '8096'
// One session secret per dev run: `node --watch` restarts keep it, so saving a file does not sign you out.
const serverEnv = {
  ...process.env,
  PORT: apiPort,
  SESSION_SECRET: process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'),
  ...(useMock
    ? {
        JELLYFIN_URL: `http://127.0.0.1:${mockPort}`,
        TRAKT_CLIENT_ID: process.env.TRAKT_CLIENT_ID ?? 'mock',
        TRAKT_API_URL: process.env.TRAKT_API_URL ?? `http://127.0.0.1:${mockPort}/trakt`,
      }
    : {}),
}

const processes = [
  ...(useMock
    ? [spawn('npm', ['run', 'dev', '-w', '@wtw/mock-jellyfin'], { stdio: 'inherit' })]
    : []),
  spawn('npm', ['run', 'dev', '-w', '@wtw/server'], { stdio: 'inherit', env: serverEnv }),
  spawn('npm', ['run', 'dev', '-w', '@wtw/web'], {
    stdio: 'inherit',
    env: { ...process.env, WTW_API_PORT: apiPort },
  }),
]

function stopAll(code = 0) {
  for (const child of processes) if (child.exitCode === null) child.kill('SIGTERM')
  process.exit(code)
}

for (const child of processes) child.on('exit', (code) => stopAll(code ?? 0))
process.on('SIGINT', () => stopAll(0))
process.on('SIGTERM', () => stopAll(0))
