import { type AppConfig, capabilitiesFor, JellyfinError } from '@wtw/core'
import { Hono } from 'hono'
import { deleteCookie } from 'hono/cookie'
import { createMiddleware } from 'hono/factory'
import { secureHeaders } from 'hono/secure-headers'
import type { ServerConfig } from './config.ts'
import { COOKIE, csrfGuard, jellyfinErrorResponse } from './http.ts'
import { authRoutes, readSession } from './routes/auth.ts'
import { libraryRoutes } from './routes/library.ts'
import { mediaRoutes } from './routes/media.ts'
import { nightRoutes } from './routes/night.ts'
import { playbackRoutes } from './routes/playback.ts'
import { relatedRoutes } from './routes/related.ts'
import { type AppDeps, type AppEnv, createServices } from './services.ts'

const AUTHED_PATHS = [
  '/library',
  '/items/*',
  '/prefs',
  '/prefs/*',
  '/img/*',
  '/video/*',
  '/clip-stream/*',
  '/hls/*',
  '/subtitles/*',
  '/play/*',
  '/playback/*',
  '/related/*',
  '/night',
  '/night/*',
] as const

/**
 * The runtime-agnostic HTTP app (Web-standard Request/Response).
 * Entry points: `node.ts` (Docker, also serves the SPA) and `vercel.ts` (Vercel Function). See ADR-001.
 */
export function createApp(config: ServerConfig, deps: AppDeps = {}) {
  const services = createServices(config, deps)
  const capabilities = capabilitiesFor(config.target)
  const appConfig: AppConfig = {
    target: config.target,
    version: config.version,
    mediaMode: capabilities.mediaMode,
    features: { ...capabilities.features, related: config.traktClientId !== null },
    lockedServer: config.jellyfinUrl
      ? { url: config.jellyfinPublicUrl ?? config.jellyfinUrl }
      : null,
  }

  const api = new Hono<AppEnv>()
    .use('*', async (c, next) => {
      await next()
      if (!c.res.headers.has('Cache-Control')) c.header('Cache-Control', 'no-store')
    })
    .use('*', csrfGuard)
    .get('/health', (c) => c.json({ status: 'ok', version: config.version }))
    .get('/config', (c) => c.json(appConfig))
    .route('/auth', authRoutes(services))

  // These need a signed-in user: the Jellyfin client is built from the sealed session. Scoped to explicit paths
  // (not `*`) so unknown routes still answer 404.
  const requireSession = createMiddleware<AppEnv>(async (c, next) => {
    const session = await readSession(services, c)
    if (!session) return c.json({ error: 'unauthenticated' }, 401)
    c.set('session', session)
    c.set(
      'jellyfin',
      services.client(session.serverUrl, session.deviceId, session.deviceName, session.token),
    )
    return next()
  })
  for (const path of AUTHED_PATHS) api.use(path, requireSession)
  api.route('/', libraryRoutes(services))
  api.route('/', mediaRoutes(services))
  api.route('/', playbackRoutes(services))
  api.route('/', relatedRoutes(services))
  api.route('/', nightRoutes(services))

  // Must stay last. A sub-app's notFound() is ignored once mounted with route(), and this also
  // keeps unknown /api paths away from the SPA fallback in node.ts.
  api.all('*', (c) => c.json({ error: 'not_found' }, 404))

  api.onError((error, c) => {
    if (error instanceof JellyfinError) {
      // A revoked or expired Jellyfin token: drop our session so the SPA shows the sign-in screen.
      if (error.code === 'unauthorized' && c.req.path !== '/api/auth/login')
        deleteCookie(c, COOKIE.session, { path: '/' })
      return jellyfinErrorResponse(c, error)
    }
    console.error('[what-to-watch] unhandled error', error)
    return c.json({ error: 'internal' }, 500)
  })

  if (config.sessionSecretEphemeral) {
    console.warn(
      '[what-to-watch] SESSION_SECRET not set: using a random key, users will be signed out on restart.',
    )
  }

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
