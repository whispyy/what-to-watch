import { queryOptions } from '@tanstack/react-query'
import type { ExternalKind } from '@wtw/core'
import { Api } from './endpoints.ts'

/** Query registry (Queries layer): keys and fetchers in one place, consumed by hooks. */

export const queryKeys = {
  config: ['config'] as const,
  session: ['session'] as const,
  library: (userId: string) => ['library', userId] as const,
  item: (id: string) => ['item', id] as const,
  localTrailer: (id: string, lang: string) => ['local-trailer', id, lang] as const,
  clip: (id: string, lang: string, hls: boolean) => ['clip', id, lang, hls] as const,
  prefs: (userId: string) => ['prefs', userId] as const,
  playTarget: (id: string) => ['play-target', id] as const,
  nextTarget: (id: string) => ['next-target', id] as const,
  related: (kind: string, key: string) => ['related', kind, key] as const,
  night: ['night'] as const,
  nightUsers: ['night', 'users'] as const,
  nightMembers: ['night', 'members'] as const,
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
  localTrailer: (id: string, lang: string) =>
    queryOptions({
      queryKey: queryKeys.localTrailer(id, lang),
      queryFn: ({ signal }) => Api.localTrailer(id, lang, signal),
      staleTime: 30 * 60_000,
      retry: false,
    }),
  clip: (id: string, lang: string, hls: boolean) =>
    queryOptions({
      queryKey: queryKeys.clip(id, lang, hls),
      queryFn: ({ signal }) => Api.clip(id, lang, hls, signal),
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
  /** Trakt lists barely change: a week, like the server-side cache (D58). */
  related: (kind: ExternalKind, key: string) =>
    queryOptions({
      queryKey: queryKeys.related(kind, key),
      queryFn: ({ signal }) => Api.related(kind, key, signal),
      staleTime: 7 * 24 * 3600_000,
      gcTime: 24 * 3600_000,
      retry: false,
    }),
  night: queryOptions({
    queryKey: queryKeys.night,
    queryFn: ({ signal }) => Api.night(signal),
    staleTime: 0,
  }),
  nightUsers: queryOptions({
    queryKey: queryKeys.nightUsers,
    queryFn: ({ signal }) => Api.nightUsers(signal),
    staleTime: 0,
  }),
  nightMembers: queryOptions({
    queryKey: queryKeys.nightMembers,
    queryFn: ({ signal }) => Api.nightMembers(signal),
    staleTime: 60_000,
  }),
  prefs: (userId: string) =>
    queryOptions({
      queryKey: queryKeys.prefs(userId),
      queryFn: ({ signal }) => Api.prefs(signal),
      staleTime: 60_000,
    }),
}
