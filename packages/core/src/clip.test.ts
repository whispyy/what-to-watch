import { describe, expect, it } from 'vitest'
import { CLIP_DURATION_SECONDS, clipStartSeconds, isBrowserPlayable } from './clip.ts'
import type { MediaSourceInfo } from './jellyfin/dto.ts'

describe('clipStartSeconds (spoiler-safe start, D19)', () => {
  it('starts features 12% in, which is always past the first 5 minutes', () => {
    expect(clipStartSeconds(120 * 60)).toBe(864) // 2 h → 14:24
    expect(clipStartSeconds(45 * 60)).toBe(324) // shortest feature → 5:24
  })

  it('never goes past 40% of the runtime and always leaves room for the whole clip', () => {
    for (const minutes of [3, 4, 8, 12, 25, 45, 90, 180]) {
      const runtime = minutes * 60
      const start = clipStartSeconds(runtime)
      expect(start).toBeLessThanOrEqual(0.4 * runtime)
      expect(start + CLIP_DURATION_SECONDS).toBeLessThanOrEqual(runtime)
    }
  })

  it('starts shorts proportionally (past the title card) and handles tiny or invalid runtimes', () => {
    expect(clipStartSeconds(10 * 60)).toBe(90) // 15% of a 10-min short
    expect(clipStartSeconds(20)).toBe(0)
    expect(clipStartSeconds(Number.NaN)).toBe(0)
  })
})

const source = (
  overrides: Partial<MediaSourceInfo> = {},
  video = 'h264',
  audio = 'aac',
): MediaSourceInfo => ({
  Id: 'ms',
  Container: 'mov,mp4,m4a,3gp,3g2,mj2',
  Protocol: 'File',
  IsRemote: false,
  SupportsDirectPlay: true,
  SupportsDirectStream: true,
  MediaStreams: [
    { Type: 'Video', Codec: video, BitDepth: 8, VideoRange: 'SDR' },
    { Type: 'Audio', Codec: audio, IsDefault: true },
  ],
  ...overrides,
})

describe('isBrowserPlayable', () => {
  it('accepts H.264/AAC MP4 (Jellyfin reports mp4 as a container list) and VP9/Opus WebM', () => {
    expect(isBrowserPlayable(source())).toBe(true)
    expect(isBrowserPlayable(source({ Container: 'webm' }, 'vp9', 'opus'))).toBe(true)
  })

  it('accepts video without an audio track', () => {
    expect(
      isBrowserPlayable(
        source({
          MediaStreams: [{ Type: 'Video', Codec: 'h264', BitDepth: 8, VideoRange: 'SDR' }],
        }),
      ),
    ).toBe(true)
  })

  it.each([
    ['MKV container', source({ Container: 'mkv' })],
    ['HEVC video', source({}, 'hevc')],
    ['AC3 audio', source({}, 'h264', 'ac3')],
    [
      '10-bit H.264',
      source({ MediaStreams: [{ Type: 'Video', Codec: 'h264', BitDepth: 10, VideoRange: 'SDR' }] }),
    ],
    [
      'HDR',
      source({ MediaStreams: [{ Type: 'Video', Codec: 'h264', BitDepth: 8, VideoRange: 'HDR' }] }),
    ],
    ['remote stream', source({ IsRemote: true })],
    ['no video stream', source({ MediaStreams: [{ Type: 'Audio', Codec: 'aac' }] })],
  ])('refuses %s (transcode instead)', (_label, input) => {
    expect(isBrowserPlayable(input)).toBe(false)
  })
})
