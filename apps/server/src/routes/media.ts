import { IMAGE_KINDS, IMAGE_WIDTHS, type ImageKind, stripPlaylistApiKeys } from '@wtw/core'
import { Hono } from 'hono'
import type { AppEnv, Services } from '../services.ts'
import { randomToken } from '../session.ts'

/**
 * Media proxy for "proxy" mode (Docker, ADR-001 §3): images and video stream from Jellyfin through this server,
 * so the browser never needs a Jellyfin token or a route to the LAN. Disabled in direct mode (Vercel).
 */

const ID = /^[0-9a-fA-F-]{32,36}$/
/** Files Jellyfin's HLS controller serves under /videos/{id}/ (playlists, fMP4/TS segments) and transcoded MP4. */
const HLS_PATH =
  /\/hls\/([0-9a-fA-F-]{32,36})\/((?:master|main)\.m3u8|hls1\/[\w-]{1,32}\/-?\d{1,6}\.(?:mp4|m4s|ts|aac)|stream\.mp4)$/
const SUBTITLE_FILE = /^(\d{1,3})\.vtt$/
const PASSTHROUGH_HEADERS = [
  'content-type',
  'content-length',
  'content-range',
  'accept-ranges',
  'last-modified',
  'etag',
]

export function mediaRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  for (const path of ['/img/*', '/video/*', '/clip-stream/*', '/hls/*', '/subtitles/*']) {
    routes.use(path, async (c, next) => {
      if (services.config.target === 'vercel') return c.json({ error: 'direct_media_mode' }, 404)
      return next()
    })
  }

  routes.get('/img/:id/:kind', async (c) => {
    const id = c.req.param('id')
    const kind = c.req.param('kind') as ImageKind
    const width = Number(c.req.query('w'))
    const tag = c.req.query('tag')
    if (
      !ID.test(id) ||
      !IMAGE_KINDS.includes(kind) ||
      !(IMAGE_WIDTHS as readonly number[]).includes(width)
    ) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    if (tag !== undefined && !/^[\w-]{1,64}$/.test(tag))
      return c.json({ error: 'invalid_request' }, 400)
    const url = c.get('jellyfin').imageUrl(id, kind, { width, tag })
    const upstream = await services.fetch(url, { signal: AbortSignal.timeout(15_000) })
    if (!upstream.ok || !upstream.body) return c.body(null, upstream.status === 404 ? 404 : 502)
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'image/jpeg',
        // The tag changes whenever the artwork does, so tagged URLs are immutable.
        'Cache-Control': tag ? 'private, max-age=31536000, immutable' : 'private, max-age=3600',
      },
    })
  })

  routes.get('/video/:id', async (c) => {
    const id = c.req.param('id')
    if (!ID.test(id)) return c.json({ error: 'invalid_request' }, 400)
    const mediaSourceId = c.req.query('ms')
    if (mediaSourceId !== undefined && !ID.test(mediaSourceId))
      return c.json({ error: 'invalid_request' }, 400)
    const range = c.req.header('range')
    const query = mediaSourceId ? `static=true&mediaSourceId=${mediaSourceId}` : 'static=true'
    const upstream = await c.get('jellyfin').stream(`/Videos/${id}/stream?${query}`, {
      headers: range ? { Range: range } : {},
      signal: c.req.raw.signal,
    })
    if (!upstream.ok || !upstream.body) return c.body(null, upstream.status === 404 ? 404 : 502)
    const headers = new Headers({ 'Cache-Control': 'private, no-store' })
    for (const name of PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  })

  // Transcoded clip (Docker). Progressive MP4, no Range. Aborting the browser request aborts the upstream one,
  // so Jellyfin stops transcoding as soon as the user swipes away.
  routes.get('/clip-stream/:id', async (c) => {
    const id = c.req.param('id')
    const mediaSourceId = c.req.query('ms') ?? ''
    const startSeconds = Number(c.req.query('start'))
    const audio = c.req.query('audio')
    const audioStreamIndex = audio === undefined ? undefined : Number(audio)
    if (
      !ID.test(id) ||
      !ID.test(mediaSourceId) ||
      !Number.isFinite(startSeconds) ||
      startSeconds < 0 ||
      (audioStreamIndex !== undefined &&
        (!Number.isInteger(audioStreamIndex) || audioStreamIndex < 0 || audioStreamIndex > 999))
    ) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    const jellyfin = c.get('jellyfin')
    const session = c.get('session')
    const url = jellyfin.transcodedClipUrl(id, {
      mediaSourceId,
      startSeconds,
      deviceId: session.deviceId,
      playSessionId: randomToken(8),
      audioStreamIndex,
      copyVideo: c.req.query('copy') === '1',
    })
    const upstream = await jellyfin.stream(url.slice(jellyfin.baseUrl.length), {
      signal: c.req.raw.signal,
    })
    if (!upstream.ok || !upstream.body) return c.body(null, upstream.status === 404 ? 404 : 502)
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': upstream.headers.get('content-type') ?? 'video/mp4',
        'Cache-Control': 'private, no-store',
      },
    })
  })

  // In-app playback through our server (D53). The browser's URLs carry no token: we strip it from the query and from
  // every playlist, and authenticate upstream with the session's header instead. Aborting the browser request
  // aborts the upstream one; Jellyfin stops a transcode about a minute after the last segment request.
  routes.get('/hls/*', async (c) => {
    const match = HLS_PATH.exec(c.req.path)
    if (!match) return c.json({ error: 'invalid_request' }, 400)
    const [, id, file] = match as unknown as [string, string, string]
    const params = new URL(c.req.url).searchParams
    for (const key of [...params.keys()]) {
      if (/^api_?key$/i.test(key)) params.delete(key)
    }
    const range = c.req.header('range')
    const upstream = await c.get('jellyfin').stream(`/videos/${id}/${file}?${params}`, {
      headers: range ? { Range: range } : {},
      signal: c.req.raw.signal,
    })
    if (!upstream.ok || !upstream.body) return c.body(null, upstream.status === 404 ? 404 : 502)
    if (file.endsWith('.m3u8')) {
      return c.body(stripPlaylistApiKeys(await upstream.text()), 200, {
        'Content-Type': 'application/vnd.apple.mpegurl',
        'Cache-Control': 'private, no-store',
      })
    }
    const headers = new Headers({ 'Cache-Control': 'private, no-store' })
    for (const name of PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(name)
      if (value) headers.set(name, value)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  })

  routes.get('/subtitles/:id/:ms/:file', async (c) => {
    const { id, ms, file } = c.req.param()
    const index = SUBTITLE_FILE.exec(file)?.[1]
    if (!ID.test(id) || !/^[\w-]{1,64}$/.test(ms) || index === undefined) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    const jellyfin = c.get('jellyfin')
    const upstream = await jellyfin.stream(jellyfin.subtitlePath(id, ms, Number(index)), {
      signal: c.req.raw.signal,
    })
    if (!upstream.ok || !upstream.body) return c.body(null, upstream.status === 404 ? 404 : 502)
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/vtt; charset=utf-8',
        'Cache-Control': 'private, max-age=3600',
      },
    })
  })

  return routes
}
