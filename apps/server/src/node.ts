import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { buildContentSecurityPolicy, capabilitiesFor } from '@wtw/core'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'

/** Node entry point: the Docker image and local dev. Serves the API and, when built, the SPA. */

const target = process.env.NODE_ENV === 'production' ? 'docker' : 'dev'
const config = readConfig(process.env, target)
const app = createApp(config)
const contentSecurityPolicy = buildContentSecurityPolicy({
  mediaMode: capabilitiesFor(config.target).mediaMode,
  jellyfinPublicUrl: config.jellyfinPublicUrl ?? config.jellyfinUrl,
})

const staticDir = config.staticDir ?? fileURLToPath(new URL('../../web/dist', import.meta.url))
const indexPath = resolve(staticDir, 'index.html')

if (existsSync(indexPath)) {
  const indexHtml = await readFile(indexPath, 'utf8')
  // CSP on the app document and its files (D47). The API answers JSON and does not need it.
  app.use('*', async (c, next) => {
    await next()
    if (!c.req.path.startsWith('/api/')) c.header('Content-Security-Policy', contentSecurityPolicy)
  })
  // The service worker must be revalidated on every load, or users would keep an old version for a day.
  app.use('/sw.js', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-cache')
  })
  app.use('/assets/*', async (c, next) => {
    await next()
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=31536000, immutable')
  })
  app.use('*', serveStatic({ root: relative(process.cwd(), staticDir) }))
  // SPA fallback: any other GET renders the app shell, except unknown API routes.
  app.get('*', (c) =>
    c.req.path.startsWith('/api/') ? c.json({ error: 'not_found' }, 404) : c.html(indexHtml),
  )
} else if (target === 'docker') {
  console.warn(`[what-to-watch] No SPA build found at ${staticDir}; serving the API only.`)
}

const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) => {
  console.log(
    `[what-to-watch] ${config.version} (${config.target}) listening on http://localhost:${info.port}`,
  )
})

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0))
  })
}
