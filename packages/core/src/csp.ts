import type { MediaMode } from './config.ts'

/**
 * Content-Security-Policy for the app document (D47). One builder for both targets: the Node server sends it, the
 * Vercel build bakes it into the static routes.
 *
 * - Scripts: our bundle + YouTube's IFrame API loader and widget (D39). No inline scripts.
 * - Styles: styled-components injects <style> tags, hence 'unsafe-inline' for styles only.
 * - Media: same origin in proxy mode; in direct mode (Vercel) also the Jellyfin origin, or any https origin when
 *   users type their own server.
 */

export interface CspOptions {
  mediaMode: MediaMode
  /** Browser-facing Jellyfin URL when the deployment is locked to one server. */
  jellyfinPublicUrl: string | null
}

const YOUTUBE_SCRIPTS = ['https://www.youtube.com', 'https://s.ytimg.com']
const YOUTUBE_FRAMES = ['https://www.youtube-nocookie.com', 'https://www.youtube.com']

export function buildContentSecurityPolicy(options: CspOptions): string {
  const mediaSources: string[] = ["'self'", 'blob:']
  if (options.mediaMode === 'direct') {
    mediaSources.push(
      options.jellyfinPublicUrl ? new URL(options.jellyfinPublicUrl).origin : 'https:',
    )
  }
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", ...YOUTUBE_SCRIPTS]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', [...mediaSources, 'data:']],
    ['media-src', mediaSources],
    ['font-src', ["'self'"]],
    ['connect-src', ["'self'"]],
    ['frame-src', YOUTUBE_FRAMES],
    ['worker-src', ["'self'"]],
    ['manifest-src', ["'self'"]],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'self'"]],
  ]
  return directives.map(([name, values]) => `${name} ${values.join(' ')}`).join('; ')
}
