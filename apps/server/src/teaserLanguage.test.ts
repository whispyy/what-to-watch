import type { ClipInfo } from '@wtw/core'
import { idFor, MOCK_LOCAL_TRAILER_FR_ID, MOCK_LOCAL_TRAILER_ID } from '@wtw/mock-jellyfin'
import { describe, expect, it } from 'vitest'
import { setup } from './test-harness.ts'

/** Teasers in the app's language, when one exists (D62). */

const id = (title: string) => idFor(`item:${title}`)

async function clip(
  call: ReturnType<typeof setup>['call'],
  title: string,
  lang?: string,
  hls = false,
) {
  const query = new URLSearchParams({ ...(lang ? { lang } : {}), ...(hls ? { hls: '1' } : {}) })
  const res = await call(`/api/items/${id(title)}/clip${query.size > 0 ? `?${query}` : ''}`)
  expect(res.status).toBe(200)
  return (await res.json()) as ClipInfo
}

describe('local trailers in the app language', () => {
  it('picks the French trailer for French, the English one for English, and the first one otherwise', async () => {
    const { call, login } = setup()
    await login()
    const url = async (lang?: string) =>
      (
        (await (
          await call(
            `/api/items/${id('Glass Horizon')}/local-trailer${lang ? `?lang=${lang}` : ''}`,
          )
        ).json()) as { url: string }
      ).url
    expect(await url('fr')).toBe(`/api/video/${MOCK_LOCAL_TRAILER_FR_ID}`)
    expect(await url('en')).toBe(`/api/video/${MOCK_LOCAL_TRAILER_ID}`)
    expect(await url('de')).toBe(`/api/video/${MOCK_LOCAL_TRAILER_ID}`)
    expect(await url()).toBe(`/api/video/${MOCK_LOCAL_TRAILER_ID}`)
    expect(await url('fr;x')).toBe(`/api/video/${MOCK_LOCAL_TRAILER_ID}`)
  })
})

describe('clips in the app language', () => {
  it('keeps the direct stream when the default audio already is the app language, or none matches', async () => {
    const { call, login } = setup()
    await login()
    expect((await clip(call, 'Low Earth', 'en')).mode).toBe('direct')
    expect((await clip(call, 'Low Earth', 'de')).mode).toBe('direct')
    expect((await clip(call, 'Low Earth')).mode).toBe('direct')
  })

  it('asks Jellyfin for the French track, copying the browser-friendly picture (a cheap remux)', async () => {
    const { call, login, mock } = setup()
    await login()
    const info = await clip(call, 'Low Earth', 'fr')
    expect(info.mode).toBe('transcode')
    expect(info.url).toMatch(/&audio=2&copy=1$/)
    expect((await call(info.url)).status).toBe(200)
    const params = new URL(mock.transcodeRequests().at(-1) as string).searchParams
    expect(params.get('audioStreamIndex')).toBe('2')
    expect(params.get('allowVideoStreamCopy')).toBe('true')
    expect(params.get('maxWidth')).toBeNull()
  })

  it('transcodes the picture too when the browser cannot play it', async () => {
    const { call, login, mock } = setup()
    await login()
    const info = await clip(call, 'Dead Reckoning Bay', 'fr') // HEVC in the mock
    expect(info.url).toMatch(/&audio=2$/)
    await call(info.url)
    const params = new URL(mock.transcodeRequests().at(-1) as string).searchParams
    expect(params.get('audioStreamIndex')).toBe('2')
    expect(params.get('maxWidth')).toBe('1280')
  })

  it('puts the track in the direct Jellyfin URL on Vercel', async () => {
    const { call, login } = setup({ target: 'vercel' })
    await login()
    const info = await clip(call, 'Low Earth', 'fr')
    expect(info.url).toMatch(/^https:\/\/jellyfin\.test\/Videos\/\w{32}\/stream\.mp4\?/)
    expect(info.url).toContain('audioStreamIndex=2')
    expect(info.url).toContain('allowVideoStreamCopy=true')
  })

  it('rejects malformed audio indexes', async () => {
    const { call, login } = setup()
    await login()
    const base = `/api/clip-stream/${id('Low Earth')}?ms=${idFor('ms:item:Low Earth')}&start=10`
    expect((await call(`${base}&audio=-1`)).status).toBe(400)
    expect((await call(`${base}&audio=1.5`)).status).toBe(400)
  })
})

describe('clips on Safari and iOS (D64)', () => {
  it('serves a transcoded clip as HLS through our proxy, without any token in the URLs', async () => {
    const { call, login, mock } = setup()
    await login()
    const info = await clip(call, 'Low Earth', 'fr', true)
    expect(info.mode).toBe('hls')
    expect(info.url).toMatch(new RegExp(`^/api/hls/${id('Low Earth')}/master\\.m3u8\\?`))
    expect(info.url).not.toMatch(/api_?key/i)
    const params = new URL(info.url, 'http://app.test').searchParams
    expect(params.get('audioStreamIndex')).toBe('2')
    expect(params.get('allowVideoStreamCopy')).toBe('true')
    expect(params.get('segmentContainer')).toBe('mp4')
    // The playlist spans the title: the player seeks to the start point itself.
    expect(params.get('startTimeTicks')).toBeNull()
    expect(info.startSeconds).toBeGreaterThan(0)

    const playlist = await call(info.url)
    expect(playlist.status).toBe(200)
    expect(playlist.headers.get('content-type')).toBe('application/vnd.apple.mpegurl')
    const upstream = mock.hlsRequests().at(-1)
    expect(upstream?.url).toContain(`/videos/${id('Low Earth')}/master.m3u8`)
    expect(upstream?.authorization).toContain('Token=')
  })

  it('transcodes the picture of a file the browser cannot play, and leaves playable files direct', async () => {
    const { call, login } = setup()
    await login()
    const hevc = await clip(call, 'Dead Reckoning Bay', undefined, true)
    expect(hevc.mode).toBe('hls')
    expect(new URL(hevc.url, 'http://app.test').searchParams.get('maxWidth')).toBe('1280')
    // Byte ranges work on the file itself: no transcode at all.
    expect((await clip(call, 'Low Earth', 'en', true)).mode).toBe('direct')
  })

  it('points straight at Jellyfin on Vercel', async () => {
    const { call, login } = setup({ target: 'vercel' })
    await login()
    const info = await clip(call, 'Low Earth', 'fr', true)
    expect(info.mode).toBe('hls')
    expect(info.url).toMatch(/^https:\/\/jellyfin\.test\/Videos\/\w{32}\/master\.m3u8\?/)
    expect(info.url).toContain('audioStreamIndex=2')
    expect(info.url).toContain('ApiKey=')
  })
})
