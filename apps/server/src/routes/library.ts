import {
  audioTrackFor,
  CLIP_DURATION_SECONDS,
  type ClipInfo,
  clipStartSeconds,
  decodePrefs,
  encodePrefs,
  isBrowserPlayable,
  isLanguage,
  mapLibraryItem,
  mapPeople,
  PREFS_CLIENT,
  PREFS_ID,
  parseLocale,
  proxiedTranscodePath,
  setLiked,
  toggleNotInterested,
  trailerNameLanguage,
} from '@wtw/core'
import { Hono } from 'hono'
import type { AppEnv, Services } from '../services.ts'
import { randomToken } from '../session.ts'

/** Library, title details, local trailers and per-user preferences. All require a session (see app.ts). */

const PAGE_LIMIT = 500
const ITEM_ID = /^[0-9a-fA-F-]{32,36}$/

export function libraryRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  routes.get('/library', async (c) => {
    const start = Math.max(0, Number(c.req.query('start') ?? 0) || 0)
    const limit = Math.min(
      PAGE_LIMIT,
      Math.max(1, Number(c.req.query('limit') ?? PAGE_LIMIT) || PAGE_LIMIT),
    )
    const session = c.get('session')
    const page = await c.get('jellyfin').libraryPage(session.userId, start, limit)
    return c.json({
      items: page.Items.map(mapLibraryItem).filter((item) => item !== null),
      total: page.TotalRecordCount,
      startIndex: page.StartIndex,
    })
  })

  routes.get('/items/:id', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const dto = await c.get('jellyfin').item(c.get('session').userId, id)
    const item = mapLibraryItem(dto)
    if (!item) return c.json({ error: 'not_found' }, 404)
    return c.json({ item, cast: mapPeople(dto.People ?? []) })
  })

  routes.get('/items/:id/local-trailer', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const session = c.get('session')
    const jellyfin = c.get('jellyfin')
    const trailers = await jellyfin.localTrailers(session.userId, id)
    let trailer = trailers[0]
    // Several local trailers (e.g. "Trailer" and "Bande-annonce VF"): the one in the app's language (D62).
    const locale = parseLocale(c.req.query('lang'))
    if (locale && trailers.length > 1) {
      const withSources = new Map(
        (
          await jellyfin.mediaInfoMany(
            session.userId,
            trailers.map((t) => t.Id),
          )
        ).map((dto) => [dto.Id, dto]),
      )
      trailer =
        trailers.find((candidate) => {
          const source = withSources.get(candidate.Id)?.MediaSources?.[0]
          const track = source ? audioTrackFor(source, locale) : null
          return track?.isDefault || isLanguage(trailerNameLanguage(candidate.Name), locale)
        }) ?? trailer
    }
    if (!trailer?.Id) return c.json({ error: 'not_found' }, 404)
    if (services.config.target !== 'vercel') return c.json({ url: `/api/video/${trailer.Id}` })
    // Direct media mode (ADR-001 §3): the browser streams from Jellyfin with the user's token.
    const direct = services.client(
      services.publicUrl(session),
      session.deviceId,
      session.deviceName,
    )
    return c.json({ url: direct.videoStreamUrl(trailer.Id, session.token) })
  })

  // Teaser clip from the media itself (D6, D19): direct stream + seek when the browser can play the file,
  // otherwise a short Jellyfin transcode starting at the spoiler-safe point. Series use S01E01.
  // `hls=1` (Safari, iOS) gets the transcode as HLS: they refuse a progressive stream without byte ranges (D64).
  routes.get('/items/:id/clip', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const session = c.get('session')
    const jellyfin = c.get('jellyfin')
    const item = await jellyfin.mediaInfo(session.userId, id)
    if (!item) return c.json({ error: 'not_found' }, 404)
    const target =
      item.Type === 'Series'
        ? await jellyfin.firstEpisode(session.userId, id)
        : item.Type === 'Movie'
          ? item
          : null
    const source = target?.MediaSources?.[0]
    const runtimeTicks = source?.RunTimeTicks ?? target?.RunTimeTicks
    if (!target?.Id || !source?.Id || !runtimeTicks) return c.json({ error: 'not_found' }, 404)

    const startSeconds = clipStartSeconds(runtimeTicks / 10_000_000)
    const direct = services.config.target === 'vercel'
    // An audio track in the app's language that the browser wouldn't play by default: Jellyfin delivers it (D62).
    const locale = parseLocale(c.req.query('lang'))
    const track = locale ? audioTrackFor(source, locale) : null
    const audioStreamIndex = track && !track.isDefault ? track.index : undefined
    const videoPlayable = isBrowserPlayable(source)
    const browserPlayable = videoPlayable && audioStreamIndex === undefined
    const wantsHls = c.req.query('hls') === '1'
    if (!browserPlayable && source.SupportsTranscoding === false)
      return c.json({ error: 'not_found' }, 404)
    const publicClient = services.client(
      services.publicUrl(session),
      session.deviceId,
      session.deviceName,
    )

    let url: string
    if (browserPlayable) {
      url = direct
        ? publicClient.videoStreamUrl(target.Id, session.token, source.Id)
        : `/api/video/${target.Id}?ms=${source.Id}`
    } else if (wantsHls) {
      const options = {
        mediaSourceId: source.Id,
        startSeconds,
        deviceId: session.deviceId,
        playSessionId: randomToken(8),
        audioStreamIndex,
        copyVideo: videoPlayable && audioStreamIndex !== undefined,
      }
      const jellyfinPath = jellyfin.hlsClipUrl(target.Id, options).slice(jellyfin.baseUrl.length)
      const proxied = direct ? null : proxiedTranscodePath(jellyfinPath)
      if (!direct && !proxied) return c.json({ error: 'not_found' }, 404)
      url = proxied ?? publicClient.hlsClipUrl(target.Id, { ...options, apiKey: session.token })
    } else {
      const copyVideo = videoPlayable && audioStreamIndex !== undefined
      if (direct) {
        url = publicClient.transcodedClipUrl(target.Id, {
          mediaSourceId: source.Id,
          startSeconds,
          deviceId: session.deviceId,
          playSessionId: randomToken(8),
          apiKey: session.token,
          audioStreamIndex,
          copyVideo,
        })
      } else {
        const query = new URLSearchParams({ ms: source.Id, start: String(startSeconds) })
        if (audioStreamIndex !== undefined) query.set('audio', String(audioStreamIndex))
        if (copyVideo) query.set('copy', '1')
        url = `/api/clip-stream/${target.Id}?${query}`
      }
    }
    return c.json<ClipInfo>({
      url,
      startSeconds,
      durationSeconds: CLIP_DURATION_SECONDS,
      mode: browserPlayable ? 'direct' : wantsHls ? 'hls' : 'transcode',
    })
  })

  routes.get('/prefs', async (c) => {
    const dto = await c
      .get('jellyfin')
      .getPreferences(c.get('session').userId, PREFS_ID, PREFS_CLIENT)
    return c.json(decodePrefs(dto.CustomPrefs))
  })

  routes.put('/prefs/not-interested/:id', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const body: unknown = await c.req.json().catch(() => null)
    const value = (body as { value?: unknown } | null)?.value
    if (typeof value !== 'boolean') return c.json({ error: 'invalid_request' }, 400)
    const jellyfin = c.get('jellyfin')
    const userId = c.get('session').userId
    const dto = await jellyfin.getPreferences(userId, PREFS_ID, PREFS_CLIENT)
    const next = toggleNotInterested(decodePrefs(dto.CustomPrefs), id, value)
    await jellyfin.setPreferences(userId, PREFS_ID, PREFS_CLIENT, {
      ...dto,
      Client: PREFS_CLIENT,
      CustomPrefs: encodePrefs(next, dto.CustomPrefs ?? {}),
    })
    return c.json(next)
  })

  // Onboarding picks (D61): titles the user enjoyed elsewhere. Replaces the whole list.
  routes.put('/prefs/liked', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const ids = (body as { ids?: unknown } | null)?.ids
    if (
      !Array.isArray(ids) ||
      ids.length > 50 ||
      !ids.every((id) => typeof id === 'string' && ITEM_ID.test(id))
    ) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    const jellyfin = c.get('jellyfin')
    const userId = c.get('session').userId
    const dto = await jellyfin.getPreferences(userId, PREFS_ID, PREFS_CLIENT)
    const next = setLiked(decodePrefs(dto.CustomPrefs), ids)
    await jellyfin.setPreferences(userId, PREFS_ID, PREFS_CLIENT, {
      ...dto,
      Client: PREFS_CLIENT,
      CustomPrefs: encodePrefs(next, dto.CustomPrefs ?? {}),
    })
    return c.json(next)
  })

  return routes
}
