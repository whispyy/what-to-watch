import { describe, expect, it } from 'vitest'
import { buildContentSecurityPolicy } from './csp.ts'

function directive(policy: string, name: string): string[] {
  const entry = policy.split('; ').find((part) => part.startsWith(`${name} `))
  return entry ? entry.split(' ').slice(1) : []
}

describe('buildContentSecurityPolicy', () => {
  it('keeps media same-origin in proxy mode (Docker) and allows only the YouTube player as third party', () => {
    const policy = buildContentSecurityPolicy({
      mediaMode: 'proxy',
      jellyfinPublicUrl: 'http://192.168.1.20:8096',
    })
    expect(directive(policy, 'media-src')).toEqual(["'self'", 'blob:'])
    expect(directive(policy, 'img-src')).toEqual(["'self'", 'blob:', 'data:'])
    expect(directive(policy, 'script-src')).toEqual([
      "'self'",
      'https://www.youtube.com',
      'https://s.ytimg.com',
    ])
    expect(directive(policy, 'frame-src')).toEqual([
      'https://www.youtube-nocookie.com',
      'https://www.youtube.com',
    ])
    expect(directive(policy, 'connect-src')).toEqual(["'self'"])
  })

  it('allows the Jellyfin origin (not its path) for images and video in direct mode (Vercel)', () => {
    const policy = buildContentSecurityPolicy({
      mediaMode: 'direct',
      jellyfinPublicUrl: 'https://media.example.com/jellyfin',
    })
    expect(directive(policy, 'media-src')).toContain('https://media.example.com')
    expect(directive(policy, 'img-src')).toContain('https://media.example.com')
    // hls.js loads playlists and segments with fetch/XHR.
    expect(directive(policy, 'connect-src')).toEqual(["'self'", 'https://media.example.com'])
  })

  it('allows any https media origin in direct mode when users type their own server', () => {
    const policy = buildContentSecurityPolicy({ mediaMode: 'direct', jellyfinPublicUrl: null })
    expect(directive(policy, 'media-src')).toContain('https:')
    expect(directive(policy, 'connect-src')).toContain('https:')
  })

  it('never allows inline scripts, plugins or framing by other sites', () => {
    const policy = buildContentSecurityPolicy({ mediaMode: 'proxy', jellyfinPublicUrl: null })
    expect(directive(policy, 'script-src')).not.toContain("'unsafe-inline'")
    expect(directive(policy, 'object-src')).toEqual(["'none'"])
    expect(directive(policy, 'frame-ancestors')).toEqual(["'self'"])
  })
})
