import { useQueries } from '@tanstack/react-query'
import {
  type ExternalRef,
  externalKey,
  type LibraryItem,
  type RecommendOutput,
  recommend,
  relatedSeedIds,
  resolveRelated,
} from '@wtw/core'
import { useEffect, useMemo, useState } from 'react'
import { Queries } from '../../api/queries.ts'
import { useLibrary } from '../library/useLibrary.ts'
import { usePrefs } from '../prefs/usePrefs.ts'
import { useSession } from '../session/SessionContext.tsx'

/** How long the first ranking waits for "fans also liked" lists before going ahead without them. */
const RELATED_WAIT_MS = 2000

/**
 * Runs the recommender on the device over the cached library (D32), with the user's onboarding picks (D61) and,
 * when the deployment has Trakt, "fans also liked" edges for their strongest titles (D58). Recomputes only when
 * its inputs change.
 */
export function useRecommendations() {
  const { session, config } = useSession()
  const library = useLibrary()
  const prefs = usePrefs()
  const dismissed = prefs.data?.notInterested
  const liked = prefs.data?.liked

  const itemsById = useMemo(
    () => new Map<string, LibraryItem>((library.data ?? []).map((item) => [item.id, item])),
    [library.data],
  )

  const related = useRelated(library.data, dismissed, liked, config.features.related)

  const output = useMemo<RecommendOutput | null>(() => {
    if (!library.data || !related.ready) return null
    return recommend({
      items: library.data,
      dismissed: dismissed ?? [],
      liked: liked ?? [],
      related: related.edges,
      userId: session.user.id,
    })
  }, [library.data, dismissed, liked, related.ready, related.edges, session.user.id])

  return {
    output,
    itemsById,
    isLoading: library.isPending || (library.data !== undefined && !related.ready),
    isRefreshing: library.isFetching,
    error: library.error,
    refetch: library.refetch,
    dismissed: dismissed ?? [],
    liked: liked ?? [],
    /** "Fans also liked" edges in use (undefined without Trakt). */
    related: related.edges,
  }
}

/** Trakt lists for the seed titles, mapped onto the library. Ready when all answered, or after a short wait. */
function useRelated(
  items: LibraryItem[] | undefined,
  dismissed: string[] | undefined,
  liked: string[] | undefined,
  enabled: boolean,
) {
  const seeds = useMemo(() => {
    if (!enabled || !items) return []
    const byId = new Map(items.map((item) => [item.id, item]))
    return relatedSeedIds({ items, dismissed: dismissed ?? [], liked: liked ?? [] })
      .map((id) => byId.get(id))
      .filter((item): item is LibraryItem => item !== undefined)
      .map((item) => ({ item, key: externalKey(item) }))
      .filter((seed): seed is { item: LibraryItem; key: string } => seed.key !== null)
  }, [items, dismissed, liked, enabled])

  const results = useQueries({
    queries: seeds.map((seed) => Queries.related(seed.item.kind, seed.key)),
  })
  const settled = results.every((result) => !result.isPending)
  const dataStamp = results.map((result) => result.dataUpdatedAt).join(',')

  const [waitedOut, setWaitedOut] = useState(false)
  useEffect(() => {
    if (settled || !enabled) return
    const timer = setTimeout(() => setWaitedOut(true), RELATED_WAIT_MS)
    return () => clearTimeout(timer)
  }, [settled, enabled])

  // biome-ignore lint/correctness/useExhaustiveDependencies: dataStamp changes exactly when an answer arrives
  const edges = useMemo(() => {
    if (!items || seeds.length === 0) return undefined
    const raw = new Map<string, ExternalRef[]>()
    seeds.forEach((seed, index) => {
      const related = results[index]?.data?.related
      if (related) raw.set(seed.item.id, related)
    })
    return raw.size > 0 ? resolveRelated(items, raw) : undefined
  }, [items, seeds, dataStamp])

  return { edges, ready: !enabled || settled || waitedOut }
}
