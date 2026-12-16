import { describe, expect, it } from 'vitest'
import type { MediaSourceInfo, PlaybackInfoResponse } from '../jellyfin/dto.ts'
import {
  applyPlayState,
  chooseStream,
  parsePlaybackReport,
  proxiedTranscodePath,
  type SessionUrls,
  stripPlaylistApiKeys,
  toPlaybackSession,
  toPlayTarget,
  toProgressInfo,
} from './session.ts'

const ITEM = 'a1b2c3d4e5f60718293a4b5c6d7e8f90'
const SOURCE = 'ffeeddccbbaa99887766554433221100'

const urls: SessionUrls = {
  file: (ms) => `/api/video/${ITEM}?ms=${ms}`,
  transcode: (url) => proxiedTranscodePath(url) ?? 'invalid',
  subtitle: (ms, index) => `/api/subtitles/${ITEM}/${ms}/${index}.vtt`,
}

function source(overrides: Partial<MediaSourceInfo> = {}): MediaSourceInfo {
  return {
    Id: SOURCE,
    Container: 'mkv',
    RunTimeTicks: 2 * 3600 * 10_000_000,
    SupportsDirectPlay: false,
    SupportsDirectStream: true,
    SupportsTranscoding: true,
    TranscodingUrl: `/videos/${ITEM}/master.m3u8?DeviceId=wtw-1&MediaSourceId=${SOURCE}&PlaySessionId=ps1&ApiKey=secret-token&VideoCodec=h264`,
    TranscodingSubProtocol: 'hls',
    DefaultAudioStreamIndex: 1,
    DefaultSubtitleStreamIndex: 3,
    MediaStreams: [
      { Type: 'Video', Index: 0, Codec: 'hevc' },
      {
        Type: 'Audio',
        Index: 1,
        Codec: 'eac3',
        Language: 'eng',
        DisplayTitle: 'English - EAC3 - 5.1',
      },
      { Type: 'Audio', Index: 2, Codec: 'aac', Language: 'fre', DisplayTitle: 'Français - AAC' },
      {
        Type: 'Subtitle',
        Index: 3,
        Codec: 'subrip',
        Language: 'eng',
        DeliveryMethod: 'External',
        IsTextSubtitleStream: true,
        DisplayTitle: 'English',
      },
      {
        Type: 'Subtitle',
        Index: 4,
        Codec: 'PGSSUB',
        Language: 'fre',
        IsForced: true,
        DeliveryMethod: 'Encode',
        IsTextSubtitleStream: false,
      },
      { Type: 'Subtitle', Index: 5, Codec: 'ass', Title: 'Signs' },
    ],
    ...overrides,
  }
}

function response(src: MediaSourceInfo): PlaybackInfoResponse {
  return { MediaSources: [src], PlaySessionId: 'ps1' }
}

describe('chooseStream', () => {
  it('prefers the original file, then the server-prepared stream, then a direct stream', () => {
    expect(chooseStream(source({ SupportsDirectPlay: true }))).toEqual({
      method: 'DirectPlay',
      protocol: 'file',
    })
    expect(chooseStream(source())).toEqual({ method: 'Transcode', protocol: 'hls' })
    expect(chooseStream(source({ TranscodingUrl: null }))).toEqual({
      method: 'DirectStream',
      protocol: 'file',
    })
    expect(chooseStream(source({ TranscodingUrl: null, SupportsDirectStream: false }))).toBeNull()
  })
})

describe('toPlaybackSession', () => {
  it('maps a transcode to a token-free HLS URL behind our server, with tracks', () => {
    const result = toPlaybackSession(ITEM, response(source()), urls)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const { session } = result
    expect(session.stream).toEqual({
      protocol: 'hls',
      url: `/api/hls/${ITEM}/master.m3u8?DeviceId=wtw-1&MediaSourceId=${SOURCE}&PlaySessionId=ps1&VideoCodec=h264`,
    })
    expect(session.stream.url).not.toMatch(/secret-token/)
    expect(session.playMethod).toBe('Transcode')
    expect(session.durationSeconds).toBe(7200)
    expect(session.audioTracks.map((t) => [t.index, t.label, t.isDefault])).toEqual([
      [1, 'English - EAC3 - 5.1', true],
      [2, 'Français - AAC', false],
    ])
    expect(session.subtitleTracks).toEqual([
      expect.objectContaining({
        index: 3,
        delivery: 'external',
        isDefault: true,
        url: `/api/subtitles/${ITEM}/${SOURCE}/3.vtt`,
      }),
      expect.objectContaining({ index: 4, delivery: 'burn-in', isForced: true, url: undefined }),
      expect.objectContaining({ index: 5, label: 'Signs', delivery: 'external' }),
    ])
    expect(session.audioStreamIndex).toBe(1)
    expect(session.subtitleStreamIndex).toBe(3)
  })

  it('uses the original file for direct play and keeps the requested track choices', () => {
    const result = toPlaybackSession(ITEM, response(source({ SupportsDirectPlay: true })), urls, {
      audioStreamIndex: 2,
      subtitleStreamIndex: -1,
    })
    expect(result.ok && result.session.stream).toEqual({
      protocol: 'file',
      url: `/api/video/${ITEM}?ms=${SOURCE}`,
    })
    expect(result.ok && result.session.audioStreamIndex).toBe(2)
    expect(result.ok && result.session.subtitleStreamIndex).toBe(-1)
  })

  it('reports why Jellyfin refused', () => {
    expect(toPlaybackSession(ITEM, { MediaSources: [], ErrorCode: 'NotAllowed' }, urls)).toEqual({
      ok: false,
      error: 'playback_not_allowed',
    })
    expect(
      toPlaybackSession(ITEM, { MediaSources: [source()], ErrorCode: 'NoCompatibleStream' }, urls),
    ).toEqual({ ok: false, error: 'no_compatible_stream' })
    expect(toPlaybackSession(ITEM, { MediaSources: [source()] }, urls)).toEqual({
      ok: false,
      error: 'no_compatible_stream',
    })
  })
})

describe('HLS token hygiene (proxy mode)', () => {
  it('rewrites only Jellyfin transcoding paths', () => {
    expect(proxiedTranscodePath(`/Videos/${ITEM}/stream.mp4?api_key=x&Static=false`)).toBe(
      `/api/hls/${ITEM}/stream.mp4?Static=false`,
    )
    expect(proxiedTranscodePath('/Users/x/Items')).toBeNull()
    expect(proxiedTranscodePath(`https://evil.example/videos/${ITEM}/master.m3u8`)).toBeNull()
  })

  it('strips the token from every playlist URI, including attribute URIs', () => {
    const playlist = [
      '#EXTM3U',
      '#EXT-X-MAP:URI="hls1/main/-1.mp4?DeviceId=d&ApiKey=secret&PlaySessionId=p"',
      '#EXTINF:6.0,',
      'hls1/main/0.mp4?ApiKey=secret&DeviceId=d',
      'main.m3u8?DeviceId=d&api_key=secret',
      '#EXT-X-ENDLIST',
    ].join('\n')
    const clean = stripPlaylistApiKeys(playlist)
    expect(clean).not.toMatch(/secret/)
    expect(clean).toContain('#EXT-X-MAP:URI="hls1/main/-1.mp4?DeviceId=d&PlaySessionId=p"')
    expect(clean).toContain('hls1/main/0.mp4?DeviceId=d')
    expect(clean).toContain('main.m3u8?DeviceId=d')
  })
})

describe('progress reports', () => {
  const valid = {
    itemId: ITEM,
    mediaSourceId: SOURCE,
    playSessionId: 'ps1',
    playMethod: 'Transcode',
    positionSeconds: 754.2,
    isPaused: false,
    isMuted: false,
    subtitleStreamIndex: -1,
    event: 'pause',
  }

  it('accepts a well-formed report and always sends a position to Jellyfin', () => {
    const report = parsePlaybackReport(valid)
    expect(report).not.toBeNull()
    if (!report) return
    expect(toProgressInfo(report)).toMatchObject({
      ItemId: ITEM,
      PositionTicks: 7_542_000_000,
      PlayMethod: 'Transcode',
      SubtitleStreamIndex: -1,
      EventName: 'pause',
      CanSeek: true,
    })
  })

  it('rejects malformed reports', () => {
    expect(parsePlaybackReport({ ...valid, itemId: '../Users' })).toBeNull()
    expect(parsePlaybackReport({ ...valid, positionSeconds: -1 })).toBeNull()
    expect(parsePlaybackReport({ ...valid, positionSeconds: Number.NaN })).toBeNull()
    expect(parsePlaybackReport({ ...valid, playMethod: 'Stream' })).toBeNull()
    expect(parsePlaybackReport({ ...valid, event: 'rewind' })).toBeNull()
    expect(parsePlaybackReport({ ...valid, audioStreamIndex: 1.5 })).toBeNull()
    expect(parsePlaybackReport({ ...valid, playSessionId: 'a b' })).toBeNull()
  })
})

describe('applyPlayState (Jellyfin resume rules)', () => {
  it('ignores the first 5 %, marks played past 90 %, and saves a resume point in between', () => {
    expect(applyPlayState(60, 6000)).toEqual({ resumeSeconds: 0, played: false })
    expect(applyPlayState(2400, 6000)).toEqual({ resumeSeconds: 2400, played: false })
    expect(applyPlayState(5500, 6000)).toEqual({ resumeSeconds: 0, played: true })
    expect(applyPlayState(5999.5, 6000)).toEqual({ resumeSeconds: 0, played: true })
  })

  it('marks short items played instead of saving a resume point', () => {
    expect(applyPlayState(120, 240)).toEqual({ resumeSeconds: 0, played: true })
  })
})

describe('toPlayTarget', () => {
  it('describes an episode with its series artwork', () => {
    const target = toPlayTarget({
      Id: ITEM,
      Type: 'Episode',
      Name: 'Pilot',
      SeriesId: SOURCE,
      SeriesName: 'Signal Fire',
      ParentIndexNumber: 1,
      IndexNumber: 2,
      RunTimeTicks: 3000 * 10_000_000,
      ParentBackdropItemId: SOURCE,
      ParentBackdropImageTags: ['bd'],
      SeriesPrimaryImageTag: 'pt',
      UserData: { PlaybackPositionTicks: 600 * 10_000_000, Played: false },
    })
    expect(target).toEqual({
      id: ITEM,
      kind: 'episode',
      title: 'Pilot',
      seriesId: SOURCE,
      seriesTitle: 'Signal Fire',
      season: 1,
      episode: 2,
      runtimeSeconds: 3000,
      resumeSeconds: 600,
      played: false,
      backdrop: { itemId: SOURCE, tag: 'bd' },
      poster: { itemId: SOURCE, tag: 'pt' },
    })
  })

  it('refuses things that cannot be played directly', () => {
    expect(toPlayTarget({ Id: ITEM, Type: 'Series' })).toBeNull()
  })
})
