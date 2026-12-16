import type { ExternalKind, ExternalRef } from '@wtw/core'

/**
 * Minimal Trakt client for "fans also liked" (D58). Trakt's API use policy (2026-10-20) explicitly allows using
 * related titles for in-app recommendations. Only public data: no user account, no OAuth, and only the ids of the
 * titles asked about leave the server. Each install uses its own client ID. Results are cached in memory for a week (per process: the Docker server, or one Vercel instance).
 */

interface TraktIds {
  trakt?: number
  imdb?: string | null
  tmdb?: number | null
  tvdb?: number | null
}

const CACHE_TTL_MS = 7 * 24 * 3600 * 1000
const CACHE_MAX = 1000
const RELATED_LIMIT = 20

export class TraktError extends Error {
  readonly retryAfter: number | undefined
  constructor(message: string, retryAfter?: number) {
    super(message)
    this.name = 'TraktError'
    this.retryAfter = retryAfter
  }
}

export class TraktClient {
  readonly #baseUrl: string
  readonly #clientId: string
  readonly #userAgent: string
  readonly #fetch: typeof fetch
  readonly #cache = new Map<string, { at: number; refs: ExternalRef[] }>()

  constructor(options: {
    baseUrl: string
    clientId: string
    version: string
    fetch?: typeof fetch
  }) {
    this.#baseUrl = options.baseUrl
    this.#clientId = options.clientId
    // Generic client name: nothing about the household goes to Trakt.
    this.#userAgent = `what-to-watch/${options.version}`
    this.#fetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  }

  /** Titles related to a movie or show, by IMDb, TMDB or TVDB id. Unknown titles yield an empty list. */
  async related(
    kind: ExternalKind,
    source: 'imdb' | 'tmdb' | 'tvdb',
    id: string,
    now = Date.now(),
  ): Promise<ExternalRef[]> {
    const cacheKey = `${kind}:${source}:${id}`
    const cached = this.#cache.get(cacheKey)
    if (cached && now - cached.at < CACHE_TTL_MS) return cached.refs

    const type = kind === 'movie' ? 'movie' : 'show'
    let traktId: string | null = source === 'imdb' ? id : null
    if (!traktId) {
      // TMDB/TVDB ids first resolve to a Trakt id.
      const found = await this.#get<Array<Record<string, { ids?: TraktIds }>>>(
        `/search/${source}/${encodeURIComponent(id)}?type=${type}`,
      )
      const ids = found?.find((entry) => entry[type])?.[type]?.ids
      traktId = ids?.trakt ? String(ids.trakt) : null
    }
    const list = traktId
      ? await this.#get<Array<{ ids?: TraktIds }>>(
          `/${type}s/${encodeURIComponent(traktId)}/related?limit=${RELATED_LIMIT}`,
        )
      : null
    const refs = (list ?? []).map((entry) => toRef(entry.ids)).filter((ref) => ref !== null)

    if (this.#cache.size >= CACHE_MAX) {
      const oldest = this.#cache.keys().next().value
      if (oldest !== undefined) this.#cache.delete(oldest)
    }
    this.#cache.set(cacheKey, { at: now, refs })
    return refs
  }

  async #get<T>(path: string): Promise<T | null> {
    const response = await this.#fetch(`${this.#baseUrl}${path}`, {
      headers: {
        'Content-Type': 'application/json',
        'trakt-api-version': '2',
        'trakt-api-key': this.#clientId,
        'User-Agent': this.#userAgent,
      },
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    })
    if (response.status === 404) return null
    if (response.status === 429) {
      throw new TraktError('Trakt rate limit', Number(response.headers.get('retry-after')) || 60)
    }
    if (!response.ok) throw new TraktError(`Trakt answered ${response.status}`)
    return (await response.json()) as T
  }
}

function toRef(ids: TraktIds | undefined): ExternalRef | null {
  if (!ids) return null
  const ref: ExternalRef = {}
  if (ids.imdb && /^tt\d{5,10}$/.test(ids.imdb)) ref.imdb = ids.imdb
  if (ids.tmdb) ref.tmdb = String(ids.tmdb)
  if (ids.tvdb) ref.tvdb = String(ids.tvdb)
  return ref.imdb || ref.tmdb || ref.tvdb ? ref : null
}
