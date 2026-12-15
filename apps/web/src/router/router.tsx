import { type AnchorHTMLAttributes, type MouseEvent, useSyncExternalStore } from 'react'

/**
 * Minimal client-side router on the History API (D37): a handful of routes doesn't justify a router dependency.
 * `history.state.depth` tracks in-app navigation so "back" never leaves the app unexpectedly.
 */

const NAV_EVENT = 'wtw:navigate'

function subscribe(callback: () => void): () => void {
  window.addEventListener('popstate', callback)
  window.addEventListener(NAV_EVENT, callback)
  return () => {
    window.removeEventListener('popstate', callback)
    window.removeEventListener(NAV_EVENT, callback)
  }
}

export function usePathname(): string {
  return useSyncExternalStore(subscribe, () => window.location.pathname)
}

function currentDepth(): number {
  const state = window.history.state as { depth?: number } | null
  return typeof state?.depth === 'number' ? state.depth : 0
}

export function navigate(to: string, options: { replace?: boolean } = {}): void {
  if (to === window.location.pathname + window.location.search) return
  if (options.replace) window.history.replaceState({ depth: currentDepth() }, '', to)
  else window.history.pushState({ depth: currentDepth() + 1 }, '', to)
  window.dispatchEvent(new Event(NAV_EVENT))
}

/** Back within the app when possible, otherwise to `fallback` (e.g. a deep link opened directly). */
export function goBack(fallback = '/'): void {
  if (currentDepth() > 0) window.history.back()
  else navigate(fallback, { replace: true })
}

/** `/title/:id` style patterns. Returns params, or null when the path does not match. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = path.split('/').filter(Boolean)
  if (patternParts.length !== pathParts.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < patternParts.length; i++) {
    const expected = patternParts[i] as string
    const actual = pathParts[i] as string
    if (expected.startsWith(':')) {
      try {
        params[expected.slice(1)] = decodeURIComponent(actual)
      } catch {
        return null
      }
    } else if (expected !== actual) {
      return null
    }
  }
  return params
}

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string
}

/** In-app link: a real `<a href>` (long-press, open in new tab) that navigates without reloading. */
export function Link(props: LinkProps) {
  const { to, onClick, ...rest } = props
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event)
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    event.preventDefault()
    navigate(to)
  }
  return <a href={to} onClick={handleClick} {...rest} />
}
