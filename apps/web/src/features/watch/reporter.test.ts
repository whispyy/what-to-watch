import type { PlaybackSession } from '@wtw/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlaybackReporter, type ReportEvent } from './reporter.ts'
import { formatTime } from './time.ts'

const SESSION: PlaybackSession = {
  itemId: 'b1',
  mediaSourceId: 'ms1',
  playSessionId: 'ps1',
  playMethod: 'Transcode',
  stream: { url: '/api/hls/b1/master.m3u8', protocol: 'hls' },
  audioTracks: [],
  subtitleTracks: [],
  subtitleStreamIndex: -1,
}

function fakeVideo() {
  const video = document.createElement('video')
  video.setAttribute('src', '/api/hls/b1/master.m3u8')
  let paused = true
  let ended = false
  let duration = 6000
  Object.defineProperties(video, {
    paused: { get: () => paused },
    ended: { get: () => ended },
    duration: { get: () => duration },
  })
  const fire = (type: string) => video.dispatchEvent(new Event(type))
  return {
    video,
    play(at: number) {
      video.currentTime = at
      paused = false
      fire('play')
      fire('playing')
    },
    pause() {
      paused = true
      fire('pause')
    },
    seek(to: number) {
      video.currentTime = to
      fire('seeked')
    },
    end() {
      video.currentTime = duration
      paused = true
      ended = true
      fire('pause')
      fire('ended')
    },
    setDuration(value: number) {
      duration = value
    },
  }
}

describe('PlaybackReporter', () => {
  let sent: Array<{ event: ReportEvent; position: number; name?: string; keepalive?: boolean }>
  const send = vi.fn(async (event: ReportEvent, report, options) => {
    sent.push({
      event,
      position: report.positionSeconds,
      name: report.event,
      keepalive: options.keepalive,
    })
  })

  beforeEach(() => {
    vi.useFakeTimers()
    sent = []
    send.mockClear()
  })
  afterEach(() => vi.useRealTimers())

  function setup() {
    const media = fakeVideo()
    const onStopped = vi.fn()
    const reporter = new PlaybackReporter({
      session: SESSION,
      video: media.video,
      send,
      tracks: () => ({ audioStreamIndex: 1, subtitleStreamIndex: -1 }),
      onStopped,
    })
    reporter.attach()
    return { ...media, reporter, onStopped }
  }

  it('reports nothing until the first frame, then starts and reports every 10 s', () => {
    const media = setup()
    vi.advanceTimersByTime(30_000)
    expect(sent).toEqual([])
    media.play(1200)
    expect(sent).toEqual([{ event: 'start', position: 1200, name: undefined, keepalive: false }])
    media.video.currentTime = 1210
    vi.advanceTimersByTime(10_000)
    expect(sent.at(-1)).toMatchObject({ event: 'progress', position: 1210, name: 'timeupdate' })
    vi.advanceTimersByTime(20_000)
    expect(sent.filter((r) => r.name === 'timeupdate')).toHaveLength(3)
  })

  it('reports pause, resume and seeks as they happen, and keeps pinging while paused', () => {
    const media = setup()
    media.play(0)
    media.pause()
    expect(sent.at(-1)).toMatchObject({ event: 'progress', name: 'pause' })
    // Paused transcodes still need a progress report now and then, or Jellyfin kills them.
    vi.advanceTimersByTime(10_000)
    expect(sent.at(-1)).toMatchObject({ event: 'progress', name: 'timeupdate' })
    media.play(0)
    expect(sent.at(-1)).toMatchObject({ event: 'progress', name: 'unpause' })
    media.seek(3000)
    expect(sent.at(-1)).toMatchObject({ event: 'progress', name: 'seek', position: 3000 })
  })

  it('stops at the end with the full duration, so Jellyfin marks it played, and only once', () => {
    const media = setup()
    media.play(5900)
    media.end()
    expect(sent.at(-1)).toMatchObject({ event: 'stopped', position: 6000 })
    expect(sent.some((r) => r.name === 'pause')).toBe(false)
    expect(media.onStopped).toHaveBeenCalledWith(6000)
    media.reporter.dispose()
    expect(sent.filter((r) => r.event === 'stopped')).toHaveLength(1)
    vi.advanceTimersByTime(20_000)
    expect(sent.at(-1)?.event).toBe('stopped')
  })

  it('stops with a keepalive request when the page goes away, keeping the last real position', () => {
    const media = setup()
    media.play(42)
    window.dispatchEvent(new Event('pagehide'))
    expect(sent.at(-1)).toEqual({
      event: 'stopped',
      position: 42,
      name: undefined,
      keepalive: true,
    })
  })

  it('remembers the position after the element is reset (stream detached first)', () => {
    const media = setup()
    media.play(700)
    media.video.removeAttribute('src')
    media.video.currentTime = 0
    media.reporter.dispose()
    expect(sent.at(-1)).toMatchObject({ event: 'stopped', position: 700 })
  })

  it('never reports a session that never started', () => {
    const media = setup()
    media.reporter.dispose()
    expect(sent).toEqual([])
  })
})

describe('formatTime', () => {
  it('formats positions like video players do', () => {
    expect(formatTime(0)).toBe('0:00')
    expect(formatTime(75.9)).toBe('1:15')
    expect(formatTime(3725)).toBe('1:02:05')
    expect(formatTime(Number.NaN)).toBe('0:00')
  })
})
