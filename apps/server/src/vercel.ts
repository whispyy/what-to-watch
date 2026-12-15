import { getRequestListener } from '@hono/node-server'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'

/**
 * Vercel Function entry (Node.js runtime). `scripts/build-vercel.mjs` places the bundled file into
 * `.vercel/output/functions/api.func` (Build Output API v3). The SPA itself is served by Vercel's CDN.
 */
const app = createApp(readConfig(process.env, 'vercel'))

export default getRequestListener(app.fetch)
