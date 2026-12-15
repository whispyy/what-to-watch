import { JellyfinClient, validateServerUrl } from '@wtw/core'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import type { ServerConfig } from './config.ts'
import { COOKIE, cookieOptions, LoginLimiter } from './http.ts'
import { randomToken, type Session, SessionSealer } from './session.ts'

/** Shared per-app services, created once by `createApp` and handed to the route modules. */

export interface AppDeps {
  /** Injected in tests to route Jellyfin calls to the mock server. */
  fetch?: typeof fetch
}

export type AppEnv = { Variables: { session: Session; jellyfin: JellyfinClient } }

export interface Services {
  config: ServerConfig
  sealer: Promise<SessionSealer>
  limiter: LoginLimiter
  fetch: typeof fetch
  client(baseUrl: string, deviceId: string, device: string, token?: string): JellyfinClient
  /** Browser-facing Jellyfin URL for a session (deep links, direct media). */
  publicUrl(session: Pick<Session, 'serverUrl'>): string
  resolveServer(input: string | undefined): { ok: true; url: string } | { ok: false; error: string }
  deviceId(c: Context): string
}

const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 3600

export function createServices(config: ServerConfig, deps: AppDeps): Services {
  const fetchImpl = deps.fetch ?? globalThis.fetch.bind(globalThis)
  return {
    config,
    sealer: SessionSealer.create(config.sessionSecret),
    limiter: new LoginLimiter(),
    fetch: fetchImpl,
    client: (baseUrl, deviceId, device, token) =>
      new JellyfinClient({
        baseUrl,
        identity: { client: 'What to Watch', device, deviceId, version: config.version },
        token,
        fetch: fetchImpl,
      }),
    publicUrl: (session) => config.jellyfinPublicUrl ?? session.serverUrl,
    resolveServer: (input) => {
      if (config.jellyfinUrl) return { ok: true, url: config.jellyfinUrl }
      if (!input) return { ok: false, error: 'server_required' }
      const result = validateServerUrl(input, {
        allowPrivateNetwork: config.allowPrivateNetwork,
        requireHttps: config.target === 'vercel',
      })
      return result.ok ? result : { ok: false, error: `server_${result.error.replace(/-/g, '_')}` }
    },
    // One stable DeviceId per browser: Jellyfin revokes the previous token of a re-authenticating device,
    // which is exactly what we want when the same browser signs in again.
    deviceId: (c) => {
      let did = getCookie(c, COOKIE.device)
      if (!did || !/^[\w-]{16,64}$/.test(did)) {
        did = randomToken(16)
        setCookie(c, COOKIE.device, did, cookieOptions(c, DEVICE_COOKIE_MAX_AGE))
      }
      return `wtw-${did}`
    },
  }
}
