import { useQuery } from '@tanstack/react-query'
import { type ClipInfo, type LibraryItem, preferLanguage } from '@wtw/core'
import { Colors, IconButton, KenBurnsImage, Metrics, Motion, Typography } from '@wtw/ui'
import { useEffect, useMemo, useState } from 'react'
import styled from 'styled-components'
import { Queries } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { probeCapabilities } from '../watch/capabilities.ts'
import { useYoutubeAuto } from './playbackPrefs.ts'
import { type PlaybackWindow, VideoTrailer } from './VideoTrailer.tsx'
import { YouTubeTrailer } from './YouTubeTrailer.tsx'

/** What a teaser shows: a trailer (local or YouTube) or a scene from the media itself (D63). */
export type TeaserSide = 'trailer' | 'scene'

/** What the trailer/scene switch can offer, and what's on screen. */
export interface TeaserStatus {
  /** The side on screen or loading. */
  side: TeaserSide
  /** Actually playing (not loading, not the backdrop), so labels stay honest. */
  playing: boolean
  /** A trailer exists and not every one has failed. */
  trailer: boolean
  /** A scene isn't known to be unavailable (it's only checked when first asked for). */
  scene: boolean
}

type Source =
  | { kind: 'local'; key: string; url: string }
  | { kind: 'youtube'; key: string; videoId: string; language?: string }
  | { kind: 'clip'; key: string; url: string; window: PlaybackWindow }

interface TrailerPlayerProps {
  item: LibraryItem
  /** Only the active item plays; the others show their backdrop. */
  active: boolean
  backdropUrl?: string
  onProgress?: (fraction: number) => void
  /** Which side to show (D63). Trailer by default; either one falls back to the other when it can't play. */
  side?: TeaserSide
  /** What the switch can offer and what's playing. */
  onStatusChange?: (status: TeaserStatus) => void
}

/**
 * Teaser source ladder (D6): Jellyfin local trailer → YouTube trailer(s) → ~25 s clip from the media itself →
 * Ken Burns backdrop. Each failure moves to the next rung silently. The clip is only requested once every trailer
 * has failed, so Jellyfin is never asked to stream or transcode when a trailer works.
 * Within each rung, the app's language comes first when there is a choice (D62).
 * Asking for the scene side (D63) puts the clip first instead; a trailer still covers for a clip that can't play.
 */
export function TrailerPlayer(props: TrailerPlayerProps) {
  const { item, active, backdropUrl, onProgress, side = 'trailer', onStatusChange } = props
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const [playingKey, setPlayingKey] = useState<string | null>(null)
  /** A transcoded clip that played to its end: the backdrop returns instead of a second transcode. */
  const [endedKey, setEndedKey] = useState<string | null>(null)
  const [requestedSide, setRequestedSide] = useState(side)
  const { t, locale } = useI18n()
  const youtubeAuto = useYoutubeAuto()
  const [youtubeConsent, setYoutubeConsent] = useState(false)
  if (!active && playingKey !== null) setPlayingKey(null) // re-activation must fade in again, not flash
  if (side !== requestedSide) {
    // An explicit switch may replay a clip that already ended.
    setRequestedSide(side)
    setEndedKey(null)
  }

  const hasLocal = item.trailers.localCount > 0
  const local = useQuery({ ...Queries.localTrailer(item.id, locale), enabled: active && hasLocal })

  const trailers = useMemo<Source[]>(() => {
    const list: Source[] = []
    if (local.data?.url)
      list.push({ kind: 'local', key: `local:${local.data.url}`, url: local.data.url })
    const languages = item.trailers.languages ?? {}
    for (const videoId of preferLanguage(item.trailers.youtube, (id) => languages[id], locale))
      list.push({ kind: 'youtube', key: `yt:${videoId}`, videoId, language: languages[videoId] })
    return list
  }, [local.data?.url, item.trailers.youtube, item.trailers.languages, locale])

  // While the local trailer URL resolves, don't jump ahead.
  const waitingForLocal = hasLocal && local.isPending && active
  const trailersExhausted = !waitingForLocal && trailers.every((source) => failed.has(source.key))
  const wantScene = side === 'scene'
  const clip = useQuery({
    ...Queries.clip(item.id, locale, probeCapabilities().nativeHls),
    enabled: active && (wantScene || trailersExhausted),
  })
  const scene = useMemo(() => (clip.data ? clipSource(clip.data) : undefined), [clip.data])
  const sceneFailed = clip.isError || (scene !== undefined && failed.has(scene.key))
  const sceneLoading = wantScene && !sceneFailed && scene === undefined

  const sources = useMemo<Source[]>(() => {
    if (!scene) return trailers
    return wantScene ? [scene, ...trailers] : [...trailers, scene]
  }, [trailers, scene, wantScene])
  // Scene side: wait for the clip rather than flash a trailer. Trailer side: wait for the local trailer URL.
  const holding = wantScene && !sceneFailed ? sceneLoading : waitingForLocal
  const current = holding ? undefined : sources.find((source) => !failed.has(source.key))
  const fail = (key: string) => setFailed((previous) => new Set(previous).add(key))
  const progress = onProgress ?? (() => {})

  // Privacy mode (D48): YouTube is only contacted after a tap.
  const youtubeGated = current?.kind === 'youtube' && !youtubeAuto && !youtubeConsent
  const ended = current !== undefined && current.key === endedKey
  const playing = active && current !== undefined && playingKey === current.key && !ended
  const trailerAvailable =
    (hasLocal && local.isPending) || trailers.some((source) => !failed.has(source.key))
  const shownSide: TeaserSide = current
    ? current.kind === 'clip'
      ? 'scene'
      : 'trailer'
    : (wantScene && !sceneFailed) || !trailerAvailable
      ? 'scene'
      : 'trailer'
  useEffect(
    () =>
      onStatusChange?.({
        side: shownSide,
        playing,
        trailer: trailerAvailable,
        scene: !sceneFailed,
      }),
    [shownSide, playing, trailerAvailable, sceneFailed, onStatusChange],
  )

  return (
    <Stage>
      <KenBurnsImage src={backdropUrl} paused={!active} />
      {active && current && youtubeGated && (
        <Gate>
          <IconButton
            icon="play"
            label={t('feed.playYoutube')}
            variant="glass"
            size="lg"
            onClick={() => setYoutubeConsent(true)}
          />
          <GateText aria-hidden>{t('feed.playYoutube')}</GateText>
        </Gate>
      )}
      {active && current && !youtubeGated && !ended && (
        <Layer $visible={playingKey === current.key}>
          {current.kind === 'youtube' ? (
            <YouTubeTrailer
              key={current.key}
              videoId={current.videoId}
              locale={locale}
              trailerLanguage={current.language}
              onPlaying={() => setPlayingKey(current.key)}
              onProgress={progress}
              onFail={() => fail(current.key)}
            />
          ) : (
            <VideoTrailer
              key={current.key}
              src={current.url}
              poster={backdropUrl}
              window={current.kind === 'clip' ? current.window : undefined}
              onPlaying={() => setPlayingKey(current.key)}
              onProgress={progress}
              onFail={() => fail(current.key)}
              // A transcoded clip plays once, then the backdrop returns (no second transcode).
              onEnded={() => setEndedKey(current.key)}
            />
          )}
        </Layer>
      )}
    </Stage>
  )
}

function clipSource(info: ClipInfo): Source {
  if (info.mode === 'direct') {
    // The media fragment lets the browser start fetching near the window; VideoTrailer also seeks explicitly.
    return {
      kind: 'clip',
      key: `clip:${info.url}`,
      url: `${info.url}#t=${info.startSeconds}`,
      window: { start: info.startSeconds, duration: info.durationSeconds, loop: true },
    }
  }
  if (info.mode === 'hls') {
    // Safari/iOS (D64): the playlist spans the whole title, like the file itself; it plays once (it's a transcode).
    return {
      kind: 'clip',
      key: `clip:${info.url}`,
      url: info.url,
      window: { start: info.startSeconds, duration: info.durationSeconds, loop: false },
    }
  }
  // Progressive transcodes already begin at the start point, so their timeline starts at 0.
  return {
    kind: 'clip',
    key: `clip:${info.url}`,
    url: info.url,
    window: { start: 0, duration: info.durationSeconds, loop: false },
  }
}

/** Privacy gate: our own button on our own backdrop (no YouTube player exists yet, so nothing covers one). */
const Gate = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${Metrics.space.sm};
  background: ${Colors.scrim};
`

const GateText = styled.span`
  color: ${Colors.text.onMedia};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
`

const Stage = styled.div`
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: ${Colors.canvas};
`

/** The player fades in only once it is actually playing, so the backdrop covers loading black frames. */
const Layer = styled.div<{ $visible: boolean }>`
  position: absolute;
  inset: 0;
  opacity: ${(p) => (p.$visible ? 1 : 0)};
  transition: opacity ${Motion.duration.slower} ${Motion.easing.standard};
`
