import { type DeploymentTarget, validateServerUrl } from '@wtw/core'

declare const __WTW_VERSION__: string | undefined

export interface ServerConfig {
  target: DeploymentTarget
  version: string
  /** Normalised `JELLYFIN_URL`, or null when users pick their server at sign-in (D33). */
  jellyfinUrl: string | null
  /** Whether user-entered server URLs may point at private/LAN addresses (SSRF guard). */
  allowPrivateNetwork: boolean
  port: number
  /** Folder holding the built SPA (Docker). Null = auto-detect next to the sources in dev. */
  staticDir: string | null
}

type Env = Record<string, string | undefined>

/** Reads and validates configuration from environment variables. Throws on invalid values so a bad deploy fails at boot. */
export function readConfig(env: Env, target: DeploymentTarget): ServerConfig {
  const allowPrivateNetwork = parseBoolean(env.ALLOW_PRIVATE_NETWORK, target !== 'vercel')
  const version =
    env.APP_VERSION || (typeof __WTW_VERSION__ === 'string' ? __WTW_VERSION__ : '0.0.0-dev')

  let jellyfinUrl: string | null = null
  if (env.JELLYFIN_URL) {
    // The operator chose this URL explicitly, so private addresses are fine; Vercel still needs https.
    const result = validateServerUrl(env.JELLYFIN_URL, {
      allowPrivateNetwork: true,
      requireHttps: target === 'vercel',
    })
    if (!result.ok) throw new Error(`Invalid JELLYFIN_URL (${result.error}): ${env.JELLYFIN_URL}`)
    jellyfinUrl = result.url
  }

  const port = Number(env.PORT ?? 8097)
  if (!Number.isInteger(port) || port <= 0 || port > 65535)
    throw new Error(`Invalid PORT: ${env.PORT}`)

  return {
    target,
    version,
    jellyfinUrl,
    allowPrivateNetwork,
    port,
    staticDir: env.STATIC_DIR || null,
  }
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  if (/^(1|true|yes|on)$/i.test(value)) return true
  if (/^(0|false|no|off)$/i.test(value)) return false
  throw new Error(`Expected a boolean, got "${value}"`)
}
