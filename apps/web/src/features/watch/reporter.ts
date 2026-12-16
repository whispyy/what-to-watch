import type { PlaybackEventName, PlaybackReport, PlaybackSession } from '@wtw/core'

/**
 * Reports one playback session to Jellyfin through our server (D54), the way Jellyfin's own clients do:
 * `start` at the first frame, `progress` every 10 s and on pause, resume, seek, volume and track changes,
 * `stopped` at the end, when leaving, or when the page goes away (a keepalive request that outlives the page).
 * Every report carries the position: a Stopped report without one would mark the title played.
 */

export type ReportEvent = 'start' | 'progress' | 'stopped'
export type SendReport = (
  event: ReportEvent,
  report: PlaybackReport,
  options: { keepalive?: boolean },
) => Promise<unknown>

export interface ReporterOptions {
  session: PlaybackSession
  video: HTMLVideoElement
  send: SendReport
  /** Current track choices, read at report time. */
  tracks: () => { audioStreamIndex?: number; subtitleStreamIndex: number }
  /** Called once a session stops, with the last position (to update the cached library). */
  onStopped?: (positionSeconds: number) => void
  intervalMs?: number
}

export const PROGRESS_INTERVAL_MS = 10_000

export class PlaybackReporter {
  readonly #options: ReporterOptions
  #started = false
  #stopped = false
  #position = 0
  #timer: ReturnType<typeof setInterval> | undefined
  readonly #cleanups: Array<() => void> = []

  constructor(options: ReporterOptions) {
    this.#options = options
  }

  attach(): void {
    const { video } = this.#options
    const on = (target: EventTarget, type: string, handler: (event: Event) => void) => {
      target.addEventListener(type, handler)
      this.#cleanups.push(() => target.removeEventListener(type, handler))
    }
    on(video, 'timeupdate', () => this.#track())
    on(video, 'playing', () => {
      this.#track()
      if (this.#stopped) {
        // Played again after the end: a fresh start for the same session.
        this.#stopped = false
        this.#started = false
      }
      if (!this.#started) {
        this.#started = true
        this.#send('start')
        this.#timer = setInterval(
          () => this.#send('progress', 'timeupdate'),
          this.#options.intervalMs ?? PROGRESS_INTERVAL_MS,
        )
      }
    })
    on(video, 'pause', () => {
      if (!video.ended) this.#send('progress', 'pause')
    })
    on(video, 'play', () => {
      if (this.#started) this.#send('progress', 'unpause')
    })
    on(video, 'seeked', () => {
      this.#track()
      this.#send('progress', 'seek')
    })
    on(video, 'volumechange', () => this.#send('progress', 'volumechange'))
    on(video, 'ended', () => {
      this.#position = Number.isFinite(video.duration) ? video.duration : this.#position
      this.stop()
    })
    on(window, 'pagehide', () => this.stop({ keepalive: true }))
  }

  /** Audio or subtitle choice changed without restarting the stream. */
  trackChanged(kind: 'audiotrackchange' | 'subtitletrackchange'): void {
    this.#send('progress', kind)
  }

  /** Last known position (survives the video element being reset). */
  get position(): number {
    return this.#position
  }

  stop(options: { keepalive?: boolean } = {}): void {
    clearInterval(this.#timer)
    this.#timer = undefined
    if (!this.#started || this.#stopped) return
    this.#track()
    this.#stopped = true
    this.#send('stopped', undefined, options.keepalive ?? true)
    this.#options.onStopped?.(this.#position)
  }

  /** Stops reporting and removes listeners. */
  dispose(): void {
    this.stop()
    for (const cleanup of this.#cleanups.splice(0)) cleanup()
  }

  #track(): void {
    const { video } = this.#options
    // A reset element reports 0 with no source; keep the last real position then.
    const hasSource = Boolean(video.currentSrc || video.getAttribute('src'))
    if (hasSource && Number.isFinite(video.currentTime)) this.#position = video.currentTime
  }

  #send(event: ReportEvent, name?: PlaybackEventName, keepalive = false): void {
    if (event !== 'start' && !this.#started) return
    if (this.#stopped && event !== 'stopped') return
    if (event === 'progress') this.#track()
    const { session, video, tracks } = this.#options
    const report: PlaybackReport = {
      itemId: session.itemId,
      mediaSourceId: session.mediaSourceId,
      playSessionId: session.playSessionId,
      playMethod: session.playMethod,
      positionSeconds: this.#position,
      isPaused: video.paused,
      isMuted: video.muted,
      ...tracks(),
      event: name,
    }
    // Reports are best effort: a missed one is corrected by the next.
    this.#options.send(event, report, { keepalive }).catch(() => {})
  }
}
