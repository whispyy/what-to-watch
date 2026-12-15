import { IconButton } from '@wtw/ui'
import { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { useSound } from './SoundContext.tsx'

/** Play only part of the media: a clip (D19). `loop` seeks back to `start`; otherwise it plays once. */
export interface PlaybackWindow {
  start: number
  duration: number
  loop: boolean
}

interface VideoTrailerProps {
  src: string
  poster?: string
  window?: PlaybackWindow
  onPlaying: () => void
  onProgress: (fraction: number) => void
  onFail: () => void
  /** A non-looping window reached its end. */
  onEnded?: () => void
}

/**
 * Jellyfin-served trailer in a native <video>: muted + playsinline so it may autoplay. When autoplay is refused
 * (iOS Low Power Mode, data saver), a tap-to-play button appears; that's allowed here because it's our own player.
 */
export function VideoTrailer(props: VideoTrailerProps) {
  const { src, poster, window: clip, onPlaying, onProgress, onFail, onEnded } = props
  const { t } = useI18n()
  const videoRef = useRef<HTMLVideoElement>(null)
  const { muted, register, forceMuted } = useSound()
  const [blocked, setBlocked] = useState(false)
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  /** Effective window start: the planned one, unless the file turns out shorter than its metadata claims. */
  const startRef = useRef(clip?.start ?? 0)

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.muted = true // React does not keep the `muted` property in sync; autoplay requires it
    video.play().catch(() => setBlocked(true))
    return register((wantMuted) => {
      video.muted = wantMuted
      if (!wantMuted) {
        video.play().catch(() => {
          video.muted = true
          forceMuted()
        })
      }
    })
  }, [register, forceMuted])

  function handlePlaying() {
    setBlocked(false)
    onPlaying()
    const video = videoRef.current
    if (video && !mutedRef.current && video.muted) {
      video.muted = false
      // iOS pauses instead of playing with sound without a gesture: go back to muted.
      window.setTimeout(() => {
        if (video.paused) {
          video.muted = true
          void video.play()
          forceMuted()
        }
      }, 500)
    }
  }

  return (
    <>
      <Video
        ref={videoRef}
        src={src}
        poster={poster}
        muted
        playsInline
        autoPlay
        loop={!clip}
        preload="metadata"
        disablePictureInPicture
        onLoadedMetadata={(event) => {
          // Media fragments (#t=) are only a hint; make sure a direct-play clip starts at its window.
          const video = event.currentTarget
          if (!clip) return
          startRef.current = clip.start < video.duration - 1 ? clip.start : 0
          if (Math.abs(video.currentTime - startRef.current) > 1)
            video.currentTime = startRef.current
        }}
        onPlaying={handlePlaying}
        onTimeUpdate={(event) => {
          const video = event.currentTarget
          if (!clip) {
            if (video.duration > 0) onProgress(video.currentTime / video.duration)
            return
          }
          const elapsed = video.currentTime - startRef.current
          onProgress(Math.min(1, Math.max(0, elapsed / clip.duration)))
          if (elapsed < clip.duration) return
          if (clip.loop) {
            video.currentTime = startRef.current
          } else {
            video.pause()
            onEnded?.()
          }
        }}
        onEnded={(event) => {
          // Media shorter than the window (or a transcode that stopped early) ends on its own.
          if (!clip) return
          const video = event.currentTarget
          if (clip.loop) {
            video.currentTime = startRef.current
            void video.play()
          } else {
            onEnded?.()
          }
        }}
        onError={onFail}
      />
      {blocked && (
        <PlayOverlay>
          <IconButton
            icon="play"
            label={t('feed.tapToPlay')}
            variant="glass"
            size="lg"
            onClick={() => {
              void videoRef.current?.play().then(() => setBlocked(false))
            }}
          />
        </PlayOverlay>
      )}
    </>
  )
}

const Video = styled.video`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: transparent;
`

const PlayOverlay = styled.div`
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
`
