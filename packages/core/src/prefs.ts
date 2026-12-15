/**
 * App preferences stored per user in Jellyfin's DisplayPreferences (`client=what-to-watch`), ADR-001 / D21.
 * CustomPrefs only holds strings, so structured values are JSON-encoded under namespaced keys.
 */

export const PREFS_CLIENT = 'what-to-watch'
export const PREFS_ID = 'what-to-watch'

const KEY_NOT_INTERESTED = 'wtw.notInterested'
/** Keep the most recent ones: the recommender caps negative influence anyway (recommender §5.8). */
export const NOT_INTERESTED_LIMIT = 500

export interface AppPrefs {
  notInterested: string[]
}

export function decodePrefs(customPrefs: Record<string, string | null> | undefined): AppPrefs {
  return { notInterested: parseIdList(customPrefs?.[KEY_NOT_INTERESTED]) }
}

export function encodePrefs(
  prefs: AppPrefs,
  existing: Record<string, string | null> = {},
): Record<string, string | null> {
  return {
    ...existing,
    [KEY_NOT_INTERESTED]: JSON.stringify(prefs.notInterested.slice(-NOT_INTERESTED_LIMIT)),
  }
}

export function toggleNotInterested(prefs: AppPrefs, itemId: string, value: boolean): AppPrefs {
  const rest = prefs.notInterested.filter((id) => id !== itemId)
  return { notInterested: value ? [...rest, itemId] : rest }
}

function parseIdList(raw: string | null | undefined): string[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && /^[\w-]{1,64}$/.test(id))
      : []
  } catch {
    return []
  }
}
