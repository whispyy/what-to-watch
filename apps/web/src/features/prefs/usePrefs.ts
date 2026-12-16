import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type AppPrefs, setLiked, toggleNotInterested } from '@wtw/core'
import { Api } from '../../api/endpoints.ts'
import { Queries, queryKeys } from '../../api/queries.ts'
import { useSession } from '../session/SessionContext.tsx'

/** Per-user preferences stored in Jellyfin (D21): the "not interested" list. */
export function usePrefs() {
  const { session } = useSession()
  return useQuery(Queries.prefs(session.user.id))
}

const EMPTY_PREFS: AppPrefs = { notInterested: [], liked: [] }

/** Onboarding picks (D61): replaces the "titles I enjoyed" list. Optimistic, like "not interested". */
export function useSetLiked() {
  const { session } = useSession()
  const queryClient = useQueryClient()
  const key = queryKeys.prefs(session.user.id)
  return useMutation({
    mutationFn: (ids: string[]) => Api.setLiked(ids),
    onMutate: async (ids) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<AppPrefs>(key)
      queryClient.setQueryData<AppPrefs>(key, setLiked(previous ?? EMPTY_PREFS, ids))
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
    },
    onSuccess: (prefs) => queryClient.setQueryData(key, prefs),
  })
}

/** Optimistic: the title leaves the feed immediately, and comes back if the server refuses. */
export function useNotInterested() {
  const { session } = useSession()
  const queryClient = useQueryClient()
  const key = queryKeys.prefs(session.user.id)

  return useMutation({
    mutationFn: (variables: { id: string; value: boolean }) =>
      Api.setNotInterested(variables.id, variables.value),
    onMutate: async ({ id, value }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<AppPrefs>(key)
      queryClient.setQueryData<AppPrefs>(
        key,
        toggleNotInterested(previous ?? EMPTY_PREFS, id, value),
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
    },
    onSuccess: (prefs) => queryClient.setQueryData(key, prefs),
  })
}
