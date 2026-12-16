import { type ClipInfo, clipStartSeconds, type DeploymentTarget, type LibraryItem } from '@wtw/core'
import {
  createMockJellyfin,
  FIXTURES,
  firstEpisodeOf,
  idFor,
  MOCK_LOCAL_TRAILER_ID,
  type MockJellyfinOptions,
} from '@wtw/mock-jellyfin'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'

/** End-to-end API tests: our Hono app in front of the mock Jellyfin, with a cookie jar standing in for the browser. */

const SECRET = 'test-secret-that-is-long-enough-for-hkdf-0123456789'

function setup(
  options: {
    env?: Record<string, string>
    target?: DeploymentTarget
    mock?: MockJellyfinOptions
  } = {},
) {
  const mock = createMockJellyfin({ quickConnectApproveAfter: 1, ...options.mock })
  const target = options.target ?? 'docker'
  const env = {
    SESSION_SECRET: SECRET,
    JELLYFIN_URL: target === 'vercel' ? 'https://jellyfin.test' : 'http://jellyfin.test',
    ...options.env,
  }
  const app = createApp(readConfig(env, target), {
    fetch: async (input, init) =>
      mock.request(input instanceof Request ? input : String(input), init),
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

  return { mock, call, jar, login, library }
}

describe('auth', () => {
  it('signs in with Jellyfin credentials into an encrypted, httpOnly session cookie', async () => {
    const { call, login, jar } = setup()
    expect((await call('/api/auth/session')).status).toBe(401)

    const res = await login()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      user: { name: 'alice' },
      server: { name: 'Mock Jellyfin', publicUrl: 'http://jellyfin.test' },
    })
    const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('wtw_session='))
    expect(setCookie).toMatch(/HttpOnly/)
    expect(setCookie).toMatch(/SameSite=Lax/)
    expect(jar.get('wtw_session')).not.toMatch(/alice|jellyfin/) // sealed, not readable

    expect(await (await call('/api/auth/session')).json()).toMatchObject({
      user: { name: 'alice' },
    })
  })

  it('reports wrong credentials, then throttles repeated failures', async () => {
    const { login } = setup()
    expect((await login('alice', 'nope')).status).toBe(401)
    for (let i = 0; i < 4; i++) await login('alice', 'nope')
    const throttled = await login('alice', 'nope')
    expect(throttled.status).toBe(429)
    expect(throttled.headers.get('retry-after')).toMatch(/^\d+$/)
  })

  it('rejects state-changing requests without the CSRF header or flagged cross-site by the browser', async () => {
    const { call } = setup()
    const body = { username: 'alice', password: 'alice' }
    expect((await call('/api/auth/login', { method: 'POST', body, csrf: false })).status).toBe(403)
    expect(
      (
        await call('/api/auth/login', {
          method: 'POST',
          body,
          headers: { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
        })
      ).status,
    ).toBe(403)
  })

  it('accepts same-origin requests even when a reverse proxy rewrote Host (nginx default, Vite dev proxy)', async () => {
    const { call } = setup()
    const res = await call('/api/auth/login', {
      method: 'POST',
      body: { username: 'alice', password: 'alice' },
      headers: {
        origin: 'https://wtw.example.com',
        host: 'what-to-watch:8097',
        'sec-fetch-site': 'same-origin',
      },
    })
    expect(res.status).toBe(200)
  })

  it('describes the locked server for the sign-in screen', async () => {
    const { call } = setup()
    expect(await (await call('/api/auth/server')).json()).toEqual({
      url: null,
      locked: true,
      name: 'Mock Jellyfin',
      version: '10.11.11',
      quickConnect: true,
    })
  })

  it('refuses Jellyfin servers older than 10.11', async () => {
    const { login } = setup({ mock: { version: '10.10.7' } })
    const res = await login()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'unsupported_version', version: '10.10.7' })
  })

  it('signs in with Quick Connect after approval', async () => {
    const { call } = setup()
    const start = await call('/api/auth/quick-connect', { method: 'POST', body: {} })
    expect(await start.json()).toMatchObject({ code: expect.stringMatching(/^\d{6}$/) })
    expect(await (await call('/api/auth/quick-connect/poll', { method: 'POST' })).json()).toEqual({
      status: 'pending',
    })
    const done = await call('/api/auth/quick-connect/poll', { method: 'POST' })
    expect(await done.json()).toMatchObject({
      status: 'authenticated',
      session: { user: { name: 'alice' } },
    })
    expect((await call('/api/auth/session')).status).toBe(200)
  })

  it('signs out: revokes the Jellyfin token and clears the cookie', async () => {
    const { call, login, mock } = setup()
    await login()
    expect(mock.activeTokens()).toBe(1)
    expect((await call('/api/auth/logout', { method: 'POST' })).status).toBe(204)
    expect(mock.activeTokens()).toBe(0)
    expect((await call('/api/library')).status).toBe(401)
  })

  it('drops the session when Jellyfin revokes the token', async () => {
    const { call, login, mock, jar } = setup()
    await login()
    mock.revokeAllTokens()
    const res = await call('/api/library')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: 'session_expired' })
    expect(jar.has('wtw_session')).toBe(false)
  })

  it('validates user-typed server URLs with the SSRF guard when no server is locked', async () => {
    const { call } = setup({ target: 'vercel', env: { JELLYFIN_URL: '' } })
    const body = { url: 'https://10.0.0.5:8096', username: 'alice', password: 'alice' }
    const res = await call('/api/auth/login', { method: 'POST', body })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'server_private_network' })
  })
})

describe('library and media', () => {
  it('returns the mapped library, paginated', async () => {
    const { call, login, library } = setup()
    await login()
    const items = await library()
    const { total } = (await (await call('/api/library?limit=1')).json()) as { total: number }
    expect(items.length).toBe(total)
    expect(total).toBeGreaterThan(25)
    expect(items.find((i) => i.title === 'Orbital Drift')?.userData.played).toBe(true)
    expect(items.find((i) => i.title === 'Sintel')?.trailers.youtube).toEqual(['eRsGyueVLvQ'])

    const page = (await (await call('/api/library?start=10&limit=10')).json()) as {
      items: unknown[]
      startIndex: number
      total: number
    }
    expect(page).toMatchObject({ startIndex: 10, total })
    expect(page.items).toHaveLength(10)
  })

  it('serves title details with the fuller cast', async () => {
    const { call, login, library } = setup()
    await login()
    const orbital = (await library()).find((i) => i.title === 'Orbital Drift') as LibraryItem
    const detail = (await (await call(`/api/items/${orbital.id}`)).json()) as {
      cast: Array<{ name: string }>
    }
    expect(detail.cast.map((p) => p.name)).toContain('Ines Aldana')
    expect((await call('/api/items/not-an-id')).status).toBe(400)
    expect((await call(`/api/items/${'0'.repeat(32)}`)).status).toBe(404)
  })

  it('resolves local trailers through the proxy and streams byte ranges (Docker)', async () => {
    const { call, login, library } = setup()
    await login()
    const glass = (await library()).find((i) => i.title === 'Glass Horizon') as LibraryItem
    expect(glass.trailers.localCount).toBe(1)
    expect(await (await call(`/api/items/${glass.id}/local-trailer`)).json()).toEqual({
      url: `/api/video/${MOCK_LOCAL_TRAILER_ID}`,
    })
    const video = await call(`/api/video/${MOCK_LOCAL_TRAILER_ID}`, {
      headers: { range: 'bytes=0-99' },
    })
    expect(video.status).toBe(206)
    expect(video.headers.get('content-range')).toBe('bytes 0-99/4096')
    expect((await video.arrayBuffer()).byteLength).toBe(100)
  })

  it('gives the browser a direct Jellyfin URL in direct media mode (Vercel) and disables the proxy', async () => {
    const { call, login, library } = setup({ target: 'vercel' })
    await login()
    const glass = (await library()).find((i) => i.title === 'Glass Horizon') as LibraryItem
    const { url } = (await (await call(`/api/items/${glass.id}/local-trailer`)).json()) as {
      url: string
    }
    expect(url).toMatch(
      new RegExp(
        `^https://jellyfin\\.test/Videos/${MOCK_LOCAL_TRAILER_ID}/stream\\?static=true&ApiKey=\\w+$`,
      ),
    )
    expect((await call(`/api/img/${glass.id}/Primary?w=320`)).status).toBe(404)
  })

  it('proxies artwork with immutable caching for tagged URLs and rejects odd sizes', async () => {
    const { call, login, library } = setup()
    await login()
    const sintel = (await library()).find((i) => i.title === 'Sintel') as LibraryItem
    const res = await call(`/api/img/${sintel.id}/Primary?w=320&tag=${sintel.images.primary}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/svg+xml')
    expect(res.headers.get('cache-control')).toMatch(/immutable/)
    expect((await call(`/api/img/${sintel.id}/Primary?w=333`)).status).toBe(400)
    expect((await call(`/api/img/${sintel.id}/Banner?w=320`)).status).toBe(400)
  })

  it('stores "not interested" in Jellyfin display preferences, per user', async () => {
    const { call, login, library } = setup()
    await login()
    const id = (await library())[0]?.id as string
    expect(await (await call('/api/prefs')).json()).toEqual({ notInterested: [] })
    const put = (value: boolean) =>
      call(`/api/prefs/not-interested/${id}`, { method: 'PUT', body: { value } })
    expect(await (await put(true)).json()).toEqual({ notInterested: [id] })
    expect(await (await call('/api/prefs')).json()).toEqual({ notInterested: [id] })
    expect(await (await put(false)).json()).toEqual({ notInterested: [] })
  })

  it('requires a session for every library and media route', async () => {
    const { call } = setup()
    for (const path of [
      '/api/library',
      '/api/prefs',
      `/api/img/${'a'.repeat(32)}/Primary?w=320`,
      `/api/video/${'a'.repeat(32)}`,
    ]) {
      expect((await call(path)).status).toBe(401)
    }
  })
})

describe('teaser clips from the media', () => {
  const fixture = (title: string) => {
    const found = FIXTURES.find((f) => f.title === title)
    if (!found) throw new Error(title)
    return found
  }
  const clip = async (call: ReturnType<typeof setup>['call'], title: string) => {
    const res = await call(`/api/items/${idFor(`item:${title}`)}/clip`)
    expect(res.status).toBe(200)
    return (await res.json()) as ClipInfo
  }

  it('streams browser-friendly files directly and seeks to the spoiler-safe start (Docker)', async () => {
    const { call, login } = setup()
    await login()
    const info = await clip(call, 'Low Earth') // MP4 H.264/AAC in the mock
    expect(info).toEqual({
      url: `/api/video/${idFor('item:Low Earth')}?ms=${idFor('ms:item:Low Earth')}`,
      startSeconds: clipStartSeconds(fixture('Low Earth').minutes * 60),
      durationSeconds: 25,
      mode: 'direct',
    })
    const video = await call(info.url, { headers: { range: 'bytes=0-9' } })
    expect(video.status).toBe(206)
  })

  it('asks Jellyfin for a short H.264 transcode from the start point when browsers cannot play the file', async () => {
    const { call, login, mock } = setup()
    await login()
    const info = await clip(call, 'Dead Reckoning Bay') // MKV HEVC/AC3 in the mock
    expect(info.mode).toBe('transcode')
    expect(info.url).toMatch(/^\/api\/clip-stream\/\w{32}\?ms=\w{32}&start=\d+$/)
    const stream = await call(info.url)
    expect(stream.status).toBe(200)
    expect(stream.headers.get('content-type')).toBe('video/mp4')
    const [request] = mock.transcodeRequests()
    const params = new URL(request as string).searchParams
    expect(params.get('startTimeTicks')).toBe(String(info.startSeconds * 10_000_000))
    expect(params.get('videoCodec')).toBe('h264')
    expect(params.get('maxHeight')).toBe('720')
    expect(params.get('deviceId')).toMatch(/^wtw-/)
  })

  it('uses the first episode for a series', async () => {
    const { call, login } = setup()
    await login()
    const info = await clip(call, 'Signal Lost')
    expect(info.url).toContain(firstEpisodeOf(fixture('Signal Lost')).Id)
  })

  it('returns direct Jellyfin URLs (with ApiKey) in direct media mode (Vercel)', async () => {
    const { call, login } = setup({ target: 'vercel' })
    await login()
    const direct = await clip(call, 'Low Earth')
    expect(direct.url).toMatch(
      /^https:\/\/jellyfin\.test\/Videos\/\w{32}\/stream\?static=true&mediaSourceId=\w{32}&ApiKey=\w+$/,
    )
    const transcode = await clip(call, 'Dead Reckoning Bay')
    expect(transcode.url).toMatch(
      /^https:\/\/jellyfin\.test\/Videos\/\w{32}\/stream\.mp4\?static=false&.*ApiKey=\w+$/,
    )
    expect(
      (await call(`/api/clip-stream/${idFor('item:Low Earth')}?ms=${idFor('ms:x')}&start=0`))
        .status,
    ).toBe(404)
  })

  it('rejects malformed clip-stream requests', async () => {
    const { call, login } = setup()
    await login()
    const id = idFor('item:Low Earth')
    expect((await call(`/api/clip-stream/${id}?ms=nope&start=10`)).status).toBe(400)
    expect(
      (await call(`/api/clip-stream/${id}?ms=${idFor('ms:item:Low Earth')}&start=-5`)).status,
    ).toBe(400)
  })
})
