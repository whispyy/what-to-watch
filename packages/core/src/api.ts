/** Response shapes of our own `/api` (shared by the Hono server and the SPA). */

export interface SessionView {
  user: { id: string; name: string }
  server: { id: string; name: string; publicUrl: string }
}

export interface ServerProbe {
  /** Normalised URL when the user typed it; null when the deployment is locked to a server. */
  url: string | null
  locked: boolean
  name: string
  version: string | null | undefined
  quickConnect: boolean
}

export interface QuickConnectStart {
  code: string
  expiresIn: number
}

export type QuickConnectPoll =
  | { status: 'pending' }
  | { status: 'authenticated'; session: SessionView }

/** Error codes the API returns in `{ error }`. */
export type ApiErrorCode =
  | 'unauthenticated'
  | 'session_expired'
  | 'invalid_credentials'
  | 'rate_limited'
  | 'unsupported_version'
  | 'quick_connect_disabled'
  | 'expired'
  | 'jellyfin_unreachable'
  | 'jellyfin_error'
  | 'server_required'
  | 'server_invalid'
  | 'server_unsupported_protocol'
  | 'server_credentials'
  | 'server_https_required'
  | 'server_private_network'
  | 'not_found'
  | 'invalid_request'
  | 'csrf'
  | 'internal'
