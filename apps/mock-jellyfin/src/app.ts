import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AuthenticationResult,
  applyPlayState,
  type BaseItemDto,
  type DeviceProfile,
  type DisplayPreferencesDto,
  type MediaStream,
  type PlaybackInfoDto,
  type PlaybackProgressInfo,
  ticksToSeconds,
} from '@wtw/core'
import { type Context, Hono } from 'hono'
import {
  buildItems,
  episodesOf,
  findEpisode,
  findFixture,
  idFor,
  isPlayableId,
  type PlayState,
  personName,
  playableSource,
  SERVER_ID,
  USERS,
} from './fixtures.ts'
import { backdropSvg, personSvg, posterSvg } from './svg.ts'

/**
 * A fake Jellyfin 10.11 server implementing exactly the endpoints what-to-watch calls.
 * Behaves like the real one where it matters: MediaBrowser header parsing, token auth, 3-strike lockout,
 * Quick Connect, per-client DisplayPreferences, anonymous images, Range-aware video streams.
 */

export interface MockJellyfinOptions {
  now?: () => number
  /** Quick Connect requests are auto-approved (for `alice`) after this many polls. */
  quickConnectApproveAfter?: number
  /** Reported server version (to test the minimum-version check). */
  version?: string
  /** Bytes served for every video stream. Defaults to 4 KB of fake data (players will fail and fall back). */
  videoBytes?: Uint8Array<ArrayBuffer>
  /**
   * Folder with a real fMP4 HLS rendition (`main.m3u8`, its init segment and media segments), served for every
   * transcode so in-app playback actually plays. Without it, playlists point at fake segments.
   */
  hlsDir?: string
}

export interface PlaybackReportRecord {
  event: 'start' | 'progress' | 'stopped'
  userId: string
  body: PlaybackProgressInfo
}

const LOCKOUT_AFTER = 3
/** One fictional title has (fake-bytes) local trailers, in English and in French, to exercise the local-trailer path. */
const LOCAL_TRAILER_TITLE = 'Glass Horizon'
const LOCAL_TRAILER_ID = idFor('trailer:Glass Horizon')
const LOCAL_TRAILER_FR_ID = idFor('trailer:Glass Horizon:fr')

function localTrailerDtos(): BaseItemDto[] {
  const trailer = (id: string, name: string, language: string): BaseItemDto => ({
    Id: id,
    Name: name,
    Type: 'Trailer',
    MediaSources: [
      {
        Id: id,
        Container: 'mov,mp4,m4a,3gp,3g2,mj2',
        Protocol: 'File',
        MediaStreams: [
          { Type: 'Video', Codec: 'h264', Index: 0 },
          { Type: 'Audio', Codec: 'aac', Language: language, IsDefault: true, Index: 1 },
        ],
      },
    ],
  })
  return [
    trailer(LOCAL_TRAILER_ID, `${LOCAL_TRAILER_TITLE} (Trailer)`, 'eng'),
    trailer(LOCAL_TRAILER_FR_ID, `${LOCAL_TRAILER_TITLE} (Bande-annonce VF)`, 'fre'),
  ]
}
const FAKE_VIDEO = new Uint8Array(4096).map((_, i) => i % 256)

export function createMockJellyfin(options: MockJellyfinOptions = {}) {
  const now = options.now ?? Date.now
  const approveAfter = options.quickConnectApproveAfter ?? 2
  const tokens = new Map<string, { userId: string; deviceId: string }>()
  const failures = new Map<string, number>()
  const prefs = new Map<string, DisplayPreferencesDto>()
  const quickConnect = new Map<string, { code: string; polls: number; approved: boolean }>()
  const transcodeRequests: string[] = []
  const playbackInfoRequests: Array<{ itemId: string; body: PlaybackInfoDto }> = []
  const hlsRequests: Array<{ url: string; authorization: string | undefined }> = []
  const reports: PlaybackReportRecord[] = []
  /** userId → itemId → state written by playback reports. */
  const playStates = new Map<string, Map<string, PlayState>>()
  const video = options.videoBytes ?? FAKE_VIDEO
  const hls = options.hlsDir ? loadHlsRendition(options.hlsDir) : null

  const app = new Hono()

  function parseAuth(c: Context): Record<string, string> | null {
    const header = c.req.header('Authorization')
    if (!header?.startsWith('MediaBrowser ')) return null
    const fields: Record<string, string> = {}
    for (const match of header.matchAll(/(\w+)="([^"]*)"/g)) {
      fields[match[1] as string] = decodeURIComponent(match[2] as string)
    }
    return fields
  }

  /** Every request from a client must identify itself (Jellyfin rejects incomplete headers). */
  function requireClient(c: Context): Record<string, string> | Response {
    const fields = parseAuth(c)
    if (!fields?.Client || !fields.Device || !fields.DeviceId || !fields.Version) {
      return c.text('Invalid authorization header', 400)
    }
    return fields
  }

  function requireUser(
    c: Context,
  ): { userId: string; name: string; token: string; deviceId: string } | Response {
    const fields = parseAuth(c)
    const token = fields?.Token ?? c.req.query('ApiKey') ?? c.req.query('api_key')
    const session = token ? tokens.get(token) : undefined
    if (!token || !session) return c.text('Unauthorized', 401)
    const user = USERS.find((u) => u.id === session.userId)
    return user
      ? { userId: user.id, name: user.name, token, deviceId: session.deviceId }
      : c.text('Unauthorized', 401)
  }

  function stateOf(userId: string): Map<string, PlayState> {
    let states = playStates.get(userId)
    if (!states) {
      states = new Map()
      playStates.set(userId, states)
    }
    return states
  }

  function lookupFor(userId: string) {
    const states = stateOf(userId)
    return (itemId: string) => states.get(itemId)
  }

  function episodeDto(userId: string, userName: string, itemId: string): BaseItemDto | undefined {
    const found = findEpisode(itemId)
    if (!found) return undefined
    return episodesOf(found.fixture, userName, now(), lookupFor(userId))[found.number - 1]
  }

  function authenticate(userId: string, deviceId: string): AuthenticationResult {
    // Like Jellyfin: re-authenticating the same device revokes its previous token.
    for (const [token, session] of tokens) if (session.deviceId === deviceId) tokens.delete(token)
    const token = randomBytes(16).toString('hex')
    tokens.set(token, { userId, deviceId })
    const user = USERS.find((u) => u.id === userId)
    return {
      User: { Id: userId, Name: user?.name ?? null, ServerId: SERVER_ID },
      AccessToken: token,
      ServerId: SERVER_ID,
    }
  }

  function userItems(userName: string, userId?: string): BaseItemDto[] {
    const lookup = userId ? lookupFor(userId) : undefined
    return buildItems(userName, now(), lookup).map((item) =>
      item.Name === LOCAL_TRAILER_TITLE ? { ...item, LocalTrailerCount: 1 } : item,
    )
  }

  app.get('/System/Info/Public', (c) =>
    c.json({
      ServerName: 'Mock Jellyfin',
      Version: options.version ?? '10.11.11',
      ProductName: 'Jellyfin Server',
      Id: SERVER_ID,
      StartupWizardCompleted: true,
    }),
  )

  app.post('/Users/AuthenticateByName', async (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const body = await c.req.json<{ Username?: string; Pw?: string }>()
    const user = USERS.find((u) => u.name.toLowerCase() === (body.Username ?? '').toLowerCase())
    if (!user) return c.text('Error processing request.', 401)
    if ((failures.get(user.id) ?? 0) >= LOCKOUT_AFTER)
      return c.text('User account has been disabled.', 401)
    if (user.password !== body.Pw) {
      failures.set(user.id, (failures.get(user.id) ?? 0) + 1)
      return c.text('Error processing request.', 401)
    }
    failures.delete(user.id)
    return c.json(authenticate(user.id, client.DeviceId as string))
  })

  app.get('/QuickConnect/Enabled', (c) => c.json(true))

  app.post('/QuickConnect/Initiate', (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const secret = randomBytes(16).toString('hex')
    const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000))
    quickConnect.set(secret, { code, polls: 0, approved: false })
    return c.json({ Authenticated: false, Secret: secret, Code: code })
  })

  app.get('/QuickConnect/Connect', (c) => {
    const entry = quickConnect.get(c.req.query('secret') ?? '')
    if (!entry) return c.text('Unknown secret', 404)
    entry.polls++
    if (entry.polls > approveAfter) entry.approved = true
    return c.json({
      Authenticated: entry.approved,
      Secret: c.req.query('secret'),
      Code: entry.code,
    })
  })

  app.post('/Users/AuthenticateWithQuickConnect', async (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const { Secret } = await c.req.json<{ Secret?: string }>()
    const entry = quickConnect.get(Secret ?? '')
    if (!entry?.approved) return c.text('Unauthorized', 401)
    quickConnect.delete(Secret as string)
    return c.json(authenticate(USERS[0].id, client.DeviceId as string))
  })

  app.post('/Sessions/Logout', (c) => {
    const token = parseAuth(c)?.Token
    if (!token || !tokens.has(token)) return c.text('Unauthorized', 401)
    tokens.delete(token)
    return c.body(null, 204)
  })

  // Users listed on the sign-in screen (anonymous in Jellyfin).
  app.get('/Users/Public', (c) =>
    c.json(USERS.map((u) => ({ Id: u.id, Name: u.name, HasPassword: true, ServerId: SERVER_ID }))),
  )

  app.get('/Users/Me', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    return c.json({ Id: user.userId, Name: user.name, ServerId: SERVER_ID })
  })

  app.get('/Items', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const ids = c.req.query('ids')?.split(',')
    const types = (c.req.query('includeItemTypes') ?? 'Movie,Series').split(',')
    const all = [...userItems(user.name, user.userId), ...(ids ? localTrailerDtos() : [])].filter(
      (item) => (ids ? ids.includes(item.Id) : types.includes(item.Type as string)),
    )
    const start = Number(c.req.query('startIndex') ?? 0)
    const limit = Number(c.req.query('limit') ?? all.length)
    return c.json({
      Items: all.slice(start, start + limit),
      TotalRecordCount: all.length,
      StartIndex: start,
    })
  })

  app.get('/Items/:id', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    const item =
      userItems(user.name, user.userId).find((i) => i.Id === id) ??
      episodeDto(user.userId, user.name, id)
    return item ? c.json(item) : c.text('Not found', 404)
  })

  app.get('/Items/:id/LocalTrailers', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const fixture = findFixture(c.req.param('id'))
    if (fixture?.title !== LOCAL_TRAILER_TITLE) return c.json([])
    // Like Jellyfin, the list comes without media sources.
    return c.json(localTrailerDtos().map(({ Id, Name, Type }) => ({ Id, Name, Type })))
  })

  // Images are anonymous in Jellyfin.
  app.get('/Items/:id/Images/:type', (c) => {
    const id = c.req.param('id')
    const type = c.req.param('type')
    const fixture = findFixture(id)
    let svg: string | undefined
    if (fixture && type === 'Primary') svg = posterSvg(fixture.title, `${fixture.year}`)
    else if (fixture && (type === 'Backdrop' || type === 'Thumb')) svg = backdropSvg(fixture.title)
    else if (!fixture && type === 'Primary') {
      const name = personName(id)
      if (name) svg = personSvg(name)
    }
    if (!svg) return c.text('Not found', 404)
    return c.body(svg, 200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    })
  })

  app.get('/Shows/:id/Episodes', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const fixture = findFixture(c.req.param('id'))
    if (fixture?.type !== 'Series') return c.text('Not found', 404)
    const season = c.req.query('season')
    let items =
      season && season !== '1' ? [] : episodesOf(fixture, user.name, now(), lookupFor(user.userId))
    const startItemId = c.req.query('startItemId')
    if (startItemId) {
      const start = items.findIndex((item) => item.Id === startItemId)
      items = start >= 0 ? items.slice(start) : []
    }
    const limit = Number(c.req.query('limit') ?? items.length)
    items = items.slice(0, limit)
    return c.json({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
  })

  // Next Up: the in-progress episode, else the first unplayed one. Empty for a finished series.
  app.get('/Shows/NextUp', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const fixture = findFixture(c.req.query('seriesId') ?? '')
    if (fixture?.type !== 'Series') return c.json({ Items: [], TotalRecordCount: 0, StartIndex: 0 })
    const episodes = episodesOf(fixture, user.name, now(), lookupFor(user.userId))
    const next =
      episodes.find((e) => !e.UserData?.Played && (e.UserData?.PlaybackPositionTicks ?? 0) > 0) ??
      episodes.find((e) => !e.UserData?.Played)
    const items = next ? [next] : []
    return c.json({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
  })

  // ---- in-app playback ----------------------------------------------------------------------------

  app.post('/Items/:id/PlaybackInfo', async (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    const playable = playableSource(id)
    if (!playable) return c.text('Not found', 404)
    const body = await c.req.json<PlaybackInfoDto>()
    if (body.UserId !== user.userId || c.req.query('userId') !== user.userId)
      return c.text('UserId mismatch', 400)
    if (!body.DeviceProfile?.DirectPlayProfiles) return c.text('DeviceProfile required', 400)
    playbackInfoRequests.push({ itemId: id, body })

    const { source, remux } = playable
    const mediaSourceId = source.Id as string
    const playSessionId = randomBytes(16).toString('hex')
    const streams = playbackStreams(remux)
    const audioIndex = body.AudioStreamIndex ?? 1
    const subtitleIndex = body.SubtitleStreamIndex ?? -1
    const audio = streams.find((s) => s.Type === 'Audio' && s.Index === audioIndex)
    const subtitle = streams.find((s) => s.Type === 'Subtitle' && s.Index === subtitleIndex)
    const burnIn = subtitle !== undefined && subtitle.IsTextSubtitleStream === false
    const bitrate = remux ? 24_000_000 : 6_000_000
    const directPlay =
      body.EnableDirectPlay !== false &&
      !burnIn &&
      bitrate <= body.MaxStreamingBitrate &&
      canDirectPlay(
        body.DeviceProfile,
        source.Container ?? '',
        remux ? 'hevc' : 'h264',
        audio?.Codec ?? '',
      )
    const query = new URLSearchParams({
      DeviceId: user.deviceId,
      MediaSourceId: mediaSourceId,
      VideoCodec: 'h264',
      AudioCodec: 'aac',
      AudioStreamIndex: String(audioIndex),
      VideoBitrate: String(Math.min(bitrate, body.MaxStreamingBitrate)),
      SegmentContainer: 'mp4',
      PlaySessionId: playSessionId,
      ApiKey: user.token,
    })
    if (burnIn) query.set('SubtitleStreamIndex', String(subtitleIndex))
    return c.json({
      PlaySessionId: playSessionId,
      MediaSources: [
        {
          ...source,
          Bitrate: bitrate,
          SupportsDirectPlay: directPlay,
          SupportsDirectStream: directPlay,
          TranscodingUrl: directPlay ? null : `/videos/${id}/master.m3u8?${query}`,
          TranscodingSubProtocol: directPlay ? null : 'hls',
          DefaultAudioStreamIndex: 1,
          DefaultSubtitleStreamIndex: -1,
          MediaStreams: streams.map((stream) =>
            stream.Type !== 'Subtitle'
              ? stream
              : stream.IsTextSubtitleStream
                ? {
                    ...stream,
                    DeliveryMethod: 'External',
                    DeliveryUrl: `/Videos/${id}/${mediaSourceId}/Subtitles/${stream.Index}/0/Stream.vtt?ApiKey=${user.token}`,
                  }
                : { ...stream, DeliveryMethod: 'Encode' },
          ),
        },
      ],
    })
  })

  // HLS (the real controller is [Authorize]: header or ApiKey). Child URIs copy the request query, ApiKey included,
  // exactly like Jellyfin's DynamicHlsHelper, so tests can check that our proxy strips it.
  app.get('/videos/:id/:file{[a-z]+\\.m3u8}', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    if (!isPlayableId(c.req.param('id'))) return c.text('Not found', 404)
    if (!['master.m3u8', 'main.m3u8'].includes(c.req.param('file'))) return c.text('Not found', 404)
    hlsRequests.push({ url: c.req.url, authorization: c.req.header('Authorization') })
    const query = new URL(c.req.url).search
    const body =
      c.req.param('file') === 'master.m3u8'
        ? `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,CODECS="avc1.640028,mp4a.40.2"\nmain.m3u8${query}\n`
        : mediaPlaylist(hls, query)
    return c.body(body, 200, { 'Content-Type': 'application/vnd.apple.mpegurl' })
  })

  app.get('/videos/:id/hls1/:playlist/:segment', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    if (!isPlayableId(c.req.param('id'))) return c.text('Not found', 404)
    hlsRequests.push({ url: c.req.url, authorization: c.req.header('Authorization') })
    const index = Number(/^(-?\d+)\.mp4$/.exec(c.req.param('segment'))?.[1] ?? Number.NaN)
    const bytes = hls ? (index < 0 ? hls.init : hls.segments[index]) : FAKE_VIDEO
    if (!bytes) return c.text('Not found', 404)
    return c.body(bytes, 200, { 'Content-Type': 'video/mp4' })
  })

  // Subtitles are anonymous in Jellyfin. Text tracks come out as WebVTT whatever the source format.
  app.get('/Videos/:id/:ms/Subtitles/:index/0/Stream.vtt', (c) => {
    if (!isPlayableId(c.req.param('id'))) return c.text('Not found', 404)
    const index = Number(c.req.param('index'))
    const language = index === 3 ? 'Sous-titre' : 'Subtitle'
    const cues = Array.from({ length: 120 }, (_, i) => {
      const start = i * 5
      return `${vttTime(start)} --> ${vttTime(start + 4)}\n${language} ${i + 1}`
    })
    return c.body(`WEBVTT\n\n${cues.join('\n\n')}\n`, 200, { 'Content-Type': 'text/vtt' })
  })

  for (const [path, event] of [
    ['/Sessions/Playing', 'start'],
    ['/Sessions/Playing/Progress', 'progress'],
    ['/Sessions/Playing/Stopped', 'stopped'],
  ] as const) {
    app.post(path, async (c) => {
      const user = requireUser(c)
      if (user instanceof Response) return user
      const body = await c.req.json<PlaybackProgressInfo>()
      if (!body.ItemId || !body.PlaySessionId) return c.text('Bad report', 400)
      if (typeof body.PositionTicks === 'number' && body.PositionTicks < 0)
        return c.text('Bad position', 400)
      reports.push({ event, userId: user.userId, body })
      if (event !== 'start') recordPosition(user.userId, body.ItemId, body.PositionTicks)
      return c.body(null, 204)
    })
  }

  app.on(['POST', 'DELETE'], '/UserPlayedItems/:id', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    if (!playableSource(id) && !findFixture(id)) return c.text('Not found', 404)
    const played = c.req.method === 'POST'
    const series = findFixture(id)
    const ids = series?.type === 'Series' ? episodesOf(series, user.name).map((e) => e.Id) : [id]
    for (const itemId of ids) {
      const previous = stateOf(user.userId).get(itemId)
      stateOf(user.userId).set(itemId, {
        positionTicks: 0,
        played,
        playCount: played ? (previous?.playCount ?? 0) + 1 : 0,
        lastPlayed: played ? new Date(now()).toISOString() : (previous?.lastPlayed ?? null),
      })
    }
    return c.json({ Played: played })
  })

  /** Jellyfin's UpdatePlayState: a resume point, nothing, or "played" (Stopped without a position = played). */
  function recordPosition(userId: string, itemId: string, positionTicks: number | undefined) {
    const playable = playableSource(itemId)
    if (!playable) return
    const states = stateOf(userId)
    const previous = states.get(itemId)
    const result =
      positionTicks === undefined
        ? { resumeSeconds: 0, played: true }
        : applyPlayState(ticksToSeconds(positionTicks), ticksToSeconds(playable.runtimeTicks))
    states.set(itemId, {
      positionTicks: Math.round(result.resumeSeconds * 10_000_000),
      played: result.played || (previous?.played ?? false),
      playCount: (previous?.playCount ?? 0) + (result.played ? 1 : 0),
      lastPlayed:
        (positionTicks ?? 1) > 0 ? new Date(now()).toISOString() : (previous?.lastPlayed ?? null),
    })
  }

  // Static streams (trailers, direct-play clips) with Range support, like Jellyfin.
  app.get('/Videos/:id/stream', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    if (id !== LOCAL_TRAILER_ID && id !== LOCAL_TRAILER_FR_ID && !isPlayableId(id))
      return c.text('Not found', 404)
    const range = /^bytes=(\d+)-(\d*)$/.exec(c.req.header('Range') ?? '')
    if (!range) {
      return c.body(video, 200, {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(video.length),
      })
    }
    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), video.length - 1) : video.length - 1
    return c.body(video.slice(start, end + 1), 206, {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${video.length}`,
      'Content-Length': String(end - start + 1),
    })
  })

  // "Transcoded" progressive MP4: the mock just checks the request shape and returns the same bytes.
  app.get('/Videos/:id/stream.mp4', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    if (!isPlayableId(c.req.param('id'))) return c.text('Not found', 404)
    if (
      c.req.query('static') !== 'false' ||
      !c.req.query('startTimeTicks') ||
      !c.req.query('mediaSourceId')
    ) {
      return c.text('Bad transcode request', 400)
    }
    transcodeRequests.push(c.req.url)
    return c.body(video, 200, { 'Content-Type': 'video/mp4' })
  })

  app.get('/DisplayPreferences/:id', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const client = c.req.query('client')
    if (!client) return c.text('client is required', 400)
    const key = `${user.userId}:${client}:${c.req.param('id')}`
    return c.json(
      prefs.get(key) ?? {
        Id: c.req.param('id'),
        Client: client,
        CustomPrefs: {},
        SortBy: 'SortName',
        RememberIndexing: false,
        PrimaryImageHeight: 0,
        PrimaryImageWidth: 0,
        ScrollDirection: 'Horizontal',
        ShowBackdrop: true,
        RememberSorting: false,
        SortOrder: 'Ascending',
        ShowSidebar: false,
      },
    )
  })

  app.post('/DisplayPreferences/:id', async (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const client = c.req.query('client')
    if (!client) return c.text('client is required', 400)
    prefs.set(
      `${user.userId}:${client}:${c.req.param('id')}`,
      await c.req.json<DisplayPreferencesDto>(),
    )
    return c.body(null, 204)
  })

  app.notFound((c) => c.text(`Mock Jellyfin: no route for ${c.req.method} ${c.req.path}`, 404))

  return Object.assign(app, {
    /** Test helper: number of live tokens. */
    activeTokens: () => tokens.size,
    /** Test helper: simulates an admin revoking every session (e.g. password change). */
    revokeAllTokens: () => tokens.clear(),
    /** Test helper: URLs of the transcode requests received. */
    transcodeRequests: () => [...transcodeRequests],
    /** Test helper: PlaybackInfo bodies received. */
    playbackInfoRequests: () => [...playbackInfoRequests],
    /** Test helper: HLS playlist and segment requests (URL and Authorization header). */
    hlsRequests: () => [...hlsRequests],
    /** Test helper: playback reports received. */
    reports: () => [...reports],
  })
}

/** Streams as PlaybackInfo describes them: the remuxes carry a second audio track and a picture subtitle. */
function playbackStreams(remux: boolean): MediaStream[] {
  const streams: MediaStream[] = [
    { Type: 'Video', Index: 0, Codec: remux ? 'hevc' : 'h264', BitDepth: remux ? 10 : 8 },
    {
      Type: 'Audio',
      Index: 1,
      Codec: remux ? 'ac3' : 'aac',
      Language: 'eng',
      DisplayTitle: remux ? 'English - Dolby Digital - 5.1 - Default' : 'English - AAC - Stereo',
      IsDefault: true,
      Channels: remux ? 6 : 2,
    },
  ]
  if (remux) {
    streams.push({
      Type: 'Audio',
      Index: 2,
      Codec: 'aac',
      Language: 'fre',
      DisplayTitle: 'Français - AAC - Stereo',
      Channels: 2,
    })
  }
  streams.push(
    {
      Type: 'Subtitle',
      Index: remux ? 3 : 2,
      Codec: 'subrip',
      Language: 'eng',
      DisplayTitle: 'English - SUBRIP',
      IsExternal: true,
      IsTextSubtitleStream: true,
    },
    {
      Type: 'Subtitle',
      Index: remux ? 4 : 3,
      Codec: 'ass',
      Language: 'fre',
      DisplayTitle: 'Français - ASS',
      IsTextSubtitleStream: true,
    },
  )
  if (remux) {
    streams.push({
      Type: 'Subtitle',
      Index: 5,
      Codec: 'PGSSUB',
      Language: 'eng',
      DisplayTitle: 'English - PGSSUB - Forced',
      IsForced: true,
      IsTextSubtitleStream: false,
    })
  }
  return streams
}

function splitList(value: string | undefined): string[] {
  return (value ?? '').toLowerCase().split(',').filter(Boolean)
}

/** A much-simplified StreamBuilder: container, video codec and audio codec must all be listed. */
function canDirectPlay(
  profile: DeviceProfile,
  container: string,
  video: string,
  audio: string,
): boolean {
  const containers = splitList(container)
  return profile.DirectPlayProfiles.some(
    (p) =>
      p.Type === 'Video' &&
      splitList(p.Container).some((c) => containers.includes(c)) &&
      splitList(p.VideoCodec).includes(video) &&
      splitList(p.AudioCodec).includes(audio),
  )
}

interface HlsRendition {
  init: Uint8Array<ArrayBuffer>
  segments: Array<Uint8Array<ArrayBuffer>>
  durations: number[]
}

/** Reads an ffmpeg fMP4 HLS output (`-hls_segment_type fmp4`): init segment + numbered media segments. */
function loadHlsRendition(dir: string): HlsRendition {
  const playlist = readFileSync(join(dir, 'main.m3u8'), 'utf8')
  const init = /#EXT-X-MAP:URI="([^"]+)"/.exec(playlist)?.[1]
  if (!init || !existsSync(join(dir, init))) throw new Error(`No init segment in ${dir}/main.m3u8`)
  const durations: number[] = []
  const segments: Array<Uint8Array<ArrayBuffer>> = []
  const lines = playlist.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const duration = /^#EXTINF:([\d.]+)/.exec(lines[i] ?? '')?.[1]
    const file = lines[i + 1]?.trim()
    if (duration && file) {
      durations.push(Number(duration))
      segments.push(new Uint8Array(readFileSync(join(dir, file))))
    }
  }
  return { init: new Uint8Array(readFileSync(join(dir, init))), segments, durations }
}

function mediaPlaylist(hls: HlsRendition | null, query: string): string {
  const durations = hls?.durations ?? [4, 4, 4]
  const target = Math.ceil(Math.max(...durations))
  const lines = [
    '#EXTM3U',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-VERSION:7',
    `#EXT-X-TARGETDURATION:${target}`,
    '#EXT-X-MEDIA-SEQUENCE:0',
    `#EXT-X-MAP:URI="hls1/main/-1.mp4${query}"`,
  ]
  durations.forEach((duration, index) => {
    lines.push(`#EXTINF:${duration.toFixed(6)},`, `hls1/main/${index}.mp4${query}`)
  })
  lines.push('#EXT-X-ENDLIST')
  return `${lines.join('\n')}\n`
}

function vttTime(seconds: number): string {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.000`
}

export { FIXTURES, firstEpisodeOf, idFor, imdbFor, SERVER_ID, USERS } from './fixtures.ts'
export { createMockTrakt } from './trakt.ts'
export const MOCK_LOCAL_TRAILER_ID = LOCAL_TRAILER_ID
export const MOCK_LOCAL_TRAILER_FR_ID = LOCAL_TRAILER_FR_ID
