import type { DeploymentTarget, LibraryItem } from '@wtw/core'
import { createMockJellyfin, createMockTrakt, type MockJellyfinOptions } from '@wtw/mock-jellyfin'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'

/** Test harness: our Hono app in front of the mock Jellyfin, with a cookie jar standing in for the browser. */

const SECRET = 'test-secret-that-is-long-enough-for-hkdf-0123456789'

export function setup(
  options: {
    env?: Record<string, string>
    target?: DeploymentTarget
    mock?: MockJellyfinOptions
  } = {},
) {
  const mock = createMockJellyfin({ quickConnectApproveAfter: 1, ...options.mock })
  const trakt = createMockTrakt({ clientId: 'test-client' })
  const target = options.target ?? 'docker'
  const env = {
    SESSION_SECRET: SECRET,
    JELLYFIN_URL: target === 'vercel' ? 'https://jellyfin.test' : 'http://jellyfin.test',
    ...options.env,
  }
  const app = createApp(readConfig(env, target), {
    fetch: async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      // Calls to Trakt go to the fake Trakt when a test sets TRAKT_API_URL=http://trakt.test.
      if (url.startsWith('http://trakt.test/')) {
        return trakt.request(url.slice('http://trakt.test'.length), init)
      }
      return mock.request(input instanceof Request ? input : url, init)
    },
  })
  const jar = new Map<string, string>()

  async function call(
    path: string,
    init: {
      method?: string
      body?: unknown
      headers?: Record<string, string>
      csrf?: boolean
    } = {},
  ) {
    const headers = new Headers(init.headers)
    if (jar.size) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const method = init.method ?? 'GET'
    if (method !== 'GET' && init.csrf !== false) headers.set('x-wtw-request', '1')
    if (init.body !== undefined) headers.set('content-type', 'application/json')
    const res = await app.request(`http://wtw.test${path}`, {
      method,
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    for (const cookie of res.headers.getSetCookie()) {
      const [pair = ''] = cookie.split(';')
      const [name = '', ...rest] = pair.split('=')
      const value = rest.join('=')
      if (!value || /Max-Age=0/i.test(cookie)) jar.delete(name)
      else jar.set(name, value)
    }
    return res
  }

  const login = (username = 'alice', password = 'alice') =>
    call('/api/auth/login', { method: 'POST', body: { username, password } })

  async function library(): Promise<LibraryItem[]> {
    const res = await call('/api/library')
    return ((await res.json()) as { items: LibraryItem[] }).items
  }

  return { mock, trakt, call, jar, login, library }
}
