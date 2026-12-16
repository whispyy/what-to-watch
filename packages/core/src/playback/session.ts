import type {
  AudioTrack,
  PlaybackEventName,
  PlaybackReport,
  PlaybackSession,
  PlayTarget,
  SubtitleTrack,
} from '../api.ts'
import type {
  BaseItemDto,
  MediaSourceInfo,
  MediaStream,
  PlaybackInfoResponse,
  PlaybackProgressInfo,
  PlayMethod,
} from '../jellyfin/dto.ts'

/** Pure mapping between Jellyfin's playback DTOs and our API (D51–D53). The server picks the URL builders. */

const TICKS_PER_SECOND = 10_000_000

export function secondsToTicks(seconds: number): number {
  return Math.max(0, Math.round(seconds * TICKS_PER_SECOND))
}

export function ticksToSeconds(ticks: number | null | undefined): number {
  return ticks ? ticks / TICKS_PER_SECOND : 0
}

// ---- play target --------------------------------------------------------------------------------

export function toPlayTarget(dto: BaseItemDto): PlayTarget | null {
  if (dto.Type !== 'Movie' && dto.Type !== 'Episode') return null
  const runtime = dto.RunTimeTicks ?? dto.MediaSources?.[0]?.RunTimeTicks
  const backdropTag = dto.BackdropImageTags?.[0]
  const target: PlayTarget = {
    id: dto.Id,
    kind: dto.Type === 'Movie' ? 'movie' : 'episode',
    title: dto.Name ?? '',
    runtimeSeconds: runtime ? ticksToSeconds(runtime) : undefined,
    resumeSeconds: ticksToSeconds(dto.UserData?.PlaybackPositionTicks),
    played: dto.UserData?.Played ?? false,
  }
  if (dto.Type === 'Movie') {
    if (backdropTag) target.backdrop = { itemId: dto.Id, tag: backdropTag }
    if (dto.ImageTags?.Primary) target.poster = { itemId: dto.Id, tag: dto.ImageTags.Primary }
    return target
  }
  target.seriesId = dto.SeriesId ?? undefined
  target.seriesTitle = dto.SeriesName ?? undefined
  target.season = dto.ParentIndexNumber ?? undefined
  target.episode = dto.IndexNumber ?? undefined
  const parentBackdrop = dto.ParentBackdropImageTags?.[0]
  if (dto.ParentBackdropItemId && parentBackdrop) {
    target.backdrop = { itemId: dto.ParentBackdropItemId, tag: parentBackdrop }
  } else if (dto.ImageTags?.Primary) {
    target.backdrop = { itemId: dto.Id, tag: dto.ImageTags.Primary }
  }
  if (dto.SeriesId && dto.SeriesPrimaryImageTag) {
    target.poster = { itemId: dto.SeriesId, tag: dto.SeriesPrimaryImageTag }
  }
  return target
}

// ---- playback session ----------------------------------------------------------------------------

export interface StreamChoice {
  method: PlayMethod
  protocol: PlaybackSession['stream']['protocol']
}

/**
 * Same order of preference as Jellyfin's own web client: the original file when the profile allows it, otherwise
 * the URL the server prepared (a remux or a transcode). Never build HLS URLs by hand: they're not in the spec.
 */
export function chooseStream(source: MediaSourceInfo): StreamChoice | null {
  if (source.SupportsDirectPlay) return { method: 'DirectPlay', protocol: 'file' }
  if (source.TranscodingUrl && source.SupportsTranscoding !== false) {
    return {
      method: 'Transcode',
      protocol: source.TranscodingSubProtocol === 'hls' ? 'hls' : 'progressive',
    }
  }
  if (source.SupportsDirectStream) return { method: 'DirectStream', protocol: 'file' }
  return null
}

const TEXT_SUBTITLE_CODECS = new Set([
  'srt',
  'subrip',
  'ass',
  'ssa',
  'vtt',
  'webvtt',
  'mov_text',
  'ttml',
  'text',
  'sami',
  'smi',
])

function isTextSubtitle(stream: MediaStream): boolean {
  return stream.IsTextSubtitleStream ?? TEXT_SUBTITLE_CODECS.has((stream.Codec ?? '').toLowerCase())
}

function trackLabel(stream: MediaStream, fallback: string): string {
  return stream.DisplayTitle || stream.Title || stream.Language || fallback
}

export interface SessionUrls {
  /** The original file of `mediaSourceId`. */
  file(mediaSourceId: string): string
  /** Browser-facing form of the server's `TranscodingUrl` (relative to the Jellyfin URL). */
  transcode(transcodingUrl: string): string
  /** A text subtitle as WebVTT. */
  subtitle(mediaSourceId: string, index: number): string
}

export type SessionResult =
  | { ok: true; session: PlaybackSession }
  | { ok: false; error: 'no_compatible_stream' | 'playback_not_allowed' }

export function toPlaybackSession(
  itemId: string,
  response: PlaybackInfoResponse,
  urls: SessionUrls,
  requested: { audioStreamIndex?: number; subtitleStreamIndex?: number } = {},
): SessionResult {
  if (response.ErrorCode === 'NotAllowed') return { ok: false, error: 'playback_not_allowed' }
  const source = response.MediaSources?.[0]
  const choice = source ? chooseStream(source) : null
  if (!source?.Id || !choice || !response.PlaySessionId || response.ErrorCode) {
    return { ok: false, error: 'no_compatible_stream' }
  }
  const mediaSourceId = source.Id
  const streams = source.MediaStreams ?? []

  const audioTracks: AudioTrack[] = streams
    .filter((stream) => stream.Type === 'Audio' && typeof stream.Index === 'number')
    .map((stream, position) => ({
      index: stream.Index as number,
      label: trackLabel(stream, `Audio ${position + 1}`),
      language: stream.Language ?? undefined,
      isDefault: stream.Index === source.DefaultAudioStreamIndex,
    }))

  const subtitleTracks: SubtitleTrack[] = streams
    .filter((stream) => stream.Type === 'Subtitle' && typeof stream.Index === 'number')
    .map((stream, position) => {
      const index = stream.Index as number
      const burnIn = stream.DeliveryMethod === 'Encode' || !isTextSubtitle(stream)
      return {
        index,
        label: trackLabel(stream, `Subtitles ${position + 1}`),
        language: stream.Language ?? undefined,
        isDefault: index === source.DefaultSubtitleStreamIndex,
        isForced: stream.IsForced ?? false,
        delivery: burnIn ? 'burn-in' : 'external',
        url: burnIn ? undefined : urls.subtitle(mediaSourceId, index),
      }
    })

  const url =
    choice.protocol === 'file'
      ? urls.file(mediaSourceId)
      : urls.transcode(source.TranscodingUrl as string)

  return {
    ok: true,
    session: {
      itemId,
      mediaSourceId,
      playSessionId: response.PlaySessionId,
      playMethod: choice.method,
      stream: { url, protocol: choice.protocol },
      durationSeconds: source.RunTimeTicks ? ticksToSeconds(source.RunTimeTicks) : undefined,
      audioTracks,
      subtitleTracks,
      audioStreamIndex:
        requested.audioStreamIndex ?? source.DefaultAudioStreamIndex ?? audioTracks[0]?.index,
      subtitleStreamIndex: requested.subtitleStreamIndex ?? source.DefaultSubtitleStreamIndex ?? -1,
    },
  }
}

// ---- HLS through our server (proxy mode) ----------------------------------------------------------

const TRANSCODING_PATH = /^\/videos\/([0-9a-fA-F-]{32,36})\/([\w.-]+)(\?.*)?$/i

function withoutApiKey(search: string): string {
  const params = new URLSearchParams(search)
  for (const key of [...params.keys()]) {
    if (key.toLowerCase() === 'apikey' || key.toLowerCase() === 'api_key') params.delete(key)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

/**
 * `/videos/{id}/master.m3u8?…&ApiKey=…` → `/api/hls/{id}/master.m3u8?…` without the token. Our server adds the
 * Authorization header upstream, and Jellyfin's relative child playlists and segments resolve under the same path.
 */
export function proxiedTranscodePath(transcodingUrl: string): string | null {
  const match = TRANSCODING_PATH.exec(transcodingUrl)
  if (!match) return null
  return `/api/hls/${match[1]}/${match[2]}${withoutApiKey(match[3] ?? '')}`
}

/** Removes `ApiKey`/`api_key` from every URI of an HLS playlist (Jellyfin copies the request query into them). */
export function stripPlaylistApiKeys(playlist: string): string {
  return playlist
    .split('\n')
    .map((line) => {
      if (!/api_?key=/i.test(line)) return line
      if (line.startsWith('#')) {
        return line.replace(/URI="([^"]*)"/g, (_, uri: string) => `URI="${stripUriApiKey(uri)}"`)
      }
      return stripUriApiKey(line)
    })
    .join('\n')
}

function stripUriApiKey(uri: string): string {
  const queryAt = uri.indexOf('?')
  if (queryAt < 0) return uri
  return uri.slice(0, queryAt) + withoutApiKey(uri.slice(queryAt + 1))
}

// ---- progress reports -------------------------------------------------------------------------------

const PLAY_METHODS: readonly PlayMethod[] = ['DirectPlay', 'DirectStream', 'Transcode']
const EVENTS: readonly PlaybackEventName[] = [
  'timeupdate',
  'pause',
  'unpause',
  'seek',
  'volumechange',
  'audiotrackchange',
  'subtitletrackchange',
]
const ITEM_ID = /^[0-9a-fA-F-]{32,36}$/
const SESSION_TOKEN = /^[\w-]{1,64}$/
/** A week: nothing real is longer, and it keeps tick arithmetic far from overflow. */
const MAX_POSITION_SECONDS = 7 * 24 * 3600

function isIndex(value: unknown, min: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) < 1000
}

/** Validates a report received from a browser. */
export function parsePlaybackReport(input: unknown): PlaybackReport | null {
  if (typeof input !== 'object' || input === null) return null
  const r = input as Record<string, unknown>
  if (typeof r.itemId !== 'string' || !ITEM_ID.test(r.itemId)) return null
  if (typeof r.mediaSourceId !== 'string' || !SESSION_TOKEN.test(r.mediaSourceId)) return null
  if (typeof r.playSessionId !== 'string' || !SESSION_TOKEN.test(r.playSessionId)) return null
  if (!PLAY_METHODS.includes(r.playMethod as PlayMethod)) return null
  if (
    typeof r.positionSeconds !== 'number' ||
    !Number.isFinite(r.positionSeconds) ||
    r.positionSeconds < 0 ||
    r.positionSeconds > MAX_POSITION_SECONDS
  ) {
    return null
  }
  if (typeof r.isPaused !== 'boolean' || typeof r.isMuted !== 'boolean') return null
  if (r.audioStreamIndex !== undefined && !isIndex(r.audioStreamIndex, 0)) return null
  if (r.subtitleStreamIndex !== undefined && !isIndex(r.subtitleStreamIndex, -1)) return null
  if (r.event !== undefined && !EVENTS.includes(r.event as PlaybackEventName)) return null
  if (r.failed !== undefined && typeof r.failed !== 'boolean') return null
  return {
    itemId: r.itemId,
    mediaSourceId: r.mediaSourceId,
    playSessionId: r.playSessionId,
    playMethod: r.playMethod as PlayMethod,
    positionSeconds: r.positionSeconds,
    isPaused: r.isPaused,
    isMuted: r.isMuted,
    audioStreamIndex: r.audioStreamIndex as number | undefined,
    subtitleStreamIndex: r.subtitleStreamIndex as number | undefined,
    event: r.event as PlaybackEventName | undefined,
    failed: r.failed as boolean | undefined,
  }
}

export function toProgressInfo(report: PlaybackReport): PlaybackProgressInfo {
  return {
    ItemId: report.itemId,
    MediaSourceId: report.mediaSourceId,
    PlaySessionId: report.playSessionId,
    PlayMethod: report.playMethod,
    PositionTicks: secondsToTicks(report.positionSeconds),
    IsPaused: report.isPaused,
    IsMuted: report.isMuted,
    CanSeek: true,
    AudioStreamIndex: report.audioStreamIndex,
    SubtitleStreamIndex: report.subtitleStreamIndex,
    EventName: report.event,
    Failed: report.failed,
  }
}

// ---- resume rules -------------------------------------------------------------------------------------

/** Jellyfin's defaults (admin-configurable): Jellyfin API research §2.3. */
export const RESUME_RULES = { minPercent: 5, maxPercent: 90, minDurationSeconds: 300 } as const

/**
 * What Jellyfin stores after a report at `positionSeconds`: a resume point, nothing, or "played".
 * Used by the mock server, and by the app to update its cached library right after playback.
 */
export function applyPlayState(
  positionSeconds: number,
  runtimeSeconds: number | undefined,
  rules: { minPercent: number; maxPercent: number; minDurationSeconds: number } = RESUME_RULES,
): { resumeSeconds: number; played: boolean } {
  if (!runtimeSeconds) return { resumeSeconds: 0, played: true }
  if (positionSeconds <= 0) return { resumeSeconds: 0, played: false }
  const percent = (100 * positionSeconds) / runtimeSeconds
  if (percent < rules.minPercent) return { resumeSeconds: 0, played: false }
  if (percent > rules.maxPercent || positionSeconds >= runtimeSeconds - 1)
    return { resumeSeconds: 0, played: true }
  if (runtimeSeconds < rules.minDurationSeconds) return { resumeSeconds: 0, played: true }
  return { resumeSeconds: positionSeconds, played: false }
}
