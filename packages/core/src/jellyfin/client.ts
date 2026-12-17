import type { ImageKind } from '../media.ts'
import { buildAuthorizationHeader, type ClientIdentity } from './authorization.ts'
import {
  type AuthenticationResult,
  type BaseItemDto,
  type BaseItemDtoQueryResult,
  type DisplayPreferencesDto,
  LIBRARY_FIELDS,
  type PlaybackInfoDto,
  type PlaybackInfoResponse,
  type PlaybackProgressInfo,
  type PublicSystemInfo,
  type QuickConnectResult,
  type UserDto,
} from './dto.ts'

/**
 * Thin, isomorphic Jellyfin client (Web `fetch` only): runs in our Node/Vercel backend and in tests.
 * Covers exactly the endpoints we use, with routes valid on 10.11 and 12.x (D11, D23).
 */

export type JellyfinErrorCode =
  | 'unreachable'
  | 'timeout'
  | 'unauthorized'
  | 'forbidden'
  | 'not-found'
  | 'bad-response'
  | 'server-error'

export class JellyfinError extends Error {
  readonly code: JellyfinErrorCode
  readonly status: number | undefined

  constructor(code: JellyfinErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'JellyfinError'
    this.code = code
    this.status = status
  }
}

export interface JellyfinClientOptions {
  baseUrl: string
  identity: ClientIdentity
  token?: string
  fetch?: typeof fetch
  timeoutMs?: number
}

export const MIN_SUPPORTED_VERSION = { major: 10, minor: 11 } as const

export class JellyfinClient {
  readonly baseUrl: string
  readonly #identity: ClientIdentity
  readonly #token: string | undefined
  readonly #fetch: typeof fetch
  readonly #timeoutMs: number

  constructor(options: JellyfinClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '')
    this.#identity = options.identity
    this.#token = options.token
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis)
    this.#timeoutMs = options.timeoutMs ?? 15_000
  }

  withToken(token: string): JellyfinClient {
    return new JellyfinClient({
      baseUrl: this.baseUrl,
      identity: this.#identity,
      token,
      fetch: this.#fetch,
      timeoutMs: this.#timeoutMs,
    })
  }

  get authorizationHeader(): string {
    return buildAuthorizationHeader(this.#identity, this.#token)
  }

  // ---- system & auth -------------------------------------------------------------------------

  publicInfo(): Promise<PublicSystemInfo> {
    return this.#json('/System/Info/Public')
  }

  authenticateByName(username: string, password: string): Promise<AuthenticationResult> {
    return this.#json('/Users/AuthenticateByName', {
      method: 'POST',
      body: { Username: username, Pw: password },
    })
  }

  async quickConnectEnabled(): Promise<boolean> {
    try {
      return (await this.#json<boolean>('/QuickConnect/Enabled')) === true
    } catch {
      return false
    }
  }

  quickConnectInitiate(): Promise<QuickConnectResult> {
    return this.#json('/QuickConnect/Initiate', { method: 'POST' })
  }

  quickConnectState(secret: string): Promise<QuickConnectResult> {
    return this.#json(`/QuickConnect/Connect?${new URLSearchParams({ secret })}`)
  }

  authenticateWithQuickConnect(secret: string): Promise<AuthenticationResult> {
    return this.#json('/Users/AuthenticateWithQuickConnect', {
      method: 'POST',
      body: { Secret: secret },
    })
  }

  async logout(): Promise<void> {
    await this.#request('/Sessions/Logout', { method: 'POST' })
  }

  me(): Promise<UserDto> {
    return this.#json('/Users/Me')
  }

  /** Users shown on Jellyfin's sign-in screen (admins can hide them). Anonymous. */
  publicUsers(): Promise<UserDto[]> {
    return this.#json('/Users/Public')
  }

  // ---- library ----------------------------------------------------------------------------------

  /** `light`: watch state only (movie night guests), no people, overviews or images. */
  async libraryPage(
    userId: string,
    startIndex: number,
    limit: number,
    options: { light?: boolean } = {},
  ): Promise<BaseItemDtoQueryResult> {
    const params = new URLSearchParams({
      userId,
      recursive: 'true',
      includeItemTypes: 'Movie,Series',
      fields: options.light ? 'RecursiveItemCount,ChildCount' : LIBRARY_FIELDS.join(','),
      enableUserData: 'true',
      enableImageTypes: options.light ? 'None' : 'Primary,Backdrop,Logo,Thumb',
      imageTypeLimit: options.light ? '0' : '1',
      sortBy: 'DateCreated,SortName',
      sortOrder: 'Descending,Ascending',
      startIndex: String(startIndex),
      limit: String(limit),
      enableTotalRecordCount: 'true',
    })
    return this.#json(`/Items?${params}`)
  }

  item(userId: string, itemId: string): Promise<BaseItemDto> {
    return this.#json(`/Items/${encodeURIComponent(itemId)}?${new URLSearchParams({ userId })}`)
  }

  localTrailers(userId: string, itemId: string): Promise<BaseItemDto[]> {
    return this.#json(
      `/Items/${encodeURIComponent(itemId)}/LocalTrailers?${new URLSearchParams({ userId })}`,
    )
  }

  /** One item with its media sources (container, codecs): `/Items/{id}` may omit them, `/Items?ids=` honours `fields`. */
  async mediaInfo(userId: string, itemId: string): Promise<BaseItemDto | null> {
    const params = new URLSearchParams({
      userId,
      ids: itemId,
      fields: 'MediaSources',
      enableUserData: 'false',
    })
    const result = await this.#json<BaseItemDtoQueryResult>(`/Items?${params}`)
    return result.Items[0] ?? null
  }

  /** Several items with their media sources (audio languages), in one request. */
  async mediaInfoMany(userId: string, itemIds: readonly string[]): Promise<BaseItemDto[]> {
    if (itemIds.length === 0) return []
    const params = new URLSearchParams({
      userId,
      ids: itemIds.join(','),
      fields: 'MediaSources',
      enableUserData: 'false',
    })
    return (await this.#json<BaseItemDtoQueryResult>(`/Items?${params}`)).Items
  }

  /** First regular episode (season 1, specials excluded), the spoiler-safe pick for a series nobody started. */
  async firstEpisode(userId: string, seriesId: string): Promise<BaseItemDto | null> {
    const params = new URLSearchParams({
      userId,
      season: '1',
      isMissing: 'false',
      limit: '1',
      fields: 'MediaSources',
    })
    const result = await this.#json<BaseItemDtoQueryResult>(
      `/Shows/${encodeURIComponent(seriesId)}/Episodes?${params}`,
    )
    return result.Items[0] ?? null
  }

  /** The episode to watch next (an in-progress one first). Empty when the series is finished. */
  async nextUp(userId: string, seriesId: string): Promise<BaseItemDto | null> {
    const params = new URLSearchParams({
      userId,
      seriesId,
      limit: '1',
      enableResumable: 'true',
      enableUserData: 'true',
    })
    const result = await this.#json<BaseItemDtoQueryResult>(`/Shows/NextUp?${params}`)
    return result.Items[0] ?? null
  }

  /** The episode after `episodeId` in the series' order (seasons, then episodes), or null at the end. */
  async episodeAfter(
    userId: string,
    seriesId: string,
    episodeId: string,
  ): Promise<BaseItemDto | null> {
    const params = new URLSearchParams({
      userId,
      startItemId: episodeId,
      isMissing: 'false',
      limit: '2',
      enableUserData: 'true',
    })
    const result = await this.#json<BaseItemDtoQueryResult>(
      `/Shows/${encodeURIComponent(seriesId)}/Episodes?${params}`,
    )
    const [first, second] = result.Items
    return first?.Id === episodeId ? (second ?? null) : null
  }

  // ---- in-app playback (D51–D53) --------------------------------------------------------------------

  playbackInfo(itemId: string, body: PlaybackInfoDto): Promise<PlaybackInfoResponse> {
    return this.#json(
      `/Items/${encodeURIComponent(itemId)}/PlaybackInfo?${new URLSearchParams({ userId: body.UserId })}`,
      { method: 'POST', body },
    )
  }

  async reportPlayback(
    event: 'start' | 'progress' | 'stopped',
    info: PlaybackProgressInfo,
  ): Promise<void> {
    const path = { start: '', progress: '/Progress', stopped: '/Stopped' }[event]
    await this.#request(`/Sessions/Playing${path}`, { method: 'POST', body: info })
  }

  async setPlayed(userId: string, itemId: string, played: boolean): Promise<void> {
    await this.#request(
      `/UserPlayedItems/${encodeURIComponent(itemId)}?${new URLSearchParams({ userId })}`,
      { method: played ? 'POST' : 'DELETE' },
    )
  }

  // ---- per-client preferences (our feedback store, ADR-001) --------------------------------------

  getPreferences(userId: string, id: string, client: string): Promise<DisplayPreferencesDto> {
    return this.#json(
      `/DisplayPreferences/${encodeURIComponent(id)}?${new URLSearchParams({ userId, client })}`,
    )
  }

  async setPreferences(
    userId: string,
    id: string,
    client: string,
    dto: DisplayPreferencesDto,
  ): Promise<void> {
    await this.#request(
      `/DisplayPreferences/${encodeURIComponent(id)}?${new URLSearchParams({ userId, client })}`,
      {
        method: 'POST',
        body: dto,
      },
    )
  }

  // ---- media URLs (no request made) -----------------------------------------------------------

  /** Image endpoints are anonymous in Jellyfin, so these URLs carry no token. */
  imageUrl(
    itemId: string,
    kind: ImageKind,
    options: { width?: number; tag?: string; quality?: number } = {},
  ): string {
    const params = new URLSearchParams()
    if (options.width) params.set('fillWidth', String(options.width))
    params.set('quality', String(options.quality ?? 85))
    if (options.tag) params.set('tag', options.tag)
    return `${this.baseUrl}/Items/${encodeURIComponent(itemId)}/Images/${kind}?${params}`
  }

  /** Static (original file) stream. `apiKey` only for direct media mode, where the browser fetches it itself. */
  videoStreamUrl(itemId: string, apiKey?: string, mediaSourceId?: string): string {
    const params = new URLSearchParams({ static: 'true' })
    if (mediaSourceId) params.set('mediaSourceId', mediaSourceId)
    if (apiKey) params.set('ApiKey', apiKey)
    return `${this.baseUrl}/Videos/${encodeURIComponent(itemId)}/stream?${params}`
  }

  /**
   * Progressive MP4 transcoded by Jellyfin, starting at `startSeconds`: H.264/AAC stereo, at most 720p and ~2 Mb/s,
   * so the server spends little CPU. Used for clips of files browsers cannot play, and for clips in another audio
   * language (D62), where `copyVideo` keeps the picture as is. Chrome, Firefox and Android play it; aborting the
   * request stops the transcode. Safari and iOS need `hlsClipUrl` instead.
   */
  transcodedClipUrl(itemId: string, options: ClipStreamOptions): string {
    const params = clipStreamParams(options)
    params.set('static', 'false')
    params.set('startTimeTicks', String(Math.round(options.startSeconds * 10_000_000)))
    params.set('breakOnNonKeyFrames', 'true')
    return withApiKey(
      `${this.baseUrl}/Videos/${encodeURIComponent(itemId)}/stream.mp4`,
      params,
      options,
    )
  }

  /**
   * The same clip as fMP4 HLS, for Safari and iOS: they refuse progressive video without byte ranges, which a live
   * transcode can't offer. The playlist spans the whole title, so the player seeks to the clip's start; Jellyfin
   * stops the transcode about a minute after the last segment request.
   */
  hlsClipUrl(itemId: string, options: ClipStreamOptions): string {
    const params = clipStreamParams(options)
    params.set('segmentContainer', 'mp4')
    params.set('minSegments', '2')
    params.set('breakOnNonKeyFrames', 'false')
    return withApiKey(
      `${this.baseUrl}/Videos/${encodeURIComponent(itemId)}/master.m3u8`,
      params,
      options,
    )
  }

  /** A text subtitle converted to WebVTT by the server (it converts SRT/ASS/embedded text tracks on the fly). */
  subtitlePath(itemId: string, mediaSourceId: string, index: number): string {
    return `/Videos/${encodeURIComponent(itemId)}/${encodeURIComponent(mediaSourceId)}/Subtitles/${index}/0/Stream.vtt`
  }

  /** Raw authenticated request, for streaming proxies. The caller owns the response body. */
  stream(
    path: string,
    init: { headers?: Record<string, string>; signal?: AbortSignal } = {},
  ): Promise<Response> {
    return this.#fetch(`${this.baseUrl}${path}`, {
      headers: { ...init.headers, Authorization: this.authorizationHeader },
      signal: init.signal,
    })
  }

  // ---- internals --------------------------------------------------------------------------------

  async #request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
    let response: Response
    try {
      response = await this.#fetch(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers: {
          Authorization: this.authorizationHeader,
          Accept: 'application/json',
          ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(this.#timeoutMs),
        redirect: 'error',
      })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new JellyfinError('timeout', `Jellyfin did not answer within ${this.#timeoutMs} ms`)
      }
      throw new JellyfinError('unreachable', `Cannot reach Jellyfin at ${this.baseUrl}`)
    }
    if (!response.ok) {
      const code: JellyfinErrorCode =
        response.status === 401
          ? 'unauthorized'
          : response.status === 403
            ? 'forbidden'
            : response.status === 404
              ? 'not-found'
              : response.status >= 500
                ? 'server-error'
                : 'bad-response'
      throw new JellyfinError(
        code,
        `Jellyfin answered ${response.status} for ${path.split('?')[0]}`,
        response.status,
      )
    }
    return response
  }

  async #json<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
    const response = await this.#request(path, init)
    try {
      return (await response.json()) as T
    } catch {
      throw new JellyfinError(
        'bad-response',
        `Jellyfin sent invalid JSON for ${path.split('?')[0]}`,
      )
    }
  }
}

/** Parses "10.11.11" / "12.4.0" and checks it against the minimum we support. */
export function isSupportedVersion(version: string | null | undefined): boolean {
  const match = /^(\d+)\.(\d+)/.exec(version ?? '')
  if (!match) return false
  const major = Number(match[1])
  const minor = Number(match[2])
  return (
    major > MIN_SUPPORTED_VERSION.major ||
    (major === MIN_SUPPORTED_VERSION.major && minor >= MIN_SUPPORTED_VERSION.minor)
  )
}

/** What both clip deliveries share (D43, D62). */
export interface ClipStreamOptions {
  mediaSourceId: string
  startSeconds: number
  deviceId: string
  playSessionId: string
  apiKey?: string
  audioStreamIndex?: number
  /** Keep the browser-friendly picture as is (only the audio changes): a cheap remux. */
  copyVideo?: boolean
}

/** H.264 + stereo AAC: a 720p, 2 Mb/s picture unless it can be copied. */
function clipStreamParams(options: ClipStreamOptions): URLSearchParams {
  const params = new URLSearchParams({
    mediaSourceId: options.mediaSourceId,
    videoCodec: 'h264',
    audioCodec: 'aac',
  })
  if (options.copyVideo) {
    params.set('allowVideoStreamCopy', 'true')
  } else {
    params.set('maxWidth', '1280')
    params.set('maxHeight', '720')
    params.set('videoBitRate', '2000000')
  }
  params.set('audioBitRate', '128000')
  params.set('maxAudioChannels', '2')
  if (options.audioStreamIndex !== undefined)
    params.set('audioStreamIndex', String(options.audioStreamIndex))
  params.set('deviceId', options.deviceId)
  params.set('playSessionId', options.playSessionId)
  return params
}

function withApiKey(base: string, params: URLSearchParams, options: ClipStreamOptions): string {
  if (options.apiKey) params.set('ApiKey', options.apiKey)
  return `${base}?${params}`
}
