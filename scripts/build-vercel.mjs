// Assembles `.vercel/output` (Vercel Build Output API v3) from the regular builds:
//   apps/web/dist     → static/              (served by Vercel's CDN)
//   apps/server/dist  → functions/api.func/  (one Node.js function handling /api/*)
// Run via `npm run build:vercel` (vercel.json's buildCommand). See docs/architecture/001-deployment-targets.md.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
// Same CSP builder as the Node server (TypeScript source, loaded through Node's type stripping).
import { buildContentSecurityPolicy } from '../packages/core/src/csp.ts'

const OUT = '.vercel/output'
const FN = `${OUT}/functions/api.func`

for (const required of ['apps/web/dist/index.html', 'apps/server/dist/vercel.mjs']) {
  if (!existsSync(required)) throw new Error(`Missing ${required}. Run "npm run build" first.`)
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(`${OUT}/static`, { recursive: true })
mkdirSync(FN, { recursive: true })

cpSync('apps/web/dist', `${OUT}/static`, { recursive: true })
cpSync('apps/server/dist', FN, { recursive: true })

writeFileSync(`${FN}/package.json`, `${JSON.stringify({ type: 'module' }, null, 2)}\n`)
writeFileSync(
  `${FN}/.vc-config.json`,
  `${JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: 'vercel.mjs',
      launcherType: 'Nodejs',
      // Hand the raw Node request to Hono's request listener (no body pre-parsing by Vercel helpers).
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
    },
    null,
    2,
  )}\n`,
)

// Vercel always runs in direct media mode; the Jellyfin origin comes from the build environment (D47).
const contentSecurityPolicy = buildContentSecurityPolicy({
  mediaMode: 'direct',
  jellyfinPublicUrl: process.env.JELLYFIN_PUBLIC_URL || process.env.JELLYFIN_URL || null,
})

const securityHeaders = {
  'content-security-policy': contentSecurityPolicy,
  'referrer-policy': 'strict-origin-when-cross-origin', // not no-referrer: YouTube embeds need it
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
}

writeFileSync(
  `${OUT}/config.json`,
  `${JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/(.*)$', headers: securityHeaders, continue: true },
        {
          src: '^/assets/(.*)$',
          headers: { 'cache-control': 'public, max-age=31536000, immutable' },
          continue: true,
        },
        // The service worker must be revalidated on every load (see apps/web/pwa/sw.js).
        { src: '^/sw\\.js$', headers: { 'cache-control': 'no-cache' }, continue: true },
        { src: '^/api(?:/.*)?$', dest: '/api' },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index.html' }, // SPA fallback
      ],
    },
    null,
    2,
  )}\n`,
)

console.log(`[build-vercel] wrote ${OUT}`)
