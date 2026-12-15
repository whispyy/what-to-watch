import type { LibraryItem } from '@wtw/core'
import { EmptyState, Media, Metrics, PosterCard, TextField } from '@wtw/ui'
import { useDeferredValue, useMemo, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { useLibrary } from '../library/useLibrary.ts'

/** Instant search over the cached library (no server round-trip): titles, people, genres, keywords, year. */
export function SearchScreen() {
  const { t } = useI18n()
  const artwork = useArtwork()
  const library = useLibrary()
  const [query, setQuery] = useState('')
  const deferred = useDeferredValue(query)
  const results = useMemo(
    () => searchLibrary(library.data ?? [], deferred),
    [library.data, deferred],
  )
  const trimmed = deferred.trim()

  return (
    <Page>
      <TextField
        label={t('search.label')}
        hideLabel
        type="search"
        icon="search"
        placeholder={t('search.placeholder')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        autoComplete="off"
        enterKeyHint="search"
      />
      {!trimmed ? (
        <EmptyState
          icon="search"
          title={t('search.emptyTitle')}
          description={t('search.emptyDescription')}
        />
      ) : results.length === 0 ? (
        <EmptyState icon="search" title={t('search.noResults', { query: trimmed })} />
      ) : (
        <Grid>
          {results.map((item) => (
            <PosterCard
              key={item.id}
              title={item.title}
              subtitle={item.year ? String(item.year) : undefined}
              imageUrl={artwork.poster(item, 180)}
              onSelect={() => navigate(`/title/${item.id}`)}
            />
          ))}
        </Grid>
      )}
    </Page>
  )
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** Every word must match somewhere; titles that start with the query rank first. */
export function searchLibrary(
  items: readonly LibraryItem[],
  query: string,
  limit = 60,
): LibraryItem[] {
  const q = normalize(query.trim())
  if (!q) return []
  const words = q.split(/\s+/)
  const scored: Array<{ item: LibraryItem; rank: number }> = []
  for (const item of items) {
    const title = normalize(`${item.title} ${item.originalTitle ?? ''}`)
    const people = normalize(item.people.map((p) => p.name).join(' '))
    const keywords = normalize([...item.genres, ...item.tags].join(' '))
    const haystack = `${title} ${people} ${keywords} ${item.year ?? ''}`
    if (!words.every((word) => haystack.includes(word))) continue
    const rank = title.startsWith(q) ? 0 : title.includes(q) ? 1 : people.includes(q) ? 2 : 3
    scored.push({ item, rank })
  }
  return scored
    .sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title))
    .slice(0, limit)
    .map((entry) => entry.item)
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
  max-width: 1200px;
  padding: calc(${Metrics.space.lg} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.xxl};
`

const Grid = styled.div`
  display: grid;
  /* minmax(0, …): long nowrap captions must not widen a column (grid blowout). */
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: ${Metrics.space.lg} ${Metrics.space.md};

  ${Media.md} {
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  }
`
