import type {
  AppConfig,
  AppPrefs,
  ClipInfo,
  ExternalKind,
  ExternalRef,
  ItemDetail,
  LibraryItem,
  LibraryPage,
  PlaybackReport,
  PlaybackRequest,
  PlaybackSession,
  PlayTarget,
  QuickConnectPoll,
  QuickConnectStart,
  ServerProbe,
  SessionView,
} from '@wtw/core'
import { readJson, removeKey, writeJson } from '../lib/storage.ts'
import { ApiError, apiFetch } from './client.ts'

export interface NightGuest {
  id: string
  name: string
}

export interface NightView {
  guests: NightGuest[]
  quickConnect: boolean
}

export interface NightUser {
  id: string
  name: string
  hasPassword: boolean
}

export interface NightMemberView {
  userId: string
  name: string
  items: Array<{ id: string; userData: LibraryItem['userData'] }>
  dismissed: string[]
  liked: string[]
}

export const OFFLINE_KEYS = { config: 'wtw.config', session: 'wtw.session' } as const

function isNetworkError(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'network'
}

/** Typed calls to our backend (Client layer: no React here). */

export const Api = {
  /** Remembered for offline launches of the installed app (no secrets: the token stays in the httpOnly cookie). */
  config: async (signal?: AbortSignal): Promise<AppConfig> => {
    try {
      const config = await apiFetch<AppConfig>('/api/config', { signal })
      writeJson(OFFLINE_KEYS.config, config)
      return config
    } catch (error) {
      const cached = isNetworkError(error) ? readJson<AppConfig>(OFFLINE_KEYS.config) : null
      if (cached) return cached
      throw error
    }
  },

  /** Resolves to null when nobody is signed in (not an error for the app). Offline: the last known session. */
  session: async (signal?: AbortSignal): Promise<SessionView | null> => {
    try {
      const session = await apiFetch<SessionView>('/api/auth/session', { signal })
      writeJson(OFFLINE_KEYS.session, session)
      return session
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        removeKey(OFFLINE_KEYS.session)
        return null
      }
      const cached = isNetworkError(error) ? readJson<SessionView>(OFFLINE_KEYS.session) : null
      if (cached) return cached
      throw error
    }
  },

  probeServer: (url: string | undefined, signal?: AbortSignal) =>
    apiFetch<ServerProbe>(`/api/auth/server${url ? `?${new URLSearchParams({ url })}` : ''}`, {
      signal,
    }),

  login: (body: { url?: string; username: string; password: string }) =>
    apiFetch<SessionView>('/api/auth/login', { method: 'POST', body }),

  startQuickConnect: (url?: string) =>
    apiFetch<QuickConnectStart>('/api/auth/quick-connect', { method: 'POST', body: { url } }),

  pollQuickConnect: () =>
    apiFetch<QuickConnectPoll>('/api/auth/quick-connect/poll', { method: 'POST' }),

  logout: async () => {
    removeKey(OFFLINE_KEYS.session)
    await apiFetch<void>('/api/auth/logout', { method: 'POST' })
  },

  libraryPage: (start: number, limit: number, signal?: AbortSignal) =>
    apiFetch<LibraryPage>(`/api/library?start=${start}&limit=${limit}`, { signal }),

  item: (id: string, signal?: AbortSignal) =>
    apiFetch<ItemDetail>(`/api/items/${encodeURIComponent(id)}`, { signal }),

  /** `lang`: the app language, so the server prefers a trailer or audio track in it (D62). */
  localTrailer: (id: string, lang: string, signal?: AbortSignal) =>
    apiFetch<{ url: string }>(
      `/api/items/${encodeURIComponent(id)}/local-trailer?${new URLSearchParams({ lang })}`,
      { signal },
    ),

  /** `hls`: this browser plays HLS natively (Safari, iOS) and needs it for a transcoded clip (D64). */
  clip: (id: string, lang: string, hls: boolean, signal?: AbortSignal) =>
    apiFetch<ClipInfo>(
      `/api/items/${encodeURIComponent(id)}/clip?${new URLSearchParams({ lang, ...(hls ? { hls: '1' } : {}) })}`,
      { signal },
    ),

  playTarget: (id: string, signal?: AbortSignal) =>
    apiFetch<PlayTarget>(`/api/play/${encodeURIComponent(id)}`, { signal }),

  nextTarget: (id: string, signal?: AbortSignal) =>
    apiFetch<PlayTarget>(`/api/play/${encodeURIComponent(id)}/next`, { signal }),

  playbackSession: (id: string, request: PlaybackRequest, signal?: AbortSignal) =>
    apiFetch<PlaybackSession>(`/api/play/${encodeURIComponent(id)}/session`, {
      method: 'POST',
      body: request,
      signal,
    }),

  reportPlayback: (
    event: 'start' | 'progress' | 'stopped',
    report: PlaybackReport,
    options: { keepalive?: boolean } = {},
  ) =>
    apiFetch<void>(`/api/playback/${event}`, {
      method: 'POST',
      body: report,
      keepalive: options.keepalive,
    }),

  setPlayed: (id: string, value: boolean) =>
    apiFetch<void>(`/api/items/${encodeURIComponent(id)}/played`, {
      method: 'PUT',
      body: { value },
    }),

  prefs: (signal?: AbortSignal) => apiFetch<AppPrefs>('/api/prefs', { signal }),

  setLiked: (ids: string[]) =>
    apiFetch<AppPrefs>('/api/prefs/liked', { method: 'PUT', body: { ids } }),

  related: (kind: ExternalKind, key: string, signal?: AbortSignal) =>
    apiFetch<{ related: ExternalRef[] }>(`/api/related/${kind}/${encodeURIComponent(key)}`, {
      signal,
    }),

  night: (signal?: AbortSignal) => apiFetch<NightView>('/api/night', { signal }),

  nightUsers: (signal?: AbortSignal) =>
    apiFetch<{ users: NightUser[] }>('/api/night/users', { signal }),

  nightLogin: (username: string, password: string) =>
    apiFetch<{ guests: NightGuest[] }>('/api/night/guests/login', {
      method: 'POST',
      body: { username, password },
    }),

  nightQuickConnect: () =>
    apiFetch<QuickConnectStart>('/api/night/guests/quick-connect', { method: 'POST' }),

  nightQuickConnectPoll: () =>
    apiFetch<{ status: 'pending' } | { guests: NightGuest[] }>(
      '/api/night/guests/quick-connect/poll',
      { method: 'POST' },
    ),

  nightRemove: (userId: string) =>
    apiFetch<{ guests: NightGuest[] }>(`/api/night/guests/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),

  nightEnd: () => apiFetch<void>('/api/night', { method: 'DELETE' }),

  nightMembers: (signal?: AbortSignal) =>
    apiFetch<{ members: NightMemberView[]; dropped: string[] }>('/api/night/members', { signal }),

  nightPlayed: (itemId: string) =>
    apiFetch<void>(`/api/night/played/${encodeURIComponent(itemId)}`, { method: 'PUT' }),

  setNotInterested: (id: string, value: boolean) =>
    apiFetch<AppPrefs>(`/api/prefs/not-interested/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { value },
    }),
}
