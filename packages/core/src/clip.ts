import type { MediaSourceInfo } from './jellyfin/dto.ts'

/**
 * Teaser clips taken from the media itself, the third rung of the teaser ladder (D6, D19).
 * No ffmpeg on our side: when the browser can play the file as-is we stream it and seek (zero server load);
 * otherwise Jellyfin transcodes a short, low-bitrate window starting at the chosen point.
 */

export const CLIP_DURATION_SECONDS = 25

/** `direct`: the file itself, seeked. `transcode`: progressive MP4 from the start point. `hls`: Safari/iOS (D64). */
export type ClipMode = 'direct' | 'transcode' | 'hls'

/** Response of `GET /api/items/:id/clip`. */
export interface ClipInfo {
  url: string
  /** Where the clip begins in the media timeline (direct and HLS seek there; a progressive transcode starts there). */
  startSeconds: number
  durationSeconds: number
  mode: ClipMode
}

const FEATURE_LENGTH_SECONDS = 45 * 60

/**
 * Spoiler-safe start point (D19): 12% into a feature (≥ 45 min, so always past the first 5 minutes of logos and
 * openings), 15% into a short (past its title card). Never past 40%, and always leaving room for the whole clip.
 */
export function clipStartSeconds(runtimeSeconds: number): number {
  if (!Number.isFinite(runtimeSeconds) || runtimeSeconds <= CLIP_DURATION_SECONDS) return 0
  const share = runtimeSeconds >= FEATURE_LENGTH_SECONDS ? 0.12 : 0.15
  const ceiling = Math.max(
    0,
    Math.min(0.4 * runtimeSeconds, runtimeSeconds - CLIP_DURATION_SECONDS),
  )
  return Math.round(Math.min(share * runtimeSeconds, ceiling))
}

const BROWSER_CONTAINERS = new Set(['mp4', 'm4v', 'mov', 'webm'])
const BROWSER_VIDEO_CODECS = new Set(['h264', 'avc', 'vp8', 'vp9', 'av1'])
const BROWSER_AUDIO_CODECS = new Set(['aac', 'mp3', 'opus', 'vorbis'])

/**
 * Conservative check that every major browser can play this file directly (no HEVC, no 10-bit H.264, no HDR,
 * no AC3/DTS audio). Anything doubtful goes through Jellyfin's transcoder instead.
 */
export function isBrowserPlayable(source: MediaSourceInfo): boolean {
  if (source.IsRemote || (source.Protocol && source.Protocol !== 'File')) return false
  if (source.SupportsDirectStream === false && source.SupportsDirectPlay === false) return false
  const containers = (source.Container ?? '').toLowerCase().split(',')
  if (!containers.some((c) => BROWSER_CONTAINERS.has(c.trim()))) return false
  const streams = source.MediaStreams ?? []
  const video = streams.find((s) => s.Type === 'Video')
  if (!video || !BROWSER_VIDEO_CODECS.has((video.Codec ?? '').toLowerCase())) return false
  if ((video.Codec ?? '').toLowerCase() === 'h264' && (video.BitDepth ?? 8) > 8) return false
  if (video.VideoRange && video.VideoRange !== 'SDR') return false
  const audio = streams.filter((s) => s.Type === 'Audio')
  const defaultAudio = audio.find((s) => s.IsDefault) ?? audio[0]
  return !defaultAudio || BROWSER_AUDIO_CODECS.has((defaultAudio.Codec ?? '').toLowerCase())
}
