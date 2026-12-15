/**
 * Builds the `Authorization: MediaBrowser …` header Jellyfin expects (10.11 and 12.x).
 * 12.0 disables the legacy `X-Emby-Authorization` / `X-Emby-Token` / `api_key` forms, so this is the only one we use.
 *
 * Values are URI-encoded, like the official SDK does, so commas and quotes in a device name cannot break parsing.
 */

export interface ClientIdentity {
  client: string
  device: string
  /** Must be unique per (browser install × user): re-authenticating with the same DeviceId revokes the previous token. */
  deviceId: string
  version: string
}

export function buildAuthorizationHeader(identity: ClientIdentity, token?: string): string {
  const fields: Array<[string, string]> = [
    ['Client', identity.client],
    ['Device', identity.device],
    ['DeviceId', identity.deviceId],
    ['Version', identity.version],
  ]
  if (token) fields.push(['Token', token])
  return `MediaBrowser ${fields.map(([key, value]) => `${key}="${encodeURIComponent(value)}"`).join(', ')}`
}
