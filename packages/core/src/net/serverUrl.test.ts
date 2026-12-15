import { describe, expect, it } from 'vitest'
import { validateServerUrl } from './serverUrl.ts'

const publicOnly = { allowPrivateNetwork: false, requireHttps: true }
const lan = { allowPrivateNetwork: true, requireHttps: false }

describe('validateServerUrl', () => {
  it('normalises a bare hostname to https and strips trailing slashes, query and hash', () => {
    expect(validateServerUrl('  jellyfin.example.com/ ', publicOnly)).toEqual({
      ok: true,
      url: 'https://jellyfin.example.com',
    })
    expect(validateServerUrl('https://example.com/jellyfin/?x=1#y', publicOnly)).toEqual({
      ok: true,
      url: 'https://example.com/jellyfin',
    })
  })

  it('keeps an explicit port', () => {
    expect(validateServerUrl('http://192.168.1.20:8096', lan)).toEqual({
      ok: true,
      url: 'http://192.168.1.20:8096',
    })
  })

  it('rejects garbage, non-http protocols and embedded credentials', () => {
    expect(validateServerUrl('', lan)).toEqual({ ok: false, error: 'invalid' })
    expect(validateServerUrl('http://exa mple.com', lan)).toEqual({ ok: false, error: 'invalid' })
    expect(validateServerUrl('file:///etc/passwd', lan)).toEqual({
      ok: false,
      error: 'unsupported-protocol',
    })
    expect(validateServerUrl('https://user:pass@example.com', lan)).toEqual({
      ok: false,
      error: 'credentials',
    })
  })

  it('requires https when the policy says so', () => {
    expect(validateServerUrl('http://example.com', publicOnly)).toEqual({
      ok: false,
      error: 'https-required',
    })
  })

  it.each([
    'https://localhost:8096',
    'https://127.0.0.1',
    'https://10.0.0.5',
    'https://172.20.1.1',
    'https://192.168.1.20',
    'https://169.254.169.254',
    'https://100.101.102.103',
    'https://0.0.0.0',
    'https://[::1]',
    'https://[fd12:3456::1]',
    'https://[fe80::1]',
    'https://[::ffff:192.168.1.1]',
    'https://[::ffff:7f00:1]',
    'https://2130706433',
    'https://0x7f000001',
    'https://nas.local',
    'https://jellyfin.home.arpa',
    'https://jellyfin',
  ])('blocks private or local-only host %s when private networks are not allowed', (input) => {
    expect(validateServerUrl(input, publicOnly)).toEqual({ ok: false, error: 'private-network' })
  })

  it.each([
    'https://8.8.8.8',
    'https://172.32.0.1',
    'https://[2001:db8::1]',
    'https://media.example.org',
  ])('allows public host %s', (input) => {
    expect(validateServerUrl(input, publicOnly).ok).toBe(true)
  })

  it('allows private hosts when the deployment permits it (Docker default)', () => {
    expect(validateServerUrl('http://nas.local:8096', lan)).toEqual({
      ok: true,
      url: 'http://nas.local:8096',
    })
  })
})
