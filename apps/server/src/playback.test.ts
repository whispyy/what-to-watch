import type { BrowserCapabilities, LibraryItem, PlaybackSession, PlayTarget } from '@wtw/core'
import { FIXTURES, idFor } from '@wtw/mock-jellyfin'
import { describe, expect, it } from 'vitest'
import { setup } from './test-harness.ts'

/** In-app playback through our server, against the mock Jellyfin (D51–D54). */

const chrome: BrowserCapabilities = {
  hevc: false,
  av1: false,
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

const movie = (title: string) => idFor(`item:${title}`)
const episode = (series: string, n: number) =>
  idFor(`episode:${series}:S01E${String(n).padStart(2, '0')}`)
const minutes = (title: string) => FIXTURES.find((f) => f.title === title)?.minutes ?? 0

async function json<T>(res: Response): Promise<T> {
  expect(res.status, await res.clone().text()).toBeLessThan(300)
  return (await res.json()) as T
}

describe('play targets', () => {
  it('plays a movie itself, with its saved resume position', async () => {
    const { call, login } = setup()
    await login()
    const target = await json<PlayTarget>(await call(`/api/play/${movie('Cold Ledger')}`))
    expect(target).toMatchObject({ id: movie('Cold Ledger'), kind: 'movie', title: 'Cold Ledger' })
    expect(target.resumeSeconds).toBeCloseTo(0.4 * minutes('Cold Ledger') * 60, 0)
    expect(target.backdrop?.itemId).toBe(movie('Cold Ledger'))
  })

  it('resolves a series to the next episode: the next unplayed one, or S01E01 when nothing was watched', async () => {
    const { call, login } = setup()
    await login()
    // alice watched 35 % of Harbour Lights' 24 episodes → episodes 1–8 played (rounded), next is 9.
    const inProgress = await json<PlayTarget>(await call(`/api/play/${movie('Harbour Lights')}`))
    expect(inProgress).toMatchObject({
      kind: 'episode',
      seriesTitle: 'Harbour Lights',
      season: 1,
      episode: 9,
    })
    expect(inProgress.backdrop?.itemId).toBe(movie('Harbour Lights'))

    const { call: bobCall, login: bobLogin } = setup()
    await bobLogin('bob', 'bob')
    const fresh = await json<PlayTarget>(await bobCall(`/api/play/${movie('Harbour Lights')}`))
    expect(fresh.episode).toBe(1)
  })

  it('finds the following episode, and nothing after the last one', async () => {
    const { call, login } = setup()
    await login()
    const next = await json<PlayTarget>(
      await call(`/api/play/${episode('Harbour Lights', 9)}/next`),
    )
    expect(next.id).toBe(episode('Harbour Lights', 10))
    expect((await call(`/api/play/${movie('Cold Ledger')}/next`)).status).toBe(404)
  })
})

describe('playback sessions', () => {
  it('direct-plays a browser-friendly file from the original file through our proxy (Docker)', async () => {
    const { call, login, mock } = setup()
    await login()
    const session = await json<PlaybackSession>(
      await call(`/api/play/${movie('Low Earth')}/session`, {
        method: 'POST',
        body: { capabilities: chrome },
      }),
    )
    expect(session.playMethod).toBe('DirectPlay')
    expect(session.stream).toEqual({
      protocol: 'file',
      url: `/api/video/${movie('Low Earth')}?ms=${idFor('ms:item:Low Earth')}`,
    })
    expect(session.subtitleTracks.map((t) => [t.label, t.delivery])).toEqual([
      ['English - SUBRIP', 'external'],
      ['Français - ASS', 'external'],
    ])
    // The server built the DeviceProfile from the browser's capabilities.
    const [request] = mock.playbackInfoRequests()
    expect(request?.body.DeviceProfile.DirectPlayProfiles[0]?.VideoCodec).toBe('h264')
    expect(request?.body.EnableDirectPlay).toBe(true)
  })

  it('streams HLS for files the browser cannot play, without ever exposing the token', async () => {
    const { call, login, mock } = setup()
    await login()
    const session = await json<PlaybackSession>(
      await call(`/api/play/${movie('Dead Reckoning Bay')}/session`, {
        method: 'POST',
        body: { capabilities: chrome },
      }),
    )
    expect(session.playMethod).toBe('Transcode')
    expect(session.stream.protocol).toBe('hls')
    expect(session.stream.url).toMatch(/^\/api\/hls\/\w{32}\/master\.m3u8\?/)
    expect(session.stream.url).not.toMatch(/api_?key/i)
    expect(session.audioTracks).toHaveLength(2)
    expect(session.subtitleTracks.find((t) => t.isForced)?.delivery).toBe('burn-in')

    // master → main → init + segments, all through /api/hls with the token stripped from every playlist.
    const master = await call(session.stream.url)
    expect(master.headers.get('content-type')).toBe('application/vnd.apple.mpegurl')
    const masterText = await master.text()
    expect(masterText).not.toMatch(/api_?key/i)
    const mainUri = masterText.split('\n').find((line) => line.startsWith('main.m3u8'))
    const base = session.stream.url.slice(0, session.stream.url.lastIndexOf('/') + 1)
    const main = await (await call(`${base}${mainUri}`)).text()
    expect(main).not.toMatch(/api_?key/i)
    const segment = main.split('\n').find((line) => line.startsWith('hls1/main/0.mp4'))
    const bytes = await call(`${base}${segment}`)
    expect(bytes.status).toBe(200)
    expect(bytes.headers.get('content-type')).toBe('video/mp4')
    // Upstream, our server authenticated with the header instead.
    for (const request of mock.hlsRequests()) {
      expect(request.url).not.toMatch(/api_?key/i)
      expect(request.authorization).toMatch(/Token="/)
    }
  })

  it('forces a remux to switch audio track, and passes the bitrate cap to Jellyfin', async () => {
    const { call, login, mock } = setup()
    await login()
    const session = await json<PlaybackSession>(
      await call(`/api/play/${movie('Low Earth')}/session`, {
        method: 'POST',
        body: {
          capabilities: chrome,
          allowDirectPlay: false,
          audioStreamIndex: 1,
          maxBitrate: 4_000_000,
        },
      }),
    )
    expect(session.playMethod).toBe('Transcode')
    const [request] = mock.playbackInfoRequests()
    expect(request?.body).toMatchObject({
      EnableDirectPlay: false,
      AudioStreamIndex: 1,
      MaxStreamingBitrate: 4_000_000,
    })
  })

  it('serves text subtitles as WebVTT through our proxy', async () => {
    const { call, login } = setup()
    await login()
    const session = await json<PlaybackSession>(
      await call(`/api/play/${movie('Low Earth')}/session`, {
        method: 'POST',
        body: { capabilities: chrome },
      }),
    )
    const track = session.subtitleTracks[0]
    const vtt = await call(track?.url ?? '')
    expect(vtt.headers.get('content-type')).toMatch(/^text\/vtt/)
    expect(await vtt.text()).toMatch(/^WEBVTT/)
    expect(
      (await call(`/api/subtitles/${movie('Low Earth')}/x/../2.vtt`)).status,
    ).toBeGreaterThanOrEqual(400)
  })

  it('returns direct Jellyfin URLs carrying the token in direct media mode (Vercel), and disables the proxy', async () => {
    const { call, login } = setup({ target: 'vercel' })
    await login()
    const hls = await json<PlaybackSession>(
      await call(`/api/play/${movie('Dead Reckoning Bay')}/session`, {
        method: 'POST',
        body: { capabilities: chrome },
      }),
    )
    expect(hls.stream.url).toMatch(
      /^https:\/\/jellyfin\.test\/videos\/\w{32}\/master\.m3u8\?.*ApiKey=\w+/,
    )
    expect(hls.subtitleTracks[0]?.url).toMatch(
      /^https:\/\/jellyfin\.test\/Videos\/\w{32}\/\w{32}\/Subtitles\/3\/0\/Stream\.vtt\?ApiKey=\w+$/,
    )
    expect((await call(`/api/hls/${movie('Dead Reckoning Bay')}/master.m3u8`)).status).toBe(404)
  })

  it('validates requests', async () => {
    const { call, login } = setup()
    await login()
    const url = `/api/play/${movie('Low Earth')}/session`
    expect((await call(url, { method: 'POST', body: {} })).status).toBe(400)
    expect(
      (await call(url, { method: 'POST', body: { capabilities: { ...chrome, hls: 'yes' } } }))
        .status,
    ).toBe(400)
    expect(
      (await call(url, { method: 'POST', body: { capabilities: chrome, audioStreamIndex: -3 } }))
        .status,
    ).toBe(400)
    expect(
      (await call(url, { method: 'POST', body: { capabilities: chrome }, csrf: false })).status,
    ).toBe(403)
    expect((await call('/api/hls/not-an-id/master.m3u8')).status).toBe(400)
    expect((await call(`/api/hls/${movie('Low Earth')}/..%2F..%2FUsers`)).status).toBe(400)
  })

  it('requires a session', async () => {
    const { call } = setup()
    for (const path of [
      `/api/play/${movie('Low Earth')}`,
      `/api/hls/${movie('Low Earth')}/master.m3u8`,
      `/api/subtitles/${movie('Low Earth')}/abc/2.vtt`,
    ]) {
      expect((await call(path)).status).toBe(401)
    }
    expect((await call('/api/playback/progress', { method: 'POST', body: {} })).status).toBe(401)
  })
})

describe('progress sync', () => {
  async function play(title: string) {
    const harness = setup()
    await harness.login()
    const session = await json<PlaybackSession>(
      await harness.call(`/api/play/${movie(title)}/session`, {
        method: 'POST',
        body: { capabilities: chrome },
      }),
    )
    const report = (positionSeconds: number, extra: Record<string, unknown> = {}) => ({
      itemId: session.itemId,
      mediaSourceId: session.mediaSourceId,
      playSessionId: session.playSessionId,
      playMethod: session.playMethod,
      positionSeconds,
      isPaused: false,
      isMuted: false,
      ...extra,
    })
    return { ...harness, session, report }
  }

  async function libraryItem(library: () => Promise<LibraryItem[]>, id: string) {
    return (await library()).find((item) => item.id === id)
  }

  it('relays start/progress/stopped to Jellyfin, which saves a resume point', async () => {
    const { call, mock, report, library } = await play('Low Earth')
    const position = 0.5 * minutes('Low Earth') * 60
    expect((await call('/api/playback/start', { method: 'POST', body: report(0) })).status).toBe(
      204,
    )
    expect(
      (
        await call('/api/playback/progress', {
          method: 'POST',
          body: report(position, { event: 'pause', isPaused: true }),
        })
      ).status,
    ).toBe(204)
    expect(
      (await call('/api/playback/stopped', { method: 'POST', body: report(position) })).status,
    ).toBe(204)

    expect(mock.reports().map((r) => r.event)).toEqual(['start', 'progress', 'stopped'])
    const stopped = mock.reports().at(-1)?.body
    expect(stopped?.PositionTicks).toBe(Math.round(position * 10_000_000))
    const item = await libraryItem(library, movie('Low Earth'))
    expect(item?.userData.played).toBe(false)
    // The library rounds resume positions to whole minutes.
    expect(item?.userData.positionMinutes).toBe(Math.round(minutes('Low Earth') / 2))
  })

  it('marks the title watched when stopped near the end', async () => {
    const { call, report, library } = await play('Low Earth')
    const end = minutes('Low Earth') * 60 - 30
    await call('/api/playback/stopped', { method: 'POST', body: report(end) })
    expect((await libraryItem(library, movie('Low Earth')))?.userData.played).toBe(true)
  })

  it('rejects malformed reports and never forwards them', async () => {
    const { call, mock, report } = await play('Low Earth')
    expect(
      (await call('/api/playback/progress', { method: 'POST', body: report(-5) })).status,
    ).toBe(400)
    expect(
      (
        await call('/api/playback/stopped', {
          method: 'POST',
          body: { ...report(10), itemId: 'x' },
        })
      ).status,
    ).toBe(400)
    expect(mock.reports()).toHaveLength(0)
  })

  it('marks titles watched and unwatched by hand', async () => {
    const { call, login, library } = setup()
    await login()
    const id = movie('Low Earth')
    expect(
      (await call(`/api/items/${id}/played`, { method: 'PUT', body: { value: true } })).status,
    ).toBe(204)
    expect((await libraryItem(library, id))?.userData.played).toBe(true)
    await call(`/api/items/${id}/played`, { method: 'PUT', body: { value: false } })
    expect((await libraryItem(library, id))?.userData.played).toBe(false)
    expect(
      (await call(`/api/items/${id}/played`, { method: 'PUT', body: { value: 'yes' } })).status,
    ).toBe(400)
  })
})
