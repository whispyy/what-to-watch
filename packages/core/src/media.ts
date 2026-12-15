import type { MediaMode } from './config.ts'

/**
 * Media URLs for the browser, per deployment mode (ADR-001 §3):
 * - `proxy` (Docker): same-origin `/api/img/...`, the server fetches from Jellyfin.
 * - `direct` (Vercel): straight to Jellyfin's public URL. Image endpoints are anonymous, so no token is involved.
 */

export type ImageKind = 'Primary' | 'Backdrop' | 'Logo' | 'Thumb'

export const IMAGE_KINDS: readonly ImageKind[] = ['Primary', 'Backdrop', 'Logo', 'Thumb']

/** A fixed set of widths keeps caches effective (and bounds what the proxy will request). */
export const IMAGE_WIDTHS = [160, 320, 480, 640, 960, 1280, 1920] as const
const MAX_IMAGE_WIDTH = 1920

export function pickImageWidth(target: number): number {
  return IMAGE_WIDTHS.find((width) => width >= target) ?? MAX_IMAGE_WIDTH
}

export interface MediaContext {
  mediaMode: MediaMode
  /** Browser-reachable Jellyfin URL (used in direct mode and for deep links). */
  publicUrl: string
}

export function imageUrl(
  context: MediaContext,
  itemId: string,
  kind: ImageKind,
  options: { width: number; tag?: string },
): string {
  const width = pickImageWidth(options.width)
  const params = new URLSearchParams({ w: String(width) })
  if (options.tag) params.set('tag', options.tag)
  if (context.mediaMode === 'proxy') {
    return `/api/img/${encodeURIComponent(itemId)}/${kind}?${params}`
  }
  const direct = new URLSearchParams({ fillWidth: String(width), quality: '85' })
  if (options.tag) direct.set('tag', options.tag)
  return `${context.publicUrl}/Items/${encodeURIComponent(itemId)}/Images/${kind}?${direct}`
}

/** Opens the title in Jellyfin's web client. */
export function jellyfinWebUrl(publicUrl: string, itemId: string, serverId: string): string {
  return `${publicUrl}/web/#/details?${new URLSearchParams({ id: itemId, serverId })}`
}
