import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** Files from `public/` worth having offline (the big PNG icons are only needed at install time). */
const PUBLIC_PRECACHE = [
  '/index.html',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
]

/** Chunks only useful online (the HLS engine for streaming): not worth downloading at install time. */
const ONLINE_ONLY = /^assets\/hls[.-]/

/**
 * Emits `sw.js` at build time from `pwa/sw.js`, injecting the hashed bundle files to precache and a version
 * derived from them, so every deploy installs a fresh shell and drops the previous one. No PWA dependency.
 */
export function serviceWorkerPlugin(): Plugin {
  return {
    name: 'wtw-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const assets = Object.keys(bundle)
        .filter(
          (file) => file.startsWith('assets/') && !file.endsWith('.map') && !ONLINE_ONLY.test(file),
        )
        .map((file) => `/${file}`)
      const precache = [...PUBLIC_PRECACHE, ...assets].sort()
      const version = createHash('sha256').update(precache.join('\n')).digest('hex').slice(0, 12)
      const template = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
      const source = template
        .replace("'__VERSION__'", JSON.stringify(version))
        .replace("['__PRECACHE__']", JSON.stringify(precache))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}
