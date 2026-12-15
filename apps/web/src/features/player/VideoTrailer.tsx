import { IconButton } from '@wtw/ui'
import { useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { useSound } from './SoundContext.tsx'

interface VideoTrailerProps {
  src: string
  poster?: string
  onPlaying: () => void
  onProgress: (fraction: number) => void
  onFail: () => void
}

/**
 * Jellyfin-served trailer in a native <video>: muted + playsinline so it may autoplay. When autoplay is refused
 * (iOS Low Power Mode, data saver), a tap-to-play button appears; that's allowed here because it's our own player.
 */
export function VideoTrailer(props: VideoTrailerProps) {
  const { src, poster, onPlaying, onProgress, onFail } = props
  const { t } = useI18n()
  const videoRef = useRef<HTMLVideoElement>(null)
  const { muted, register, forceMuted } = useSound()
  const [blocked, setBlocked] = useState(false)
  const mutedRef = useRef(muted)
  mutedRef.current = muted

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
        loop
        preload="metadata"
        disablePictureInPicture
        onPlaying={handlePlaying}
        onTimeUpdate={(event) => {
          const { currentTime, duration } = event.currentTarget
          if (duration > 0) onProgress(currentTime / duration)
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
