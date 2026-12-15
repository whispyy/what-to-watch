import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LibraryItem } from '@wtw/core'
import { useEffect, useState } from 'react'
import { Api } from '../../api/endpoints.ts'
import { queryKeys } from '../../api/queries.ts'
import { idbGet, idbSet } from '../../lib/idb.ts'
import { useSession } from '../session/SessionContext.tsx'

/**
 * The user's whole library (movies + series), the input of the on-device recommender (D32).
 * Stale-while-revalidate: the IndexedDB snapshot renders instantly, the network refresh follows, and coming back
 * to the tab (e.g. after watching in Jellyfin) refetches so freshly watched titles leave the feed.
 */

const PAGE_SIZE = 500
const STALE_MS = 2 * 60_000

interface CachedLibrary {
  items: LibraryItem[]
  savedAt: number
}

async function fetchWholeLibrary(signal: AbortSignal): Promise<LibraryItem[]> {
  const first = await Api.libraryPage(0, PAGE_SIZE, signal)
  const remaining: number[] = []
  for (let start = PAGE_SIZE; start < first.total; start += PAGE_SIZE) remaining.push(start)
  const rest = await Promise.all(
    remaining.map((start) => Api.libraryPage(start, PAGE_SIZE, signal)),
  )
  return [first, ...rest].flatMap((page) => page.items)
}

export function useLibrary() {
  const { session } = useSession()
  const queryClient = useQueryClient()
  const queryKey = queryKeys.library(session.user.id)
  const cacheKey = `library:${session.server.id}:${session.user.id}`
  const [cacheChecked, setCacheChecked] = useState(false)

  useEffect(() => {
    let cancelled = false
    idbGet<CachedLibrary>(cacheKey).then((cached) => {
      if (cancelled) return
      if (cached?.items && !queryClient.getQueryData(queryKeys.library(session.user.id))) {
        queryClient.setQueryData(queryKeys.library(session.user.id), cached.items, {
          updatedAt: cached.savedAt,
        })
      }
      setCacheChecked(true)
    })
    return () => {
      cancelled = true
    }
  }, [cacheKey, queryClient, session.user.id])

  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const items = await fetchWholeLibrary(signal)
      void idbSet(cacheKey, { items, savedAt: Date.now() } satisfies CachedLibrary)
      return items
    },
    enabled: cacheChecked,
    staleTime: STALE_MS,
    refetchOnWindowFocus: true,
  })
}
