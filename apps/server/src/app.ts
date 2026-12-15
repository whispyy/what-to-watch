import { type AppConfig, capabilitiesFor } from '@wtw/core'
import { Hono } from 'hono'
import { secureHeaders } from 'hono/secure-headers'
import type { ServerConfig } from './config.ts'

/**
 * The runtime-agnostic HTTP app (Web-standard Request/Response).
 * Entry points: `node.ts` (Docker, also serves the SPA) and `vercel.ts` (Vercel Function). See ADR-001.
 */
export function createApp(config: ServerConfig) {
  const appConfig: AppConfig = {
    target: config.target,
    version: config.version,
    ...capabilitiesFor(config.target),
    lockedServer: config.jellyfinUrl ? { url: config.jellyfinUrl } : null,
  }

  const api = new Hono()
    .use('*', async (c, next) => {
      await next()
      c.header('Cache-Control', 'no-store')
    })
    .get('/health', (c) => c.json({ status: 'ok', version: config.version }))
    .get('/config', (c) => c.json(appConfig))
    // Must stay last. A sub-app's notFound() is ignored once mounted with route(), and this also
    // keeps unknown /api paths away from the SPA fallback in node.ts.
    .all('*', (c) => c.json({ error: 'not_found' }, 404))

  return new Hono()
    .use(
      '*',
      secureHeaders({
        // `no-referrer` (the default) makes YouTube embeds fail with error 153.
        referrerPolicy: 'strict-origin-when-cross-origin',
        // TLS is terminated by the reverse proxy; HSTS is its job, not ours.
        strictTransportSecurity: false,
      }),
    )
    .route('/api', api)
}

export type App = ReturnType<typeof createApp>
