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
import { ApiError, apiFetch } from './client.ts'

/** Typed calls to our backend (Client layer: no React here). */

export const Api = {
  config: (signal?: AbortSignal) => apiFetch<AppConfig>('/api/config', { signal }),

  /** Resolves to null when nobody is signed in (not an error for the app). */
  session: async (signal?: AbortSignal): Promise<SessionView | null> => {
    try {
      return await apiFetch<SessionView>('/api/auth/session', { signal })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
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

  logout: () => apiFetch<void>('/api/auth/logout', { method: 'POST' }),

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
