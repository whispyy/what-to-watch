/**
 * Validates and normalises a Jellyfin server URL typed by a user (ADR-001 §4, D33).
 *
 * This is the URL-level half of the SSRF guard. It rejects literal private/loopback/link-local addresses and
 * local-only hostnames unless the deployment allows private networks. The server must ALSO check the resolved IP
 * at connect time (DNS rebinding); that lands with the Jellyfin client in Phase 1.
 */

export type ServerUrlError =
  | 'invalid'
  | 'unsupported-protocol'
  | 'credentials'
  | 'https-required'
  | 'private-network'

export type ServerUrlResult = { ok: true; url: string } | { ok: false; error: ServerUrlError }

export interface ServerUrlPolicy {
  allowPrivateNetwork: boolean
  requireHttps: boolean
}

const LOCAL_SUFFIXES = ['.localhost', '.local', '.lan', '.home', '.internal', '.home.arpa']

export function validateServerUrl(input: string, policy: ServerUrlPolicy): ServerUrlResult {
  const raw = input.trim()
  if (!raw) return { ok: false, error: 'invalid' }

  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return { ok: false, error: 'invalid' }
  }

  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'unsupported-protocol' }
  }
  if (url.username || url.password) return { ok: false, error: 'credentials' }
  if (policy.requireHttps && url.protocol !== 'https:')
    return { ok: false, error: 'https-required' }
  if (!policy.allowPrivateNetwork && isPrivateHost(url.hostname)) {
    return { ok: false, error: 'private-network' }
  }

  // Keep a sub-path (e.g. https://example.com/jellyfin), drop query, hash and trailing slashes.
  const path = url.pathname.replace(/\/+$/, '')
  return { ok: true, url: `${url.protocol}//${url.host}${path}` }
}

export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true
  if (!host.includes('.') && !host.includes(':')) return true // single-label names only resolve on a LAN

  const ipv4 = parseIpv4(host)
  if (ipv4) return isPrivateIpv4(ipv4)
  if (host.includes(':')) return isPrivateIpv6(host)
  return false
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!match) return null
  const octets = match.slice(1).map(Number)
  if (octets.some((octet) => octet > 255)) return null
  return octets as [number, number, number, number]
}

function isPrivateIpv4([a, b]: [number, number, number, number]): boolean {
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 || // loopback
    (a === 100 && b >= 64 && b <= 127) || // CGNAT, incl. Tailscale
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

function isPrivateIpv6(host: string): boolean {
  if (host === '::' || host === '::1') return true
  // IPv4-mapped addresses. The WHATWG URL parser serialises `[::ffff:192.168.1.1]` as `[::ffff:c0a8:101]`.
  const mappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(host)
  if (mappedDotted?.[1]) {
    const ipv4 = parseIpv4(mappedDotted[1])
    return ipv4 ? isPrivateIpv4(ipv4) : true
  }
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (mappedHex?.[1] && mappedHex[2]) {
    const high = Number.parseInt(mappedHex[1], 16)
    const low = Number.parseInt(mappedHex[2], 16)
    return isPrivateIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff])
  }
  const firstHextet = Number.parseInt(host.split(':')[0] || '0', 16)
  return (
    (firstHextet & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (firstHextet & 0xffc0) === 0xfe80 // fe80::/10 link-local
  )
}
