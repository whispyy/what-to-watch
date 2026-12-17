/**
 * Our compact, client-friendly view of a library title. The backend maps Jellyfin's `BaseItemDto` into this shape,
 * so the browser caches less data (IndexedDB) and the recommender works on clean types.
 */

export type MediaKind = 'movie' | 'series'

export type PersonRole = 'director' | 'writer' | 'actor'

export interface PersonRef {
  id: string
  name: string
  role: PersonRole
  /** Character name for actors. */
  character?: string
  imageTag?: string
}

export interface ItemImages {
  primary?: string
  backdrop?: string
  logo?: string
  thumb?: string
}

export interface ItemUserData {
  played: boolean
  playCount: number
  favorite: boolean
  /** Movies: resume position. */
  positionMinutes?: number
  /** Movies: progress; series: share of episodes played (0-100). */
  playedPercentage?: number
  /** Series: episodes not played yet. */
  unplayedCount?: number
  lastPlayed?: string
  /** User rating 0-10, when set in Jellyfin. */
  rating?: number
  likes?: boolean
}

export interface LibraryItem {
  id: string
  kind: MediaKind
  title: string
  originalTitle?: string
  year?: number
  overview?: string
  tagline?: string
  genres: string[]
  tags: string[]
  studios: string[]
  /** Directors, writers and the top-billed actors (billing order preserved). */
  people: PersonRef[]
  communityRating?: number
  criticRating?: number
  officialRating?: string
  /** Movie runtime, or typical episode runtime for series. */
  runtimeMinutes?: number
  dateAdded?: string
  premiereDate?: string
  providerIds: { tmdb?: string; imdb?: string; tvdb?: string }
  /** Image tags (cache keys); URLs are built per deployment mode. */
  images: ItemImages
  /** `languages`: YouTube id → language guessed from the trailer's title (absent when nothing says). */
  trailers: { localCount: number; youtube: string[]; languages?: Record<string, string> }
  /** Series only: total episodes when known. */
  episodeCount?: number
  seriesStatus?: string
  userData: ItemUserData
}

export interface LibraryPage {
  items: LibraryItem[]
  total: number
  startIndex: number
}

export interface ItemDetail {
  item: LibraryItem
  /** Fuller cast for the title page (the library item keeps only the top-billed). */
  cast: PersonRef[]
}
