import type { PlaybackSession } from '@wtw/core'
import { supportsNativeHls } from './capabilities.ts'

/**
 * Puts a playback session's stream into the <video> element (D52). The original file and native HLS (Apple) are a
 * plain `src`; HLS elsewhere goes through hls.js, loaded only when needed. Returns a detach function.
 */

export type FatalHandler = (error: unknown) => void

export async function attachStream(
  video: HTMLVideoElement,
  stream: PlaybackSession['stream'],
  startSeconds: number,
  onFatal: FatalHandler,
): Promise<() => void> {
  if (stream.protocol !== 'hls' || supportsNativeHls(video)) {
    return attachSource(
      video,
      stream.url,
      stream.protocol === 'progressive' ? 0 : startSeconds,
      onFatal,
    )
  }
  const { default: Hls } = await import('hls.js')
  if (!Hls.isSupported()) {
    if (video.canPlayType('application/vnd.apple.mpegurl')) {
      return attachSource(video, stream.url, startSeconds, onFatal)
    }
    onFatal(new Error('HLS is not supported in this browser'))
    return () => {}
  }
  const hls = new Hls({
    startPosition: startSeconds > 0 ? startSeconds : -1,
    // The CSP allows no blob: workers (D47); fMP4 segments need no transmuxing anyway.
    enableWorker: false,
    maxBufferLength: 30,
    backBufferLength: 60,
  })
  let recoveries = 0
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (!data.fatal) return
    // One recovery attempt each, like hls.js recommends, then give up and let the player fall back.
    if (recoveries < 2 && data.type === Hls.ErrorTypes.MEDIA_ERROR) {
      recoveries++
      hls.recoverMediaError()
      return
    }
    if (recoveries < 2 && data.type === Hls.ErrorTypes.NETWORK_ERROR) {
      recoveries++
      hls.startLoad()
      return
    }
    onFatal(data.error ?? new Error(data.details))
  })
  hls.loadSource(stream.url)
  hls.attachMedia(video)
  return () => hls.destroy()
}

function attachSource(
  video: HTMLVideoElement,
  url: string,
  startSeconds: number,
  onFatal: FatalHandler,
): () => void {
  const seekToStart = () => {
    if (startSeconds > 0) video.currentTime = startSeconds
  }
  const onError = () => onFatal(video.error)
  video.addEventListener('loadedmetadata', seekToStart, { once: true })
  video.addEventListener('error', onError)
  video.src = url
  return () => {
    video.removeEventListener('loadedmetadata', seekToStart)
    video.removeEventListener('error', onError)
    video.removeAttribute('src')
    video.load()
  }
}
