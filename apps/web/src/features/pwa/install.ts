import { useSyncExternalStore } from 'react'

/**
 * "Install the app": Chrome/Edge/Android fire `beforeinstallprompt`, which we keep for a button; iOS Safari has no
 * prompt, so we explain Share → Add to Home Screen. Nothing is shown once the app runs installed.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export type InstallOption =
  | { kind: 'installed' }
  | { kind: 'prompt'; install: () => Promise<void> }
  | { kind: 'ios' }
  | { kind: 'unavailable' }

let deferred: BeforeInstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()
const notify = () => {
  for (const listener of listeners) listener()
}

/** Call once at startup: the event can fire before any component mounts. */
export function captureInstallPrompt(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault()
    deferred = event as BeforeInstallPromptEvent
    notify()
  })
  window.addEventListener('appinstalled', () => {
    installed = true
    deferred = null
    notify()
  })
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean }
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
  )
}

function isIos(): boolean {
  const ua = navigator.userAgent
  // iPadOS reports itself as a Mac; touch support gives it away.
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
}

let snapshot: InstallOption = { kind: 'unavailable' }
let snapshotKey = ''

function computeOption(): InstallOption {
  const key = `${installed}|${deferred !== null}|${isStandalone()}`
  if (key === snapshotKey) return snapshot // stable reference for useSyncExternalStore
  snapshotKey = key
  if (installed || isStandalone()) snapshot = { kind: 'installed' }
  else if (deferred) {
    const event = deferred
    snapshot = {
      kind: 'prompt',
      install: async () => {
        await event.prompt()
        const { outcome } = await event.userChoice
        if (outcome === 'accepted') installed = true
        deferred = null
        notify()
      },
    }
  } else if (isIos()) snapshot = { kind: 'ios' }
  else snapshot = { kind: 'unavailable' }
  return snapshot
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useInstallOption(): InstallOption {
  return useSyncExternalStore(subscribe, computeOption)
}

/** Registers the service worker in production builds on secure origins (localhost counts). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error: unknown) => {
      console.warn('[what-to-watch] service worker registration failed', error)
    })
  })
}
