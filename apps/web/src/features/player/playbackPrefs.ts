import { useSyncExternalStore } from 'react'
import { readJson, writeJson } from '../../lib/storage.ts'

/**
 * Per-device playback preference (D48): load YouTube trailers automatically (default) or only after a tap, so
 * YouTube/Google isn't contacted until the user asks for it. Stored in localStorage: it's about this device.
 */

const KEY = 'wtw.youtubeAuto'
const listeners = new Set<() => void>()

function read(): boolean {
  return readJson<boolean>(KEY) ?? true
}

let current = read()

export function setYoutubeAuto(value: boolean): void {
  current = value
  writeJson(KEY, value)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useYoutubeAuto(): boolean {
  return useSyncExternalStore(subscribe, () => current)
}
