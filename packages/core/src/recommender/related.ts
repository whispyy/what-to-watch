import type { LibraryItem } from '../library/types.ts'

/**
 * "Fans also liked" edges from Trakt (D58), restricted to owned titles: external lists are matched to the library by
 * IMDb, TMDB or TVDB id, and everything we don't own is dropped.
 */

export interface ExternalRef {
  imdb?: string
  tmdb?: string
  tvdb?: string
}

export type ExternalKind = 'movie' | 'series'

/** `imdb:tt0111161`, `tmdb:278` or `tvdb:81189`: the id we ask Trakt about for a library title. */
export function externalKey(item: LibraryItem): string | null {
  const { imdb, tmdb, tvdb } = item.providerIds
  if (imdb && /^tt\d{5,10}$/.test(imdb)) return `imdb:${imdb}`
  if (tmdb && /^\d{1,10}$/.test(tmdb)) return `tmdb:${tmdb}`
  if (item.kind === 'series' && tvdb && /^\d{1,10}$/.test(tvdb)) return `tvdb:${tvdb}`
  return null
}

export function parseExternalKey(
  key: string,
): { source: 'imdb' | 'tmdb' | 'tvdb'; id: string } | null {
  const match = /^(imdb):(tt\d{5,10})$|^(tmdb|tvdb):(\d{1,10})$/.exec(key)
  if (!match) return null
  return match[1]
    ? { source: 'imdb', id: match[2] as string }
    : { source: match[3] as 'tmdb' | 'tvdb', id: match[4] as string }
}

/** Maps each seed's external related list to owned titles of the same kind, keeping the external order. */
export function resolveRelated(
  items: readonly LibraryItem[],
  related: ReadonlyMap<string, readonly ExternalRef[]>,
): Map<string, string[]> {
  const index = new Map<string, string>()
  for (const item of items) {
    const { imdb, tmdb, tvdb } = item.providerIds
    if (imdb) index.set(`${item.kind}:imdb:${imdb}`, item.id)
    if (tmdb) index.set(`${item.kind}:tmdb:${tmdb}`, item.id)
    if (tvdb) index.set(`${item.kind}:tvdb:${tvdb}`, item.id)
  }
  const kindOf = new Map(items.map((item) => [item.id, item.kind]))
  const out = new Map<string, string[]>()
  for (const [seedId, refs] of related) {
    const kind = kindOf.get(seedId)
    if (!kind) continue
    const owned: string[] = []
    for (const ref of refs) {
      const id =
        (ref.imdb && index.get(`${kind}:imdb:${ref.imdb}`)) ||
        (ref.tmdb && index.get(`${kind}:tmdb:${ref.tmdb}`)) ||
        (ref.tvdb && index.get(`${kind}:tvdb:${ref.tvdb}`))
      if (id && id !== seedId && !owned.includes(id)) owned.push(id)
    }
    if (owned.length > 0) out.set(seedId, owned)
  }
  return out
}
