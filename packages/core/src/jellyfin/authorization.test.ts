import { describe, expect, it } from 'vitest'
import { buildAuthorizationHeader } from './authorization.ts'

const identity = {
  client: 'what-to-watch',
  device: 'iPhone',
  deviceId: 'abc-123',
  version: '0.1.0',
}

describe('buildAuthorizationHeader', () => {
  it('builds the MediaBrowser header without a token before login', () => {
    expect(buildAuthorizationHeader(identity)).toBe(
      'MediaBrowser Client="what-to-watch", Device="iPhone", DeviceId="abc-123", Version="0.1.0"',
    )
  })

  it('appends the token once authenticated', () => {
    expect(buildAuthorizationHeader(identity, 'tok')).toMatch(/, Token="tok"$/)
  })

  it('encodes characters that would break the comma/quote-separated format', () => {
    const header = buildAuthorizationHeader({ ...identity, device: 'Jean\'s "Pixel", 9' })
    expect(header).toContain('Device="Jean\'s%20%22Pixel%22%2C%209"')
  })
})
