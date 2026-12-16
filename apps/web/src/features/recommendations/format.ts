import type { ApiErrorCode, LibraryItem, Reason, Row } from '@wtw/core'
import { ApiError } from '../../api/client.ts'
import type { MessageKey } from '../../i18n/types.ts'

/** Turns recommender output, metadata and API errors into translated text. */

type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string

export function reasonText(t: Translate, reason: Reason): string {
  switch (reason.kind) {
    case 'because':
      return t('reason.because', { title: reason.title })
    case 'director':
      return t('reason.director', { name: reason.name, title: reason.title })
    case 'actor':
      return t('reason.actor', { name: reason.name, title: reason.title })
    case 'feature':
      return t('reason.feature', { label: reason.label, title: reason.title })
    case 'fresh':
      return t('reason.fresh')
    case 'quality':
      return t('reason.quality')
    case 'continue':
      return t('reason.continue')
    case 'fans':
      return t('reason.fans', { title: reason.title })
  }
}

export function rowTitle(t: Translate, row: Row): string {
  switch (row.kind) {
    case 'continue':
      return t('rows.continue')
    case 'top':
      return t('rows.top')
    case 'because':
      return t('rows.because', { title: row.title })
    case 'director':
      return t('rows.director', { name: row.name })
    case 'recent':
      return t('rows.recent')
    case 'short':
      return t('rows.short')
    case 'top-rated':
      return t('rows.topRated')
  }
}

export function runtimeText(t: Translate, minutes: number | undefined): string | null {
  if (!minutes) return null
  if (minutes < 60) return t('meta.minutes', { count: minutes })
  return t('meta.hours', {
    hours: Math.floor(minutes / 60),
    minutes: String(minutes % 60).padStart(2, '0'),
  })
}

/** "2024 · 2 h 46 min · PG-13" (series: "2022 · Series · 16 episodes"). */
export function metaParts(t: Translate, item: LibraryItem): string[] {
  const parts: string[] = []
  if (item.year) parts.push(String(item.year))
  if (item.kind === 'series') {
    parts.push(t('meta.series'))
    if (item.episodeCount) parts.push(t('title.episodes', { count: item.episodeCount }))
  } else {
    const runtime = runtimeText(t, item.runtimeMinutes)
    if (runtime) parts.push(runtime)
  }
  if (item.officialRating) parts.push(item.officialRating)
  return parts
}

/** Watch progress 0-1 for Continue watching, or undefined. */
export function progressOf(item: LibraryItem): number | undefined {
  if (item.kind === 'series') {
    return item.userData.playedPercentage ? item.userData.playedPercentage / 100 : undefined
  }
  if (item.userData.positionMinutes && item.runtimeMinutes)
    return item.userData.positionMinutes / item.runtimeMinutes
  return undefined
}

const ERROR_KEYS: Partial<Record<ApiErrorCode | 'network', MessageKey>> = {
  invalid_credentials: 'errors.invalid_credentials',
  unsupported_version: 'errors.unsupported_version',
  quick_connect_disabled: 'errors.quick_connect_disabled',
  expired: 'errors.expired',
  jellyfin_unreachable: 'errors.jellyfin_unreachable',
  server_required: 'errors.server_required',
  server_invalid: 'errors.server_invalid',
  server_unsupported_protocol: 'errors.server_unsupported_protocol',
  server_credentials: 'errors.server_credentials',
  server_https_required: 'errors.server_https_required',
  server_private_network: 'errors.server_private_network',
  network: 'errors.network',
  no_compatible_stream: 'errors.no_compatible_stream',
  playback_not_allowed: 'errors.playback_not_allowed',
  already_host: 'errors.already_host',
  too_many_guests: 'errors.too_many_guests',
}

export function errorText(t: Translate, error: unknown): string {
  if (!(error instanceof ApiError)) return t('errors.generic')
  if (error.code === 'rate_limited') {
    const seconds = Number(error.data?.retryAfter ?? 60)
    return t('errors.rate_limited', { minutes: Math.max(1, Math.ceil(seconds / 60)) })
  }
  if (error.code === 'unsupported_version') {
    return t('errors.unsupported_version', { version: String(error.data?.version ?? '?') })
  }
  const key = ERROR_KEYS[error.code as ApiErrorCode | 'network']
  return key ? t(key) : t('errors.generic')
}
