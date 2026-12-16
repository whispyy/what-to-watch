import type { JellyfinError } from '@wtw/core'
import type { Context, MiddlewareHandler } from 'hono'

/** Small HTTP helpers shared by the routes. */

export const COOKIE = {
  session: 'wtw_session',
  device: 'wtw_did',
  quickConnect: 'wtw_qc',
  night: 'wtw_night',
  nightQuickConnect: 'wtw_night_qc',
} as const

/** Header the SPA sends on every state-changing request (see `csrfGuard`). */
export const CSRF_HEADER = 'x-wtw-request'

export function isSecureRequest(c: Context): boolean {
  return c.req.header('x-forwarded-proto') === 'https' || new URL(c.req.url).protocol === 'https:'
}

export function cookieOptions(c: Context, maxAge: number) {
  return { httpOnly: true, sameSite: 'Lax' as const, path: '/', secure: isSecureRequest(c), maxAge }
}

export function clientIp(c: Context): string {
  return (
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || 'local'
  )
}

/** "iPhone · Safari" style device names, shown in Jellyfin's Devices dashboard. */
export function deviceName(userAgent: string | undefined): string {
  const ua = userAgent ?? ''
  const device = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Macintosh/.test(ua)
          ? 'Mac'
          : /Windows/.test(ua)
            ? 'Windows'
            : /Linux/.test(ua)
              ? 'Linux'
              : 'Browser'
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Web'
  return `${device} · ${browser}`
}

/**
 * CSRF defence for cookie-authenticated, state-changing requests, independent of reverse-proxy setup:
 * 1. A custom header: cross-site pages cannot send it without a CORS preflight, which we never answer.
 * 2. Fetch Metadata: browsers label cross-site requests `Sec-Fetch-Site: cross-site`, and proxies don't touch it.
 * 3. (Elsewhere) SameSite=Lax session cookies.
 * We deliberately don't compare Origin with Host: nginx's default proxy config and Vite's dev proxy rewrite Host,
 * which would reject legitimate requests.
 */
export const csrfGuard: MiddlewareHandler = async (c, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) return next()
  if (c.req.header(CSRF_HEADER) !== '1') return c.json({ error: 'csrf' }, 403)
  if (c.req.header('sec-fetch-site') === 'cross-site') return c.json({ error: 'csrf' }, 403)
  return next()
}

/** Maps Jellyfin failures to API responses. `unauthorized` means the token was revoked: the caller clears the session. */
export function jellyfinErrorResponse(c: Context, error: JellyfinError) {
  switch (error.code) {
    case 'unauthorized':
      return c.json({ error: 'session_expired' }, 401)
    case 'forbidden':
      return c.json({ error: 'forbidden' }, 403)
    case 'not-found':
      return c.json({ error: 'not_found' }, 404)
    case 'unreachable':
    case 'timeout':
      return c.json({ error: 'jellyfin_unreachable' }, 502)
    default:
      return c.json({ error: 'jellyfin_error' }, 502)
  }
}

/** Best-effort login throttle (per instance): limits failed attempts per IP + username. */
export class LoginLimiter {
  readonly #failures = new Map<string, number[]>()
  readonly #max: number
  readonly #windowMs: number

  constructor(max = 5, windowMs = 15 * 60_000) {
    this.#max = max
    this.#windowMs = windowMs
  }

  retryAfterSeconds(key: string, now = Date.now()): number {
    const recent = (this.#failures.get(key) ?? []).filter((t) => now - t < this.#windowMs)
    this.#failures.set(key, recent)
    if (recent.length < this.#max) return 0
    return Math.ceil((this.#windowMs - (now - (recent[0] as number))) / 1000)
  }

  fail(key: string, now = Date.now()): void {
    this.#failures.set(key, [...(this.#failures.get(key) ?? []), now])
  }

  succeed(key: string): void {
    this.#failures.delete(key)
  }
}
