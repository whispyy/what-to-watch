import { describe, expect, it } from 'vitest'
import {
  type BrowserCapabilities,
  buildDeviceProfile,
  MAX_BITRATE_AUTO,
  parseCapabilities,
} from './deviceProfile.ts'

const chrome: BrowserCapabilities = {
  hevc: false,
  av1: true,
  vp9: true,
  webm: true,
  mkv: false,
  ac3: false,
  eac3: false,
  flac: true,
  opus: true,
  hdr: false,
  hls: true,
  nativeHls: false,
  hlsHevc: false,
  maxAudioChannels: 6,
}

const iphone: BrowserCapabilities = {
  ...chrome,
  hevc: true,
  av1: false,
  vp9: false,
  webm: false,
  ac3: true,
  eac3: true,
  opus: false,
  hdr: true,
  nativeHls: true,
  hlsHevc: true,
  maxAudioChannels: 2,
}

describe('buildDeviceProfile', () => {
  it('direct-plays MP4 with the codecs the browser reported, and never claims HEVC it cannot decode', () => {
    const profile = buildDeviceProfile(chrome, MAX_BITRATE_AUTO)
    const mp4 = profile.DirectPlayProfiles.find((p) => p.Container.includes('mp4'))
    expect(mp4?.VideoCodec).toBe('h264,av1')
    expect(mp4?.AudioCodec).toBe('aac,mp3,flac,opus')
    expect(profile.DirectPlayProfiles.some((p) => p.Container === 'mkv')).toBe(false)
    expect(profile.CodecProfiles.some((p) => p.Codec === 'hevc')).toBe(false)
  })

  it('transcodes to fMP4 HLS with H.264/AAC first, so Jellyfin can remux what the browser accepts', () => {
    const [hls] = buildDeviceProfile(chrome, MAX_BITRATE_AUTO).TranscodingProfiles
    expect(hls).toMatchObject({
      Protocol: 'hls',
      Container: 'mp4',
      VideoCodec: 'h264',
      AudioCodec: 'aac',
      MaxAudioChannels: '6',
      BreakOnNonKeyFrames: true,
    })
  })

  it('lets Apple devices stream-copy HEVC and Dolby audio in HLS, with stereo on phones', () => {
    const profile = buildDeviceProfile(iphone, MAX_BITRATE_AUTO)
    const [hls] = profile.TranscodingProfiles
    expect(hls?.VideoCodec).toBe('h264,hevc')
    expect(hls?.AudioCodec).toBe('aac,ac3,eac3')
    expect(hls?.MaxAudioChannels).toBe('2')
    expect(hls?.BreakOnNonKeyFrames).toBe(false)
    const hevc = profile.CodecProfiles.find((p) => p.Codec === 'hevc')
    expect(hevc?.Conditions.find((c) => c.Property === 'VideoRangeType')?.Value).toBe(
      'SDR|HDR10|HLG',
    )
  })

  it('keeps 10-bit or HDR H.264 off the direct-play path (browsers show it wrong or not at all)', () => {
    const h264 = buildDeviceProfile(chrome, MAX_BITRATE_AUTO).CodecProfiles.find(
      (p) => p.Codec === 'h264',
    )
    expect(h264?.Conditions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ Property: 'VideoBitDepth', Value: '8' }),
        expect.objectContaining({ Property: 'VideoRangeType', Value: 'SDR' }),
      ]),
    )
  })

  it('burns in picture subtitles only, and delivers text subtitles as side files', () => {
    const { SubtitleProfiles } = buildDeviceProfile(chrome, MAX_BITRATE_AUTO)
    expect(SubtitleProfiles).toContainEqual({ Format: 'srt', Method: 'External' })
    expect(SubtitleProfiles).toContainEqual({ Format: 'ass', Method: 'External' })
    expect(SubtitleProfiles).toContainEqual({ Format: 'pgssub', Method: 'Encode' })
  })

  it('clamps the bitrate cap to a sane range', () => {
    expect(buildDeviceProfile(chrome, 10).MaxStreamingBitrate).toBe(500_000)
    expect(buildDeviceProfile(chrome, 4_000_000).MaxStreamingBitrate).toBe(4_000_000)
    expect(buildDeviceProfile(chrome, 10 ** 12).MaxStaticBitrate).toBe(MAX_BITRATE_AUTO)
  })
})

describe('parseCapabilities', () => {
  it('accepts exactly the expected booleans and channel counts', () => {
    expect(parseCapabilities({ ...chrome, extra: 'ignored' })).toEqual(chrome)
    expect(parseCapabilities({ ...chrome, hevc: 'yes' })).toBeNull()
    expect(parseCapabilities({ ...chrome, maxAudioChannels: 8 })).toBeNull()
    const { hls: _hls, ...missing } = chrome
    expect(parseCapabilities(missing)).toBeNull()
    expect(parseCapabilities(null)).toBeNull()
  })
})
