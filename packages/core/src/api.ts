import type { PlayMethod } from './jellyfin/dto.ts'
import type { BrowserCapabilities } from './playback/deviceProfile.ts'

/** Response shapes of our own `/api` (shared by the Hono server and the SPA). */

export interface SessionView {
  user: { id: string; name: string }
  server: { id: string; name: string; publicUrl: string }
}

export interface ServerProbe {
  /** Normalised URL when the user typed it; null when the deployment is locked to a server. */
  url: string | null
  locked: boolean
  name: string
  version: string | null | undefined
  quickConnect: boolean
}

export interface QuickConnectStart {
  code: string
  expiresIn: number
}

export type QuickConnectPoll =
  | { status: 'pending' }
  | { status: 'authenticated'; session: SessionView }

/** Error codes the API returns in `{ error }`. */
export type ApiErrorCode =
  | 'unauthenticated'
  | 'session_expired'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'unsupported_version'
  | 'quick_connect_disabled'
  | 'expired'
  | 'jellyfin_unreachable'
  | 'jellyfin_error'
  | 'server_required'
  | 'server_invalid'
  | 'server_unsupported_protocol'
  | 'server_credentials'
  | 'server_https_required'
  | 'server_private_network'
  | 'not_found'
  | 'invalid_request'
  | 'no_compatible_stream'
  | 'playback_not_allowed'
  | 'already_host'
  | 'too_many_guests'
  | 'related_disabled'
  | 'related_unavailable'
  | 'csrf'
  | 'internal'

// ---- in-app playback (D51–D56) ------------------------------------------------------------------

/** What "Play" resolves to: the movie itself, or the episode to watch next for a series. */
export interface PlayTarget {
  /** Movie or episode id: the item that is actually played and reported. */
  id: string
  kind: 'movie' | 'episode'
  /** Movie title, or episode name. */
  title: string
  seriesId?: string
  seriesTitle?: string
  season?: number
  episode?: number
  runtimeSeconds?: number
  /** Saved resume position, 0 when none. */
  resumeSeconds: number
  played: boolean
  backdrop?: { itemId: string; tag?: string }
  poster?: { itemId: string; tag?: string }
}

/** Browser → our server: ask Jellyfin how to play an item on this device. */
export interface PlaybackRequest {
  capabilities: BrowserCapabilities
  /** Bits per second; omitted means "Auto". */
  maxBitrate?: number
  mediaSourceId?: string
  audioStreamIndex?: number
  /** -1 turns subtitles off; omitted lets Jellyfin apply the user's preferences. */
  subtitleStreamIndex?: number
  /** false forces a remux/transcode, e.g. to switch audio track (browsers can't inside a file). */
  allowDirectPlay?: boolean
}

export interface AudioTrack {
  index: number
  label: string
  language?: string
  isDefault: boolean
}

export interface SubtitleTrack {
  index: number
  label: string
  language?: string
  isDefault: boolean
  isForced: boolean
  /** external: a WebVTT side file the player can switch instantly. burn-in: drawn into the video by a transcode. */
  delivery: 'external' | 'burn-in'
  url?: string
}

export interface PlaybackSession {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  playMethod: PlayMethod
  /** file: the original file (Range requests, seekable). hls: Jellyfin's HLS. progressive: a transcoded MP4. */
  stream: { url: string; protocol: 'file' | 'hls' | 'progressive' }
  durationSeconds?: number
  audioTracks: AudioTrack[]
  subtitleTracks: SubtitleTrack[]
  audioStreamIndex?: number
  /** -1 when off. */
  subtitleStreamIndex: number
}

export type PlaybackEventName =
  | 'timeupdate'
  | 'pause'
  | 'unpause'
  | 'seek'
  | 'volumechange'
  | 'audiotrackchange'
  | 'subtitletrackchange'

/** Browser → our server → Jellyfin `/Sessions/Playing*`. Never sent for teasers (D19). */
export interface PlaybackReport {
  itemId: string
  mediaSourceId: string
  playSessionId: string
  playMethod: PlayMethod
  positionSeconds: number
  isPaused: boolean
  isMuted: boolean
  audioStreamIndex?: number
  subtitleStreamIndex?: number
  event?: PlaybackEventName
  /** Stopped reports only: playback ended on an error. */
  failed?: boolean
}
