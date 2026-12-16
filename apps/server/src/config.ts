import { type DeploymentTarget, validateServerUrl } from '@wtw/core'

declare const __WTW_VERSION__: string | undefined

export interface ServerConfig {
  target: DeploymentTarget
  version: string
  /** Normalised `JELLYFIN_URL`, or null when users pick their server at sign-in (D33). */
  jellyfinUrl: string | null
  /**
   * Browser-facing Jellyfin URL (deep links, direct media mode). Defaults to the server URL. Useful when the app
   * reaches Jellyfin on the LAN (`http://192.168.1.20:8096`) but phones should open `https://jellyfin.example.com`.
   */
  jellyfinPublicUrl: string | null
  /** Whether user-entered server URLs may point at private/LAN addresses (SSRF guard). */
  allowPrivateNetwork: boolean
  port: number
  /** Folder holding the built SPA (Docker). Null = auto-detect next to the sources in dev. */
  staticDir: string | null
  /** Key material for the session cookie encryption. */
  sessionSecret: string
  /** True when no SESSION_SECRET was configured and a random one is used: sessions end on restart. */
  sessionSecretEphemeral: boolean
  /** Trakt API client ID (D58). Null = "fans also liked" is off. */
  traktClientId: string | null
  /** Trakt API base URL (overridable for the mock). */
  traktApiUrl: string
}

type Env = Record<string, string | undefined>

const MIN_SECRET_LENGTH = 32

/** Reads and validates configuration from environment variables. Throws on invalid values so a bad deploy fails at boot. */
export function readConfig(env: Env, target: DeploymentTarget): ServerConfig {
  const allowPrivateNetwork = parseBoolean(env.ALLOW_PRIVATE_NETWORK, target !== 'vercel')
  const version =
    env.APP_VERSION || (typeof __WTW_VERSION__ === 'string' ? __WTW_VERSION__ : '0.0.0-dev')

  const jellyfinUrl = operatorUrl(env.JELLYFIN_URL, 'JELLYFIN_URL', target)
  const jellyfinPublicUrl = operatorUrl(env.JELLYFIN_PUBLIC_URL, 'JELLYFIN_PUBLIC_URL', target)

  const port = Number(env.PORT ?? 8097)
  if (!Number.isInteger(port) || port <= 0 || port > 65535)
    throw new Error(`Invalid PORT: ${env.PORT}`)

  let sessionSecret = env.SESSION_SECRET ?? ''
  let sessionSecretEphemeral = false
  if (sessionSecret && sessionSecret.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET must be at least ${MIN_SECRET_LENGTH} characters`)
  }
  if (!sessionSecret) {
    // Serverless instances don't share memory: a per-instance random key would log users out at random.
    if (target === 'vercel') throw new Error('SESSION_SECRET is required on Vercel')
    sessionSecret = randomSecret()
    sessionSecretEphemeral = true
  }

  return {
    target,
    version,
    jellyfinUrl,
    jellyfinPublicUrl,
    allowPrivateNetwork,
    port,
    staticDir: env.STATIC_DIR || null,
    sessionSecret,
    sessionSecretEphemeral,
    traktClientId: traktClientId(env.TRAKT_CLIENT_ID),
    traktApiUrl: (env.TRAKT_API_URL || 'https://api.trakt.tv').replace(/\/+$/, ''),
  }
}

function traktClientId(value: string | undefined): string | null {
  if (!value) return null
  if (!/^[\w-]{3,128}$/.test(value)) throw new Error('Invalid TRAKT_CLIENT_ID')
  return value
}

/** URLs chosen by the operator: private addresses are fine; Vercel still needs https. */
function operatorUrl(
  value: string | undefined,
  name: string,
  target: DeploymentTarget,
): string | null {
  if (!value) return null
  const result = validateServerUrl(value, {
    allowPrivateNetwork: true,
    requireHttps: target === 'vercel',
  })
  if (!result.ok) throw new Error(`Invalid ${name} (${result.error}): ${value}`)
  return result.url
}

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  if (/^(1|true|yes|on)$/i.test(value)) return true
  if (/^(0|false|no|off)$/i.test(value)) return false
  throw new Error(`Expected a boolean, got "${value}"`)
}
