import { describe, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'

const SECRET = { SESSION_SECRET: 'a-test-secret-of-at-least-thirty-two-chars' }

describe('readConfig', () => {
  it('defaults to private networks allowed on Docker and refused on Vercel', () => {
    expect(readConfig({}, 'docker').allowPrivateNetwork).toBe(true)
    expect(readConfig(SECRET, 'vercel').allowPrivateNetwork).toBe(false)
    expect(readConfig({ ALLOW_PRIVATE_NETWORK: 'false' }, 'docker').allowPrivateNetwork).toBe(false)
  })

  it('normalises JELLYFIN_URL and allows a LAN address chosen by the operator on Docker', () => {
    expect(readConfig({ JELLYFIN_URL: 'http://192.168.1.20:8096/' }, 'docker').jellyfinUrl).toBe(
      'http://192.168.1.20:8096',
    )
  })

  it('fails fast on invalid values', () => {
    expect(() => readConfig({}, 'vercel')).toThrow(/SESSION_SECRET is required/)
    expect(() => readConfig({ SESSION_SECRET: 'short' }, 'docker')).toThrow(/at least 32/)
    expect(readConfig({}, 'docker').sessionSecretEphemeral).toBe(true)
    expect(() =>
      readConfig({ ...SECRET, JELLYFIN_URL: 'http://jf.example.com' }, 'vercel'),
    ).toThrow(/https-required/)
    expect(() => readConfig({ PORT: 'abc' }, 'docker')).toThrow(/PORT/)
    expect(() => readConfig({ ALLOW_PRIVATE_NETWORK: 'maybe' }, 'docker')).toThrow(/boolean/)
  })
})

describe('createApp', () => {
  it('answers the health check', async () => {
    const app = createApp(readConfig({ APP_VERSION: '1.2.3' }, 'docker'))
    const res = await app.request('/api/health')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 'ok', version: '1.2.3' })
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('exposes capabilities per target', async () => {
    const docker = await createApp(readConfig({}, 'docker')).request('/api/config')
    expect(await docker.json()).toMatchObject({
      target: 'docker',
      mediaMode: 'proxy',
      lockedServer: null,
    })

    const vercel = await createApp(
      readConfig({ ...SECRET, JELLYFIN_URL: 'https://jf.example.com' }, 'vercel'),
    ).request('/api/config')
    expect(await vercel.json()).toMatchObject({
      target: 'vercel',
      mediaMode: 'direct',
      lockedServer: { url: 'https://jf.example.com' },
    })
  })

  it('returns JSON 404 for unknown API routes and keeps YouTube-compatible security headers', async () => {
    const res = await createApp(readConfig({}, 'docker')).request('/api/nope')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'not_found' })
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('strict-transport-security')).toBeNull()
  })
})
