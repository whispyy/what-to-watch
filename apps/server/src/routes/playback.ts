import {
  buildDeviceProfile,
  MAX_BITRATE_AUTO,
  type PlaybackRequest,
  type PlaybackSession,
  type PlayTarget,
  parseCapabilities,
  parsePlaybackReport,
  proxiedTranscodePath,
  type SessionUrls,
  toPlaybackSession,
  toPlayTarget,
  toProgressInfo,
} from '@wtw/core'
import { type Context, Hono } from 'hono'
import type { AppEnv, Services } from '../services.ts'

/**
 * In-app playback (D51–D54): resolve what "Play" means, ask Jellyfin how to play it on this device, and relay
 * progress reports so resume points and "watched" marks land in Jellyfin. Works on both targets; only the media
 * URLs differ (through our server on Docker, straight to Jellyfin on Vercel, ADR-001).
 */

const ITEM_ID = /^[0-9a-fA-F-]{32,36}$/
const SOURCE_ID = /^[\w-]{1,64}$/
const REPORT_EVENTS = ['start', 'progress', 'stopped'] as const

function isIndex(value: unknown, min: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) < 1000
}

function parsePlaybackRequest(input: unknown): PlaybackRequest | null {
  if (typeof input !== 'object' || input === null) return null
  const body = input as Record<string, unknown>
  const capabilities = parseCapabilities(body.capabilities)
  if (!capabilities) return null
  const request: PlaybackRequest = { capabilities }
  if (body.maxBitrate !== undefined) {
    if (typeof body.maxBitrate !== 'number' || !Number.isFinite(body.maxBitrate)) return null
    request.maxBitrate = body.maxBitrate
  }
  if (body.mediaSourceId !== undefined) {
    if (typeof body.mediaSourceId !== 'string' || !SOURCE_ID.test(body.mediaSourceId)) return null
    request.mediaSourceId = body.mediaSourceId
  }
  if (body.audioStreamIndex !== undefined) {
    if (!isIndex(body.audioStreamIndex, 0)) return null
    request.audioStreamIndex = body.audioStreamIndex
  }
  if (body.subtitleStreamIndex !== undefined) {
    if (!isIndex(body.subtitleStreamIndex, -1)) return null
    request.subtitleStreamIndex = body.subtitleStreamIndex
  }
  if (body.allowDirectPlay !== undefined) {
    if (typeof body.allowDirectPlay !== 'boolean') return null
    request.allowDirectPlay = body.allowDirectPlay
  }
  return request
}

export function playbackRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  /** Media URLs for this deployment: our proxy (Docker) or Jellyfin itself with the user's token (Vercel). */
  function sessionUrls(c: Context<AppEnv>, itemId: string): SessionUrls {
    const session = c.get('session')
    if (services.config.target !== 'vercel') {
      return {
        file: (ms) => `/api/video/${itemId}?ms=${encodeURIComponent(ms)}`,
        transcode: (url) => proxiedTranscodePath(url) ?? '',
        subtitle: (ms, index) => `/api/subtitles/${itemId}/${encodeURIComponent(ms)}/${index}.vtt`,
      }
    }
    const direct = services.client(
      services.publicUrl(session),
      session.deviceId,
      session.deviceName,
    )
    const apiKey = new URLSearchParams({ ApiKey: session.token }).toString()
    return {
      file: (ms) => direct.videoStreamUrl(itemId, session.token, ms),
      // TranscodingUrl already carries the user's token (ApiKey) in direct mode.
      transcode: (url) => (url.startsWith('/') ? `${direct.baseUrl}${url}` : ''),
      subtitle: (ms, index) =>
        `${direct.baseUrl}${direct.subtitlePath(itemId, ms, index)}?${apiKey}`,
    }
  }

  // Movie → itself. Series → the next episode (in progress first), or S01E01 for a new or finished series.
  routes.get('/play/:id', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_request' }, 400)
    const { userId } = c.get('session')
    const jellyfin = c.get('jellyfin')
    const dto = await jellyfin.item(userId, id)
    let target: PlayTarget | null = null
    if (dto.Type === 'Series') {
      const next = (await jellyfin.nextUp(userId, id)) ?? (await jellyfin.firstEpisode(userId, id))
      // NextUp and Episodes may omit user data fields; the item endpoint has them all.
      if (next?.Id) target = toPlayTarget(await jellyfin.item(userId, next.Id))
    } else {
      target = toPlayTarget(dto)
    }
    if (!target) return c.json({ error: 'not_found' }, 404)
    return c.json(target)
  })

  routes.get('/play/:id/next', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_request' }, 400)
    const { userId } = c.get('session')
    const jellyfin = c.get('jellyfin')
    const episode = await jellyfin.item(userId, id)
    if (episode.Type !== 'Episode' || !episode.SeriesId) return c.json({ error: 'not_found' }, 404)
    const next = await jellyfin.episodeAfter(userId, episode.SeriesId, id)
    const target = next?.Id ? toPlayTarget(await jellyfin.item(userId, next.Id)) : null
    if (!target) return c.json({ error: 'not_found' }, 404)
    return c.json(target)
  })

  routes.post('/play/:id/session', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_request' }, 400)
    const request = parsePlaybackRequest(await c.req.json().catch(() => null))
    if (!request) return c.json({ error: 'invalid_request' }, 400)
    const session = c.get('session')
    const maxBitrate = request.maxBitrate ?? MAX_BITRATE_AUTO
    const allowDirectPlay = request.allowDirectPlay ?? true
    const info = await c.get('jellyfin').playbackInfo(id, {
      UserId: session.userId,
      MaxStreamingBitrate: maxBitrate,
      MediaSourceId: request.mediaSourceId,
      AudioStreamIndex: request.audioStreamIndex,
      SubtitleStreamIndex: request.subtitleStreamIndex,
      DeviceProfile: buildDeviceProfile(request.capabilities, maxBitrate),
      EnableDirectPlay: allowDirectPlay,
      EnableDirectStream: allowDirectPlay,
      EnableTranscoding: true,
      AllowVideoStreamCopy: true,
      AllowAudioStreamCopy: true,
      AutoOpenLiveStream: false,
    })
    const result = toPlaybackSession(id, info, sessionUrls(c, id), request)
    if (!result.ok)
      return c.json({ error: result.error }, result.error === 'playback_not_allowed' ? 403 : 422)
    if (!result.session.stream.url) return c.json({ error: 'no_compatible_stream' }, 422)
    return c.json<PlaybackSession>(result.session)
  })

  for (const event of REPORT_EVENTS) {
    routes.post(`/playback/${event}`, async (c) => {
      const report = parsePlaybackReport(await c.req.json().catch(() => null))
      if (!report) return c.json({ error: 'invalid_request' }, 400)
      await c.get('jellyfin').reportPlayback(event, toProgressInfo(report))
      return c.body(null, 204)
    })
  }

  routes.put('/items/:id/played', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_request' }, 400)
    const body: unknown = await c.req.json().catch(() => null)
    const value = (body as { value?: unknown } | null)?.value
    if (typeof value !== 'boolean') return c.json({ error: 'invalid_request' }, 400)
    await c.get('jellyfin').setPlayed(c.get('session').userId, id, value)
    return c.body(null, 204)
  })

  return routes
}
