import { queryOptions } from '@tanstack/react-query'
import { Api } from './endpoints.ts'

/** Query registry (Queries layer): keys and fetchers in one place, consumed by hooks. */

export const queryKeys = {
  config: ['config'] as const,
  session: ['session'] as const,
  library: (userId: string) => ['library', userId] as const,
  item: (id: string) => ['item', id] as const,
  localTrailer: (id: string) => ['local-trailer', id] as const,
  clip: (id: string) => ['clip', id] as const,
  prefs: (userId: string) => ['prefs', userId] as const,
  playTarget: (id: string) => ['play-target', id] as const,
  nextTarget: (id: string) => ['next-target', id] as const,
}

export const Queries = {
  config: queryOptions({
    queryKey: queryKeys.config,
    queryFn: ({ signal }) => Api.config(signal),
    staleTime: Number.POSITIVE_INFINITY,
  }),
  session: queryOptions({
    queryKey: queryKeys.session,
    queryFn: ({ signal }) => Api.session(signal),
    staleTime: Number.POSITIVE_INFINITY,
  }),
  item: (id: string) =>
    queryOptions({
      queryKey: queryKeys.item(id),
      queryFn: ({ signal }) => Api.item(id, signal),
      staleTime: 5 * 60_000,
    }),
  localTrailer: (id: string) =>
    queryOptions({
      queryKey: queryKeys.localTrailer(id),
      queryFn: ({ signal }) => Api.localTrailer(id, signal),
      staleTime: 30 * 60_000,
      retry: false,
    }),
  clip: (id: string) =>
    queryOptions({
      queryKey: queryKeys.clip(id),
      queryFn: ({ signal }) => Api.clip(id, signal),
      staleTime: 30 * 60_000,
      retry: false,
    }),
  /** Resume points change with every playback: always refetch when a screen asks. */
  playTarget: (id: string) =>
    queryOptions({
      queryKey: queryKeys.playTarget(id),
      queryFn: ({ signal }) => Api.playTarget(id, signal),
      staleTime: 0,
      retry: 1,
    }),
  nextTarget: (id: string) =>
    queryOptions({
      queryKey: queryKeys.nextTarget(id),
      queryFn: ({ signal }) => Api.nextTarget(id, signal),
      staleTime: 60_000,
      retry: false,
    }),
  prefs: (userId: string) =>
    queryOptions({
      queryKey: queryKeys.prefs(userId),
      queryFn: ({ signal }) => Api.prefs(signal),
      staleTime: 60_000,
    }),
}
