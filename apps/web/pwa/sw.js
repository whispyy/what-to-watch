// Service worker for the installed app (Phase 2). Generated at build time by apps/web/pwa/plugin.ts, which fills
// in VERSION and PRECACHE. Plain JS on purpose: no dependency, no build step of its own.
//
// Strategy:
//   navigations    → network first (3 s), cached app shell when offline
//   /assets/*      → cache first (hashed, immutable)
//   /api/img/*     → stale-while-revalidate, capped
//   everything else (API JSON, session, video, YouTube, direct Jellyfin media) → never touched

const VERSION = '__VERSION__'
const PRECACHE = ['__PRECACHE__']
const SHELL_CACHE = `wtw-shell-${VERSION}`
const IMAGE_CACHE = 'wtw-images-v1'
const IMAGE_LIMIT = 400
const NAVIGATION_TIMEOUT_MS = 3000

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('wtw-shell-') && key !== SHELL_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstShell(request))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request))
  } else if (url.pathname.startsWith('/api/img/')) {
    event.respondWith(staleWhileRevalidate(request, event))
  }
})

async function networkFirstShell(request) {
  try {
    return await Promise.race([
      fetch(request),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), NAVIGATION_TIMEOUT_MS),
      ),
    ])
  } catch {
    const shell = await caches.open(SHELL_CACHE)
    return (await shell.match('/index.html')) ?? Response.error()
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) cache.put(request, response.clone())
  return response
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(IMAGE_CACHE)
  const cached = await cache.match(request)
  const refresh = fetch(request)
    .then(async (response) => {
      if (response.ok) {
        await cache.put(request, response.clone())
        await trim(cache)
      }
      return response
    })
    .catch(() => cached ?? Response.error())
  if (cached) {
    event.waitUntil(refresh)
    return cached
  }
  return refresh
}

/** Keeps the image cache bounded: entries come back in insertion order, so the oldest go first. */
async function trim(cache) {
  const keys = await cache.keys()
  await Promise.all(
    keys.slice(0, Math.max(0, keys.length - IMAGE_LIMIT)).map((key) => cache.delete(key)),
  )
}
