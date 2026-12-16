import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  applyPlayState,
  imageUrl,
  jellyfinWebUrl,
  type LibraryItem,
  type PlaybackRequest,
  type PlaybackSession,
  type PlayTarget,
} from '@wtw/core'
import {
  Button,
  Colors,
  IconButton,
  LinkButton,
  Metrics,
  Motion,
  Radii,
  Spinner,
  Typography,
} from '@wtw/ui'
import { type PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import styled from 'styled-components'
import { ApiError } from '../../api/client.ts'
import { Api } from '../../api/endpoints.ts'
import { Queries, queryKeys } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { goBack, navigate } from '../../router/router.tsx'
import { useQualityCap } from '../player/playbackPrefs.ts'
import { errorText } from '../recommendations/format.ts'
import { useSession } from '../session/SessionContext.tsx'
import { probeCapabilities } from './capabilities.ts'
import { attachStream } from './engine.ts'
import { PlayerControls } from './PlayerControls.tsx'
import { PlaybackReporter } from './reporter.ts'
import { TrackSheet } from './TrackSheet.tsx'
import { UpNext } from './UpNext.tsx'
import { watchPath } from './watchPath.ts'

/**
 * Full-screen in-app player (D51–D56). `/watch/:id` takes a movie, an episode or a series (which resolves to the
 * episode to watch next). Progress goes back to Jellyfin, so resume points and "watched" marks show up everywhere.
 */

export function PlayerScreen(props: { id: string }) {
  const { id } = props
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const { fromStart, night } = useMemo(() => {
    const params = new URLSearchParams(window.location.search)
    return { fromStart: params.get('from') === 'start', night: params.get('night') === '1' }
  }, [])
  const target = useQuery(Queries.playTarget(id))

  // Leaving the player: resume points, "watched" marks and the recommendations changed.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: ['library'] })
      void queryClient.invalidateQueries({ queryKey: ['item'] })
      void queryClient.invalidateQueries({ queryKey: ['play-target'] })
    },
    [queryClient],
  )

  if (target.isPending) {
    return (
      <Stage>
        <Center>
          <Spinner label={t('common.loading')} />
        </Center>
        <CloseCorner>
          <IconButton
            icon="chevronDown"
            label={t('player.close')}
            variant="glass"
            onClick={() => goBack('/')}
          />
        </CloseCorner>
      </Stage>
    )
  }
  if (target.isError) {
    return <PlayerError error={target.error} onRetry={() => void target.refetch()} />
  }
  return (
    <Player
      key={target.data.id}
      target={target.data}
      startAt={fromStart ? 0 : target.data.resumeSeconds}
      night={night}
    />
  )
}

export interface VideoState {
  paused: boolean
  ended: boolean
  waiting: boolean
  time: number
  duration: number
  buffered: number
  muted: boolean
  fullscreen: boolean
}

const INITIAL_STATE: VideoState = {
  paused: true,
  ended: false,
  waiting: true,
  time: 0,
  duration: 0,
  buffered: 0,
  muted: false,
  fullscreen: false,
}

const HIDE_CONTROLS_MS = 3000
/** Captions clear the seek bar while the controls show, and the screen edge otherwise (px). */
const CAPTIONS_ABOVE_CONTROLS = 132
const CAPTIONS_MIN_BOTTOM = 28
const UP_NEXT_LEAD_SECONDS = 30

type SessionChoice = Pick<PlaybackRequest, 'audioStreamIndex' | 'subtitleStreamIndex'> & {
  allowDirectPlay: boolean
}

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void }

function bufferedAhead(video: HTMLVideoElement): number {
  for (let i = 0; i < video.buffered.length; i++) {
    if (video.buffered.start(i) <= video.currentTime && video.currentTime <= video.buffered.end(i))
      return video.buffered.end(i)
  }
  return video.currentTime
}

function Player(props: { target: PlayTarget; startAt: number; night?: boolean }) {
  const { target, startAt, night } = props
  const { t } = useI18n()
  const { media, session: signedIn } = useSession()
  const queryClient = useQueryClient()
  const maxBitrate = useQualityCap()
  const videoRef = useRef<HTMLVideoElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const reporterRef = useRef<PlaybackReporter | null>(null)
  const resumeAt = useRef(startAt)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [choice, setChoice] = useState<SessionChoice>({ allowDirectPlay: true })
  const [subtitleOverride, setSubtitleOverride] = useState<number | null>(null)
  const [state, setState] = useState<VideoState>(INITIAL_STATE)
  const [fatal, setFatal] = useState<unknown>(null)
  const [needsTap, setNeedsTap] = useState(false)
  const [controlsShown, setControlsShown] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [upNextDismissed, setUpNextDismissed] = useState(false)

  const sessionQuery = useQuery({
    queryKey: ['playback-session', target.id, choice, maxBitrate],
    queryFn: ({ signal }) =>
      Api.playbackSession(
        target.id,
        { capabilities: probeCapabilities(), maxBitrate: maxBitrate || undefined, ...choice },
        signal,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const session = sessionQuery.data
  const sessionRef = useRef<PlaybackSession | undefined>(session)
  sessionRef.current = session
  const choiceRef = useRef(choice)
  choiceRef.current = choice

  const activeSubtitle = subtitleOverride ?? session?.subtitleStreamIndex ?? -1
  const tracksRef = useRef({
    audioStreamIndex: session?.audioStreamIndex,
    subtitleStreamIndex: activeSubtitle,
  })
  tracksRef.current = {
    audioStreamIndex: session?.audioStreamIndex,
    subtitleStreamIndex: activeSubtitle,
  }

  const duration =
    state.duration > 0 ? state.duration : (session?.durationSeconds ?? target.runtimeSeconds ?? 0)

  /** Restart the stream with other choices, at the current position. */
  const restartWith = useCallback((next: Partial<SessionChoice>) => {
    resumeAt.current =
      reporterRef.current?.position || videoRef.current?.currentTime || resumeAt.current
    setSubtitleOverride(null)
    setChoice((previous) => ({ ...previous, ...next }))
  }, [])

  const onFatal = useCallback(
    (error: unknown) => {
      // The original file failed (a codec the browser claimed but can't decode): retry once as a remux.
      if (sessionRef.current?.playMethod !== 'Transcode' && choiceRef.current.allowDirectPlay) {
        restartWith({ allowDirectPlay: false })
        return
      }
      setFatal(error ?? new Error('playback failed'))
    },
    [restartWith],
  )

  const patchLibrary = useCallback(
    (positionSeconds: number) => {
      const result = applyPlayState(positionSeconds, target.runtimeSeconds)
      // Watched together: it counts for every guest of the movie night too (D60).
      if (night && result.played) void Api.nightPlayed(target.id).catch(() => {})
      if (target.kind !== 'movie') return // series progress comes back with the refetch on close
      queryClient.setQueryData<LibraryItem[]>(queryKeys.library(signedIn.user.id), (items) =>
        items?.map((item) =>
          item.id !== target.id
            ? item
            : {
                ...item,
                userData: {
                  ...item.userData,
                  played: item.userData.played || result.played,
                  playCount: item.userData.playCount + (result.played ? 1 : 0),
                  positionMinutes: result.resumeSeconds
                    ? Math.round(result.resumeSeconds / 60)
                    : undefined,
                  playedPercentage:
                    result.resumeSeconds && target.runtimeSeconds
                      ? (100 * result.resumeSeconds) / target.runtimeSeconds
                      : undefined,
                  lastPlayed: new Date().toISOString(),
                },
              },
        ),
      )
    },
    [queryClient, signedIn.user.id, target, night],
  )

  // Reporting first, so on cleanup it reads the position before the stream is detached (effects clean up in order).
  useEffect(() => {
    const video = videoRef.current
    if (!video || !session) return
    const reporter = new PlaybackReporter({
      session,
      video,
      send: (event, report, options) => Api.reportPlayback(event, report, options),
      tracks: () => tracksRef.current,
      onStopped: patchLibrary,
    })
    reporter.attach()
    reporterRef.current = reporter
    return () => {
      resumeAt.current = reporter.position || resumeAt.current
      reporter.dispose()
      if (reporterRef.current === reporter) reporterRef.current = null
    }
  }, [session, patchLibrary])

  useEffect(() => {
    const video = videoRef.current
    if (!video || !session) return
    let cancelled = false
    let detach: (() => void) | undefined
    setFatal(null)
    attachStream(video, session.stream, resumeAt.current, onFatal).then((release) => {
      if (cancelled) {
        release()
        return
      }
      detach = release
      video.play().catch((error: unknown) => {
        // iOS refuses sound without a tap when the play() call comes after a network round trip.
        if (error instanceof DOMException && error.name === 'NotAllowedError') setNeedsTap(true)
      })
    }, onFatal)
    return () => {
      cancelled = true
      detach?.()
    }
  }, [session, onFatal])

  // Subtitles switch in the browser (side files); tell Jellyfin, which remembers the choice. We draw the cues
  // ourselves, on the picture and above the controls; only iPhone's native full screen shows them natively.
  const reportedSubtitle = useRef(activeSubtitle)
  const [nativeFullscreen, setNativeFullscreen] = useState(false)
  const [cues, setCues] = useState<string[]>([])
  useEffect(() => {
    const video = videoRef.current
    // Runs again for every new session: its <track> elements are new.
    if (!video || !session) return
    const cleanups: Array<() => void> = []
    setCues([])
    for (const element of video.querySelectorAll('track')) {
      const track = element.track as TextTrack | undefined // always there in browsers, not in every test DOM
      if (!track) continue
      const active = Number(element.dataset.index) === activeSubtitle
      track.mode = active ? (nativeFullscreen ? 'showing' : 'hidden') : 'disabled'
      if (!active) continue
      const onCueChange = () =>
        setCues(
          [...(track.activeCues ?? [])].map((cue) =>
            // Plain text: tags (<i>, <b>, voice spans) are dropped, and React escapes the rest.
            ((cue as VTTCue).text ?? '').replace(/<[^>]*>/g, ''),
          ),
        )
      track.addEventListener('cuechange', onCueChange)
      cleanups.push(() => track.removeEventListener('cuechange', onCueChange))
    }
    if (reportedSubtitle.current !== activeSubtitle) {
      reportedSubtitle.current = activeSubtitle
      reporterRef.current?.trackChanged('subtitletrackchange')
    }
    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [activeSubtitle, session, nativeFullscreen])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const begin = () => setNativeFullscreen(true)
    const end = () => setNativeFullscreen(false)
    video.addEventListener('webkitbeginfullscreen', begin)
    video.addEventListener('webkitendfullscreen', end)
    return () => {
      video.removeEventListener('webkitbeginfullscreen', begin)
      video.removeEventListener('webkitendfullscreen', end)
    }
  }, [])

  // Where the picture ends (letterboxing), so captions sit on the picture rather than on the black bars.
  const [letterbox, setLetterbox] = useState(0)
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const measure = () => {
      const ratio = video.videoWidth / video.videoHeight
      if (!ratio || !video.clientHeight) return
      const pictureHeight = Math.min(video.clientHeight, video.clientWidth / ratio)
      setLetterbox((video.clientHeight - pictureHeight) / 2 + pictureHeight * 0.06)
    }
    video.addEventListener('loadedmetadata', measure)
    video.addEventListener('resize', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(video)
    return () => {
      video.removeEventListener('loadedmetadata', measure)
      video.removeEventListener('resize', measure)
      observer?.disconnect()
    }
  }, [])

  // Mirror the element's state for the controls.
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const sync = () =>
      setState({
        paused: video.paused,
        ended: video.ended,
        waiting: video.readyState < 3 && !video.paused,
        time: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        buffered: bufferedAhead(video),
        muted: video.muted,
        fullscreen: document.fullscreenElement === stageRef.current,
      })
    const events = [
      'play',
      'pause',
      'ended',
      'timeupdate',
      'durationchange',
      'progress',
      'waiting',
      'playing',
      'canplay',
      'seeking',
      'seeked',
      'volumechange',
      'loadedmetadata',
      'emptied',
    ]
    for (const name of events) video.addEventListener(name, sync)
    document.addEventListener('fullscreenchange', sync)
    const onPlaying = () => setNeedsTap(false)
    video.addEventListener('playing', onPlaying)
    return () => {
      for (const name of events) video.removeEventListener(name, sync)
      document.removeEventListener('fullscreenchange', sync)
      video.removeEventListener('playing', onPlaying)
    }
  }, [])

  const togglePlay = useCallback(() => {
    const video = videoRef.current
    if (!video) return
    if (video.paused || video.ended) void video.play().catch(() => setNeedsTap(true))
    else video.pause()
  }, [])

  const seekTo = useCallback((seconds: number) => {
    const video = videoRef.current
    if (!video) return
    const end = Number.isFinite(video.duration) ? video.duration : Number.POSITIVE_INFINITY
    video.currentTime = Math.max(0, Math.min(seconds, end - 0.5))
  }, [])

  const seekBy = useCallback(
    (delta: number) => seekTo((videoRef.current?.currentTime ?? 0) + delta),
    [seekTo],
  )

  const toggleMute = useCallback(() => {
    const video = videoRef.current
    if (video) video.muted = !video.muted
  }, [])

  const toggleFullscreen = useCallback(() => {
    const stage = stageRef.current
    const video = videoRef.current as FullscreenVideo | null
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
      return
    }
    if (stage && document.fullscreenEnabled) {
      stage
        .requestFullscreen()
        .then(() => {
          // Phones: turn the picture sideways like native players. Unsupported (e.g. iOS): nothing happens.
          const orientation = screen.orientation as ScreenOrientation & {
            lock?: (value: string) => Promise<void>
          }
          if (matchMedia('(pointer: coarse)').matches)
            void orientation.lock?.('landscape').catch(() => {})
        })
        .catch(() => {})
    } else {
      // iPhone: only the video element itself can go full screen (native controls, native subtitles).
      video?.webkitEnterFullscreen?.()
    }
  }, [])

  const showControls = useCallback(() => {
    setControlsShown(true)
    clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setControlsShown(false), HIDE_CONTROLS_MS)
  }, [])
  useEffect(() => {
    showControls()
    return () => clearTimeout(hideTimer.current)
  }, [showControls])

  function handleStagePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType === 'mouse') {
      togglePlay()
      showControls()
    } else if (controlsShown) {
      setControlsShown(false)
    } else {
      showControls()
    }
  }

  // Keyboard: space/k play-pause, arrows ±10 s, f full screen, m mute.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (sheetOpen || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [role="slider"]')) return
      const action = keyAction(event.key, { togglePlay, seekBy, toggleFullscreen, toggleMute })
      if (!action) return
      if (event.key === ' ' && target?.closest('button')) return // the focused button handles it
      event.preventDefault()
      action()
      showControls()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [sheetOpen, togglePlay, seekBy, toggleFullscreen, toggleMute, showControls])

  // Lock screen / headset / notification controls.
  const poster = target.poster ?? target.backdrop
  useEffect(() => {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return
    const mediaSession = navigator.mediaSession
    mediaSession.metadata = new MediaMetadata({
      title: target.title,
      artist: target.seriesTitle ?? '',
      artwork: poster
        ? [
            {
              src: imageUrl(media, poster.itemId, 'Primary', { width: 512, tag: poster.tag }),
              sizes: '512x768',
            },
          ]
        : [],
    })
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => void videoRef.current?.play()],
      ['pause', () => videoRef.current?.pause()],
      ['seekbackward', (details) => seekBy(-(details.seekOffset ?? 10))],
      ['seekforward', (details) => seekBy(details.seekOffset ?? 30)],
      ['seekto', (details) => details.seekTime !== undefined && seekTo(details.seekTime)],
    ]
    for (const [action, handler] of handlers) {
      try {
        mediaSession.setActionHandler(action, handler)
      } catch {
        // action not supported by this browser
      }
    }
    return () => {
      mediaSession.metadata = null
      for (const [action] of handlers) {
        try {
          mediaSession.setActionHandler(action, null)
        } catch {
          // ignore
        }
      }
    }
  }, [target, poster, media, seekBy, seekTo])

  useEffect(() => {
    if (!('mediaSession' in navigator) || duration <= 0) return
    try {
      navigator.mediaSession.setPositionState?.({
        duration,
        position: Math.min(state.time, duration),
        playbackRate: 1,
      })
    } catch {
      // invalid state while seeking past the end: skip
    }
  }, [duration, state.time])

  // Up next (episodes): fetched near the end, shown in the last 30 s and when the episode ends.
  const remaining = duration > 0 ? duration - state.time : Number.POSITIVE_INFINITY
  const next = useQuery({
    ...Queries.nextTarget(target.id),
    enabled: target.kind === 'episode' && (remaining < 90 || state.ended),
  })
  const showUpNext =
    !upNextDismissed &&
    next.data !== undefined &&
    (state.ended || remaining <= UP_NEXT_LEAD_SECONDS)
  const playNext = useCallback(() => {
    if (next.data) navigate(watchPath(next.data.id), { replace: true })
  }, [next.data])

  // The <video> stays mounted on errors: its listeners are attached once.
  const error = fatal ?? sessionQuery.error
  const retry = () => {
    setFatal(null)
    if (sessionQuery.error) void sessionQuery.refetch()
    else restartWith({ allowDirectPlay: false })
  }

  const visible = controlsShown || state.paused || sheetOpen || needsTap
  const finished = state.ended && !showUpNext

  return (
    <Stage
      ref={stageRef}
      role="region"
      aria-label={t('player.label')}
      $hideCursor={!visible}
      onPointerMove={(event) => event.pointerType === 'mouse' && showControls()}
    >
      <Video
        ref={videoRef}
        playsInline
        preload="auto"
        crossOrigin={media.mediaMode === 'direct' ? 'anonymous' : undefined}
      >
        {session?.subtitleTracks
          .filter((track) => track.delivery === 'external' && track.url)
          .map((track) => (
            <track
              key={`${session.playSessionId}-${track.index}`}
              kind="subtitles"
              src={track.url}
              srcLang={track.language}
              label={track.label}
              data-index={track.index}
            />
          ))}
      </Video>
      <Hit onPointerUp={handleStagePointerUp} onDoubleClick={toggleFullscreen} />
      {cues.length > 0 && !nativeFullscreen && (
        <Captions
          aria-live="off"
          style={{
            bottom: Math.max(letterbox, visible ? CAPTIONS_ABOVE_CONTROLS : CAPTIONS_MIN_BOTTOM),
          }}
        >
          {cues.map((text, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: cues are replaced as a whole on every change
            <CaptionLine key={index}>{text}</CaptionLine>
          ))}
        </Captions>
      )}

      {error ? (
        <ErrorContent error={error} target={target} onRetry={retry} />
      ) : (
        <PlayerControls
          target={target}
          state={{ ...state, duration }}
          visible={visible}
          loading={sessionQuery.isPending || (state.waiting && !state.paused)}
          needsTap={needsTap}
          finished={finished}
          onClose={() => goBack('/')}
          onTogglePlay={togglePlay}
          onSeek={seekTo}
          onSeekBy={seekBy}
          onToggleMute={toggleMute}
          onToggleFullscreen={toggleFullscreen}
          onOpenTracks={session ? () => setSheetOpen(true) : undefined}
          onInteract={showControls}
          onReplay={() => {
            seekTo(0)
            void videoRef.current?.play()
          }}
        />
      )}

      {!error && showUpNext && next.data && (
        <UpNext
          next={next.data}
          ended={state.ended}
          onPlay={playNext}
          onCancel={() => setUpNextDismissed(true)}
        />
      )}

      {session && (
        <TrackSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          session={session}
          activeSubtitle={activeSubtitle}
          onAudio={(index) => {
            setSheetOpen(false)
            if (index !== session.audioStreamIndex) {
              restartWith({
                audioStreamIndex: index,
                subtitleStreamIndex: activeSubtitle,
                allowDirectPlay: false,
              })
            }
          }}
          onSubtitle={(index) => {
            const chosen = session.subtitleTracks.find((track) => track.index === index)
            const current = session.subtitleTracks.find(
              (track) => track.index === session.subtitleStreamIndex,
            )
            if (chosen?.delivery === 'burn-in' || current?.delivery === 'burn-in') {
              // Burned-in subtitles live in the video: the server has to restart the conversion.
              setSheetOpen(false)
              restartWith({ subtitleStreamIndex: index })
            } else {
              setSubtitleOverride(index)
            }
          }}
        />
      )}
    </Stage>
  )
}

function keyAction(
  key: string,
  actions: {
    togglePlay: () => void
    seekBy: (delta: number) => void
    toggleFullscreen: () => void
    toggleMute: () => void
  },
): (() => void) | undefined {
  switch (key) {
    case ' ':
    case 'k':
      return actions.togglePlay
    case 'ArrowLeft':
    case 'j':
      return () => actions.seekBy(-10)
    case 'ArrowRight':
    case 'l':
      return () => actions.seekBy(10)
    case 'f':
      return actions.toggleFullscreen
    case 'm':
      return actions.toggleMute
    default:
      return undefined
  }
}

function PlayerError(props: { error: unknown; onRetry: () => void }) {
  return (
    <Stage>
      <ErrorContent error={props.error} onRetry={props.onRetry} />
    </Stage>
  )
}

function ErrorContent(props: { error: unknown; target?: PlayTarget; onRetry: () => void }) {
  const { error, target, onRetry } = props
  const { t } = useI18n()
  const { media, session } = useSession()
  const message = error instanceof ApiError ? errorText(t, error) : t('player.error')
  return (
    <>
      <ErrorPanel role="alert">
        <ErrorTitle>{message}</ErrorTitle>
        <ErrorHint>{t('player.errorHint')}</ErrorHint>
        <ErrorActions>
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
          {target && (
            <LinkButton
              href={jellyfinWebUrl(media.publicUrl, target.id, session.server.id)}
              target="_blank"
              rel="noopener noreferrer"
              icon="external"
            >
              {t('title.openInJellyfin')}
            </LinkButton>
          )}
        </ErrorActions>
      </ErrorPanel>
      <CloseCorner>
        <IconButton
          icon="chevronDown"
          label={t('player.close')}
          variant="glass"
          onClick={() => goBack('/')}
        />
      </CloseCorner>
    </>
  )
}

const Stage = styled.div<{ $hideCursor?: boolean }>`
  position: fixed;
  inset: 0;
  overflow: hidden;
  background: #000;
  color: ${Colors.text.onMedia};
  cursor: ${(p) => (p.$hideCursor ? 'none' : 'default')};
  user-select: none;
  -webkit-user-select: none;
`

const Video = styled.video`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #000;

  &::cue {
    background: rgba(0, 0, 0, 0.62);
    color: #fff;
    font-family: inherit;
  }
`

const Captions = styled.div`
  position: absolute;
  right: ${Metrics.layout.gutter};
  left: ${Metrics.layout.gutter};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.xxs};
  pointer-events: none;
  transition: bottom ${Motion.duration.base} ${Motion.easing.standard};
`

const CaptionLine = styled.span`
  max-width: 42ch;
  padding: ${Metrics.space.xxs} ${Metrics.space.sm};
  border-radius: ${Radii.xs};
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  font-size: clamp(15px, 2.4vw, 28px);
  font-weight: ${Typography.weight.medium};
  line-height: ${Typography.lineHeight.snug};
  text-align: center;
  white-space: pre-line;
`

const Hit = styled.div`
  position: absolute;
  inset: 0;
`

const Center = styled.div`
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
`

const CloseCorner = styled.div`
  position: absolute;
  top: calc(${Metrics.space.md} + env(safe-area-inset-top));
  left: calc(${Metrics.layout.gutter} + env(safe-area-inset-left));
`

const ErrorPanel = styled.div`
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${Metrics.space.md};
  padding: ${Metrics.layout.gutter};
  text-align: center;
`

const ErrorTitle = styled.p`
  max-width: 32ch;
  font-size: ${Typography.size.title3};
  font-weight: ${Typography.weight.semibold};
`

const ErrorHint = styled.p`
  color: ${Colors.text.secondary};
`

const ErrorActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: ${Metrics.space.md};
  margin-top: ${Metrics.space.sm};
`
