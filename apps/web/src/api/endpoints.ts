import type {
  AppConfig,
  AppPrefs,
  ClipInfo,
  ItemDetail,
  LibraryPage,
  QuickConnectPoll,
  QuickConnectStart,
  ServerProbe,
  SessionView,
} from '@wtw/core'
import { readJson, removeKey, writeJson } from '../lib/storage.ts'
import { ApiError, apiFetch } from './client.ts'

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

  localTrailer: (id: string, signal?: AbortSignal) =>
    apiFetch<{ url: string }>(`/api/items/${encodeURIComponent(id)}/local-trailer`, { signal }),

  clip: (id: string, signal?: AbortSignal) =>
    apiFetch<ClipInfo>(`/api/items/${encodeURIComponent(id)}/clip`, { signal }),

  prefs: (signal?: AbortSignal) => apiFetch<AppPrefs>('/api/prefs', { signal }),

  setNotInterested: (id: string, value: boolean) =>
    apiFetch<AppPrefs>(`/api/prefs/not-interested/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { value },
    }),
}
