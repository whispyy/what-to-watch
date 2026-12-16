import type { CodecProfile, DeviceProfile, DirectPlayProfile } from '../jellyfin/dto.ts'

/**
 * Builds the Jellyfin DeviceProfile for in-app playback (D51) from what the browser says it can decode.
 * The browser only sends these booleans; the profile itself is built here, on our server, so a client can't send
 * the server an arbitrary profile. Written from Jellyfin's documented profile model, not from jellyfin-web's
 * GPL code (Jellyfin API research §6.3).
 */

export interface BrowserCapabilities {
  /** `video/mp4` H.265 (hvc1) direct play. */
  hevc: boolean
  av1: boolean
  vp9: boolean
  webm: boolean
  /** Matroska direct play (Chromium on some platforms). Safari never. */
  mkv: boolean
  ac3: boolean
  eac3: boolean
  flac: boolean
  opus: boolean
  /** HDR display and decoder: HDR10/HLG files can direct-play instead of being tone-mapped. */
  hdr: boolean
  /** Any HLS path works (native or Media Source Extensions). */
  hls: boolean
  /** Native HLS (Apple WebKit). Changes segment rules and allows Dolby audio in HLS. */
  nativeHls: boolean
  /** H.265 inside HLS (native, or MSE support for hvc1). */
  hlsHevc: boolean
  /** Audio channels to ask for when transcoding: 2 on phones, 6 elsewhere. */
  maxAudioChannels: 2 | 6
}

export const CAPABILITY_FLAGS = [
  'hevc',
  'av1',
  'vp9',
  'webm',
  'mkv',
  'ac3',
  'eac3',
  'flac',
  'opus',
  'hdr',
  'hls',
  'nativeHls',
  'hlsHevc',
] as const satisfies ReadonlyArray<keyof BrowserCapabilities>

/** "Auto" quality: high enough that any local file direct-plays when the codecs allow it. */
export const MAX_BITRATE_AUTO = 120_000_000
export const MIN_BITRATE = 500_000

/** Validates capabilities received from a browser. Unknown keys are ignored; anything malformed yields null. */
export function parseCapabilities(input: unknown): BrowserCapabilities | null {
  if (typeof input !== 'object' || input === null) return null
  const record = input as Record<string, unknown>
  const caps: Partial<BrowserCapabilities> = {}
  for (const flag of CAPABILITY_FLAGS) {
    if (typeof record[flag] !== 'boolean') return null
    caps[flag] = record[flag]
  }
  if (record.maxAudioChannels !== 2 && record.maxAudioChannels !== 6) return null
  caps.maxAudioChannels = record.maxAudioChannels
  return caps as BrowserCapabilities
}

function list(...codecs: Array<string | false>): string {
  return codecs.filter((codec): codec is string => Boolean(codec)).join(',')
}

export function buildDeviceProfile(caps: BrowserCapabilities, maxBitrate: number): DeviceProfile {
  const bitrate = Math.max(MIN_BITRATE, Math.min(maxBitrate, MAX_BITRATE_AUTO))
  const videoCodecs = list('h264', caps.hevc && 'hevc', caps.av1 && 'av1')
  const audioCodecs = list(
    'aac',
    'mp3',
    caps.ac3 && 'ac3',
    caps.eac3 && 'eac3',
    caps.flac && 'flac',
    caps.opus && 'opus',
  )

  const directPlay: DirectPlayProfile[] = [
    { Type: 'Video', Container: 'mp4,m4v,mov', VideoCodec: videoCodecs, AudioCodec: audioCodecs },
  ]
  if (caps.webm) {
    directPlay.push({
      Type: 'Video',
      Container: 'webm',
      VideoCodec: list('vp8', caps.vp9 && 'vp9', caps.av1 && 'av1'),
      AudioCodec: 'opus,vorbis',
    })
  }
  if (caps.mkv) {
    directPlay.push({
      Type: 'Video',
      Container: 'mkv',
      VideoCodec: list(videoCodecs, caps.vp9 && 'vp9'),
      AudioCodec: list(audioCodecs, 'vorbis'),
    })
  }

  const hdrRanges = caps.hdr ? 'SDR|HDR10|HLG' : 'SDR'
  const codecProfiles: CodecProfile[] = [
    {
      // Browsers decode 8-bit SDR progressive H.264 in these profiles; anything else gets transcoded.
      Type: 'Video',
      Codec: 'h264',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoProfile',
          Value: 'high|main|baseline|constrained baseline',
          IsRequired: false,
        },
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
        { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: 'SDR', IsRequired: false },
        { Condition: 'NotEquals', Property: 'IsInterlaced', Value: 'true', IsRequired: false },
      ],
    },
  ]
  if (caps.hevc) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'hevc',
      Conditions: [
        {
          Condition: 'EqualsAny',
          Property: 'VideoProfile',
          Value: 'main|main 10',
          IsRequired: false,
        },
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '10', IsRequired: false },
        { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: hdrRanges, IsRequired: false },
      ],
    })
  }
  if (caps.av1) {
    codecProfiles.push({
      Type: 'Video',
      Codec: 'av1',
      Conditions: [
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '10', IsRequired: false },
        { Condition: 'EqualsAny', Property: 'VideoRangeType', Value: hdrRanges, IsRequired: false },
      ],
    })
  }

  return {
    Name: 'What to Watch',
    MaxStreamingBitrate: bitrate,
    MaxStaticBitrate: bitrate,
    MusicStreamingTranscodingBitrate: 384_000,
    DirectPlayProfiles: directPlay,
    TranscodingProfiles: caps.hls
      ? [
          {
            // fMP4 HLS: plays natively on Apple and through hls.js elsewhere without transmuxing.
            // The first codec is the transcode target; the others may be stream-copied (a cheap remux).
            Type: 'Video',
            Container: 'mp4',
            Protocol: 'hls',
            Context: 'Streaming',
            VideoCodec: list('h264', caps.hlsHevc && 'hevc'),
            AudioCodec: list(
              'aac',
              caps.nativeHls && caps.ac3 && 'ac3',
              caps.nativeHls && caps.eac3 && 'eac3',
            ),
            MaxAudioChannels: String(caps.maxAudioChannels),
            MinSegments: caps.nativeHls ? 2 : 1,
            BreakOnNonKeyFrames: !caps.nativeHls,
            EnableSubtitlesInManifest: false,
            CopyTimestamps: false,
          },
        ]
      : [
          {
            // No HLS at all (rare): progressive MP4, which can't seek without restarting the stream.
            Type: 'Video',
            Container: 'mp4',
            Protocol: 'http',
            Context: 'Streaming',
            VideoCodec: 'h264',
            AudioCodec: 'aac',
            MaxAudioChannels: String(caps.maxAudioChannels),
          },
        ],
    ContainerProfiles: [],
    CodecProfiles: codecProfiles,
    // Text subtitles are delivered as WebVTT side files (the server converts SRT/ASS); picture-based ones
    // (PGS, VobSub) can only be burned in, which forces a transcode, so that only happens when chosen.
    SubtitleProfiles: [
      ...['vtt', 'webvtt', 'srt', 'subrip', 'ass', 'ssa', 'mov_text'].map((Format) => ({
        Format,
        Method: 'External' as const,
      })),
      ...['pgssub', 'pgs', 'dvdsub', 'dvbsub', 'vobsub', 'sub'].map((Format) => ({
        Format,
        Method: 'Encode' as const,
      })),
    ],
  }
}
