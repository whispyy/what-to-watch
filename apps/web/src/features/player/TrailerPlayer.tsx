import { useQuery } from '@tanstack/react-query'
import type { LibraryItem } from '@wtw/core'
import { Colors, KenBurnsImage, Motion } from '@wtw/ui'
import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { Queries } from '../../api/queries.ts'
import { VideoTrailer } from './VideoTrailer.tsx'
import { YouTubeTrailer } from './YouTubeTrailer.tsx'

type Source =
  | { kind: 'local'; key: string; url: string }
  | { kind: 'youtube'; key: string; videoId: string }

interface TrailerPlayerProps {
  item: LibraryItem
  /** Only the active item plays; the others show their backdrop. */
  active: boolean
  backdropUrl?: string
  onProgress?: (fraction: number) => void
}

/**
 * Teaser source ladder (D6): Jellyfin local trailer → YouTube trailer(s) → Ken Burns backdrop.
 * (The ~25 s clip from the media itself comes in Phase 2.) Each failure moves to the next source silently.
 */
export function TrailerPlayer(props: TrailerPlayerProps) {
  const { item, active, backdropUrl, onProgress } = props
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const [playingKey, setPlayingKey] = useState<string | null>(null)
  if (!active && playingKey !== null) setPlayingKey(null) // re-activation must fade in again, not flash

  const hasLocal = item.trailers.localCount > 0
  const local = useQuery({ ...Queries.localTrailer(item.id), enabled: active && hasLocal })

  const sources = useMemo<Source[]>(() => {
    const list: Source[] = []
    if (local.data?.url)
      list.push({ kind: 'local', key: `local:${local.data.url}`, url: local.data.url })
    for (const videoId of item.trailers.youtube)
      list.push({ kind: 'youtube', key: `yt:${videoId}`, videoId })
    return list
  }, [local.data?.url, item.trailers.youtube])

  // While the local trailer URL resolves, don't jump to YouTube.
  const waitingForLocal = hasLocal && local.isPending && active
  const current = waitingForLocal ? undefined : sources.find((source) => !failed.has(source.key))
  const fail = (key: string) => setFailed((previous) => new Set(previous).add(key))
  const progress = onProgress ?? (() => {})

  return (
    <Stage>
      <KenBurnsImage src={backdropUrl} paused={!active} />
      {active && current && (
        <Layer $visible={playingKey === current.key}>
          {current.kind === 'local' ? (
            <VideoTrailer
              key={current.key}
              src={current.url}
              poster={backdropUrl}
              onPlaying={() => setPlayingKey(current.key)}
              onProgress={progress}
              onFail={() => fail(current.key)}
            />
          ) : (
            <YouTubeTrailer
              key={current.key}
              videoId={current.videoId}
              onPlaying={() => setPlayingKey(current.key)}
              onProgress={progress}
              onFail={() => fail(current.key)}
            />
          )}
        </Layer>
      )}
    </Stage>
  )
}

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
