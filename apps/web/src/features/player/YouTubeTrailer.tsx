import { isLanguage } from '@wtw/core'
import { useEffect, useRef } from 'react'
import styled from 'styled-components'
import { useSound } from './SoundContext.tsx'
import { loadYouTubeApi, YT_STATE, type YTPlayer } from './youtube.ts'

interface YouTubeTrailerProps {
  videoId: string
  /** App language: YouTube's interface and preferred caption language (D62). */
  locale: string
  /** The trailer's language when its title says; captions turn on when it isn't the app's. */
  trailerLanguage?: string
  onPlaying: () => void
  onProgress: (fraction: number) => void
  /** Embedding disabled, video removed, API blocked…: move on to the next source. */
  onFail: () => void
}

/**
 * Official YouTube player on youtube-nocookie.com, muted autoplay, inline, looping, no controls.
 * YouTube's terms forbid drawing over the player, so this component renders the iframe only.
 * Mounted only for the active feed item: one live player at a time.
 */
export function YouTubeTrailer(props: YouTubeTrailerProps) {
  const { videoId, locale, trailerLanguage, onPlaying, onProgress, onFail } = props
  const foreign = trailerLanguage !== undefined && !isLanguage(trailerLanguage, locale)
  const hostRef = useRef<HTMLDivElement>(null)
  const { muted, register, forceMuted } = useSound()
  const mutedRef = useRef(muted)
  mutedRef.current = muted
  const callbacks = useRef({ onPlaying, onProgress, onFail, forceMuted })
  callbacks.current = { onPlaying, onProgress, onFail, forceMuted }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let cancelled = false
    let player: YTPlayer | null = null
    let progressTimer: number | undefined
    let unmuteCheck: number | undefined
    const mount = document.createElement('div')
    host.appendChild(mount)

    const applySound = (wantMuted: boolean) => {
      if (!player) return
      if (wantMuted) {
        player.mute()
        return
      }
      player.unMute()
      // Some browsers (iOS) pause instead of playing with sound: fall back to muted playback.
      window.clearTimeout(unmuteCheck)
      unmuteCheck = window.setTimeout(() => {
        if (player && player.getPlayerState() === YT_STATE.PAUSED) {
          player.mute()
          player.playVideo()
          callbacks.current.forceMuted()
        }
      }, 700)
    }
    const unregister = register(applySound)

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return
        player = new YT.Player(mount, {
          host: 'https://www.youtube-nocookie.com',
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            mute: 1,
            playsinline: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            iv_load_policy: 3,
            hl: locale,
            cc_lang_pref: locale,
            // Captions in the app's language (when YouTube has them) for a trailer we know is in another one.
            ...(foreign ? { cc_load_policy: 1 } : {}),
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              const ready = event.target
              ready.mute()
              ready.playVideo()
              // Player methods only exist once ready: start reporting progress from here.
              progressTimer = window.setInterval(() => {
                const duration = ready.getDuration()
                if (duration > 0) callbacks.current.onProgress(ready.getCurrentTime() / duration)
              }, 500)
            },
            onStateChange: (event) => {
              if (event.data === YT_STATE.PLAYING) {
                callbacks.current.onPlaying()
                if (!mutedRef.current) applySound(false)
              }
              if (event.data === YT_STATE.ENDED) {
                event.target.seekTo(0, true)
                event.target.playVideo()
              }
            },
            onError: () => callbacks.current.onFail(),
          },
        })
      })
      .catch(() => callbacks.current.onFail())

    return () => {
      cancelled = true
      unregister()
      window.clearInterval(progressTimer)
      window.clearTimeout(unmuteCheck)
      try {
        player?.destroy()
      } catch {
        // already gone
      }
      mount.remove()
    }
  }, [videoId, register, locale, foreign])

  return <Host ref={hostRef} data-youtube-player />
}

const Host = styled.div`
  position: absolute;
  inset: 0;

  iframe {
    width: 100%;
    height: 100%;
    border: 0;
  }
`
