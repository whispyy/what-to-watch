/**
 * Runtime configuration the SPA receives from `GET /api/config`.
 * The same codebase runs on several targets; the UI adapts to the capabilities of each (ADR-001).
 */

export type DeploymentTarget = 'docker' | 'vercel' | 'dev'

/**
 * `proxy`: images and video go through our server; the Jellyfin token never reaches the browser.
 * `direct`: the browser loads media straight from Jellyfin (images are anonymous, video carries `ApiKey=`).
 */
export type MediaMode = 'proxy' | 'direct'

export interface AppFeatures {
  /** Teaser clips from the media itself (direct play + seek, or a short Jellyfin transcode). */
  clips: boolean
  /** Per-user Jellyfin WebSocket kept open by the server. */
  backgroundSync: boolean
  /** "Fans also liked" edges from Trakt (D58): on when the operator set TRAKT_CLIENT_ID. */
  related: boolean
  /** Picks for several household members at once (D60). */
  movieNight: boolean
}

export interface AppConfig {
  target: DeploymentTarget
  version: string
  mediaMode: MediaMode
  features: AppFeatures
  /** Set when the deployment is locked to one Jellyfin server (`JELLYFIN_URL`). */
  lockedServer: { url: string } | null
}

const CAPABILITIES: Record<DeploymentTarget, Pick<AppConfig, 'mediaMode' | 'features'>> = {
  docker: {
    mediaMode: 'proxy',
    features: { clips: true, backgroundSync: false, related: false, movieNight: true },
  },
  dev: {
    mediaMode: 'proxy',
    features: { clips: true, backgroundSync: false, related: false, movieNight: true },
  },
  vercel: {
    mediaMode: 'direct',
    features: { clips: true, backgroundSync: false, related: false, movieNight: true },
  },
}

export function capabilitiesFor(
  target: DeploymentTarget,
): Pick<AppConfig, 'mediaMode' | 'features'> {
  const { mediaMode, features } = CAPABILITIES[target]
  return { mediaMode, features: { ...features } }
}
