import { type LibraryItem, type RecommendOutput, recommend } from '@wtw/core'
import { useMemo } from 'react'
import { useLibrary } from '../library/useLibrary.ts'
import { usePrefs } from '../prefs/usePrefs.ts'
import { useSession } from '../session/SessionContext.tsx'

/** Runs recommender V1 on the device over the cached library (D32). Recomputes only when its inputs change. */
export function useRecommendations() {
  const { session } = useSession()
  const library = useLibrary()
  const prefs = usePrefs()
  const dismissed = prefs.data?.notInterested

  const itemsById = useMemo(
    () => new Map<string, LibraryItem>((library.data ?? []).map((item) => [item.id, item])),
    [library.data],
  )

  const output = useMemo<RecommendOutput | null>(() => {
    if (!library.data) return null
    return recommend({ items: library.data, dismissed: dismissed ?? [], userId: session.user.id })
  }, [library.data, dismissed, session.user.id])

  return {
    output,
    itemsById,
    isLoading: library.isPending,
    isRefreshing: library.isFetching,
    error: library.error,
    refetch: library.refetch,
    dismissed: dismissed ?? [],
  }
}
