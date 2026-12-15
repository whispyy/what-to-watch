import type { AppConfig } from '@wtw/core'
import { useEffect, useState } from 'react'

type AppConfigState =
  | { status: 'loading' }
  | { status: 'ready'; config: AppConfig }
  | { status: 'error' }

/**
 * Loads `GET /api/config` (deployment capabilities, ADR-001).
 * Phase 0 stopgap: replaced by a TanStack Query hook when the data layer lands in Phase 1.
 */
export function useAppConfig(): AppConfigState {
  const [state, setState] = useState<AppConfigState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/config', { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return response.json() as Promise<AppConfig>
      })
      .then((config) => setState({ status: 'ready', config }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('[what-to-watch] /api/config failed', error)
          setState({ status: 'error' })
        }
      })
    return () => controller.abort()
  }, [])

  return state
}
