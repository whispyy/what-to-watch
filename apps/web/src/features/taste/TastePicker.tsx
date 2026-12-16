import { genreKeys, type LibraryItem, qualityOf } from '@wtw/core'
import { Button, Colors, Media, Metrics, PosterCard, Typography } from '@wtw/ui'
import { useMemo, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { useArtwork } from '../library/artwork.ts'

/**
 * "Pick a few you enjoyed" (D61): the fastest way out of cold start. Shows well-rated titles from the library,
 * spread across genres, plus the ones already picked. The picks never come back as recommendations.
 */

const CANDIDATES = 30

/** Best-rated titles with artwork, taken round-robin across genres so one genre doesn't fill the grid. */
export function tasteCandidates(
  items: readonly LibraryItem[],
  picked: readonly string[],
): LibraryItem[] {
  const pickedSet = new Set(picked)
  const groups = new Map<string, LibraryItem[]>()
  for (const item of [...items].sort((a, b) => qualityOf(b) - qualityOf(a))) {
    if (!item.images.primary || pickedSet.has(item.id)) continue
    const key = [...genreKeys(item.genres)][0] ?? 'other'
    const group = groups.get(key) ?? []
    group.push(item)
    groups.set(key, group)
  }
  const out = items.filter((item) => pickedSet.has(item.id))
  const queues = [...groups.values()]
  while (out.length < CANDIDATES && queues.some((queue) => queue.length > 0)) {
    for (const queue of queues) {
      const next = queue.shift()
      if (next && out.length < CANDIDATES) out.push(next)
    }
  }
  return out
}

export function TastePicker(props: {
  items: readonly LibraryItem[]
  initial: readonly string[]
  onDone: (ids: string[]) => void
  onSkip?: () => void
  busy?: boolean
  /** On a page with the tab bar, the action bar sticks just above it. */
  aboveTabBar?: boolean
}) {
  const { items, initial, onDone, onSkip, busy, aboveTabBar = false } = props
  const { t } = useI18n()
  const artwork = useArtwork()
  const [selected, setSelected] = useState<string[]>([...initial])
  const candidates = useMemo(() => tasteCandidates(items, initial), [items, initial])

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id) ? current.filter((x) => x !== id) : [...current, id],
    )

  return (
    <Wrapper>
      <Intro>
        <Heading>{t('taste.title')}</Heading>
        <Muted>{t('taste.intro')}</Muted>
      </Intro>
      <Grid role="group" aria-label={t('taste.title')}>
        {candidates.map((item) => (
          <PosterCard
            key={item.id}
            title={item.title}
            subtitle={item.year ? String(item.year) : undefined}
            imageUrl={artwork.poster(item, 160)}
            selected={selected.includes(item.id)}
            onSelect={() => toggle(item.id)}
          />
        ))}
      </Grid>
      <Footer $aboveTabBar={aboveTabBar}>
        {onSkip && (
          <Button variant="ghost" onClick={onSkip}>
            {t('taste.skip')}
          </Button>
        )}
        <Button
          disabled={busy || (selected.length === 0 && initial.length === 0)}
          onClick={() => onDone(selected)}
        >
          {selected.length > 0 ? t('taste.done', { count: selected.length }) : t('taste.save')}
        </Button>
      </Footer>
    </Wrapper>
  )
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
`

const Intro = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
`

const Heading = styled.h2`
  font-size: ${Typography.size.title2};
  font-weight: ${Typography.weight.bold};
  letter-spacing: ${Typography.tracking.tight};
`

const Muted = styled.p`
  color: ${Colors.text.secondary};
`

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: ${Metrics.space.md};

  ${Media.md} {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }

  ${Media.lg} {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
`

const Footer = styled.div<{ $aboveTabBar: boolean }>`
  position: sticky;
  bottom: ${(p) => (p.$aboveTabBar ? `calc(${Metrics.layout.tabBarHeight} + env(safe-area-inset-bottom))` : '0')};
  z-index: 1;
  display: flex;
  justify-content: flex-end;
  gap: ${Metrics.space.md};
  padding: ${Metrics.space.md} 0 calc(${Metrics.space.md} + env(safe-area-inset-bottom));
  background: linear-gradient(to top, ${Colors.canvas} 70%, transparent);

  ${Media.md} {
    bottom: 0;
  }
`
