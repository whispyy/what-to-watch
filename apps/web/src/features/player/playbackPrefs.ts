import { useSyncExternalStore } from 'react'
import { readJson, writeJson } from '../../lib/storage.ts'

/**
 * Per-device playback preferences, kept in localStorage because they are about this device (its screen, its data
 * plan), not about the Jellyfin account:
 * - load YouTube trailers automatically or only after a tap (D48);
 * - play titles in this app or in Jellyfin (D55);
 * - streaming quality cap for in-app playback (D55).
 */

function localPref<T>(key: string, fallback: T, isValid: (value: unknown) => value is T) {
  const listeners = new Set<() => void>()
  const stored = readJson<unknown>(key)
  let current: T = isValid(stored) ? stored : fallback
  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }
  return {
    get: () => current,
    set: (value: T) => {
      current = value
      writeJson(key, value)
      for (const listener of listeners) listener()
    },
    use: () => useSyncExternalStore(subscribe, () => current),
  }
}

const youtubeAuto = localPref('wtw.youtubeAuto', true, (v): v is boolean => typeof v === 'boolean')
export const setYoutubeAuto = youtubeAuto.set
export const useYoutubeAuto = youtubeAuto.use

export type PlayDestination = 'app' | 'jellyfin'
const playIn = localPref<PlayDestination>(
  'wtw.playIn',
  'app',
  (v): v is PlayDestination => v === 'app' || v === 'jellyfin',
)
export const setPlayIn = playIn.set
export const usePlayIn = playIn.use

/** Bits per second; 0 means Auto (Jellyfin direct-plays whatever the device can decode). */
export const QUALITY_OPTIONS = [0, 8_000_000, 4_000_000, 1_500_000] as const
export type QualityCap = (typeof QUALITY_OPTIONS)[number]
const quality = localPref<QualityCap>('wtw.maxBitrate', 0, (v): v is QualityCap =>
  (QUALITY_OPTIONS as readonly unknown[]).includes(v),
)
export const setQualityCap = quality.set
export const useQualityCap = quality.use
export const getQualityCap = quality.get
