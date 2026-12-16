import type { BrowserCapabilities } from '@wtw/core'

/**
 * What this browser can decode, asked the browser's own way (`canPlayType`, Media Source support). Our server turns
 * it into the Jellyfin DeviceProfile (D51). Probed once: the answers don't change during a visit.
 */

type MediaSourceLike = { isTypeSupported?: (type: string) => boolean }

function mediaSource(): MediaSourceLike | undefined {
  const scope = globalThis as unknown as {
    ManagedMediaSource?: MediaSourceLike
    MediaSource?: MediaSourceLike
  }
  return scope.ManagedMediaSource ?? scope.MediaSource
}

/** Safari, and every browser on iOS (they all use WebKit). Native HLS is the better engine there. */
export function isAppleWebKit(): boolean {
  return typeof navigator !== 'undefined' && /Apple/.test(navigator.vendor ?? '')
}

export function supportsNativeHls(video: HTMLVideoElement): boolean {
  return isAppleWebKit() && video.canPlayType('application/vnd.apple.mpegurl') !== ''
}

export function supportsHlsJs(): boolean {
  return typeof mediaSource()?.isTypeSupported === 'function'
}

let cached: BrowserCapabilities | null = null

export function probeCapabilities(): BrowserCapabilities {
  if (cached) return cached
  const video = document.createElement('video')
  const can = (type: string) => video.canPlayType(type) !== ''
  const mse = (type: string) => mediaSource()?.isTypeSupported?.(type) === true
  const nativeHls = supportsNativeHls(video)
  const hevc =
    can('video/mp4; codecs="hvc1.1.6.L120.90"') || can('video/mp4; codecs="hev1.1.6.L120.90"')
  cached = {
    hevc,
    av1: can('video/mp4; codecs="av01.0.08M.08"'),
    vp9: can('video/webm; codecs="vp9"'),
    webm: can('video/webm'),
    mkv: can('video/x-matroska') || can('video/mkv'),
    ac3: can('audio/mp4; codecs="ac-3"'),
    eac3: can('audio/mp4; codecs="ec-3"'),
    flac: can('audio/flac') || can('audio/mp4; codecs="flac"'),
    opus: can('audio/webm; codecs="opus"') || can('audio/mp4; codecs="opus"'),
    hdr: typeof matchMedia === 'function' && matchMedia('(dynamic-range: high)').matches,
    hls: nativeHls || supportsHlsJs(),
    nativeHls,
    hlsHevc: nativeHls ? hevc : mse('video/mp4; codecs="hvc1.1.6.L120.90"'),
    maxAudioChannels:
      typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 2 : 6,
  }
  return cached
}
