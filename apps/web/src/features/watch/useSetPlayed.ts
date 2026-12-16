import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { LibraryItem } from '@wtw/core'
import { Api } from '../../api/endpoints.ts'
import { queryKeys } from '../../api/queries.ts'
import { useSession } from '../session/SessionContext.tsx'

/** Mark a title watched or unwatched in Jellyfin. Optimistic on the cached library, then refetched. */
export function useSetPlayed() {
  const { session } = useSession()
  const queryClient = useQueryClient()
  const key = queryKeys.library(session.user.id)

  return useMutation({
    mutationFn: (variables: { id: string; value: boolean }) =>
      Api.setPlayed(variables.id, variables.value),
    onMutate: async ({ id, value }) => {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<LibraryItem[]>(key)
      queryClient.setQueryData<LibraryItem[]>(key, (items) =>
        items?.map((item) =>
          item.id !== id
            ? item
            : {
                ...item,
                userData: {
                  ...item.userData,
                  played: value,
                  positionMinutes: undefined,
                  playedPercentage: value ? 100 : 0,
                  unplayedCount:
                    item.kind === 'series' ? (value ? 0 : item.episodeCount) : undefined,
                },
              },
        ),
      )
      return { previous }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous)
    },
    onSettled: (_data, _error, { id }) => {
      void queryClient.invalidateQueries({ queryKey: key })
      void queryClient.invalidateQueries({ queryKey: queryKeys.item(id) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.playTarget(id) })
    },
  })
}
