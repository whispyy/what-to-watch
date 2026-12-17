import { trailerNameLanguage } from '../language.ts'
import type { LibraryItem, MediaKind, PersonRef, PersonRole } from '../library/types.ts'
import { type BaseItemDto, type BaseItemPerson, TICKS_PER_MINUTE } from './dto.ts'

const LIBRARY_ACTOR_LIMIT = 6
const DETAIL_CAST_LIMIT = 20

/** Maps a Jellyfin movie or series into our compact `LibraryItem`. Returns null for any other item type. */
export function mapLibraryItem(dto: BaseItemDto): LibraryItem | null {
  const kind: MediaKind | null =
    dto.Type === 'Movie' ? 'movie' : dto.Type === 'Series' ? 'series' : null
  if (!kind || !dto.Id) return null

  const user = dto.UserData ?? {}
  const runtimeMinutes = dto.RunTimeTicks
    ? Math.round(dto.RunTimeTicks / TICKS_PER_MINUTE)
    : undefined
  const positionMinutes =
    kind === 'movie' && user.PlaybackPositionTicks
      ? Math.round(user.PlaybackPositionTicks / TICKS_PER_MINUTE)
      : undefined

  return compact({
    id: dto.Id,
    kind,
    title: dto.Name?.trim() || 'Untitled',
    originalTitle:
      dto.OriginalTitle && dto.OriginalTitle !== dto.Name ? dto.OriginalTitle : undefined,
    year: dto.ProductionYear ?? undefined,
    overview: dto.Overview ?? undefined,
    tagline: dto.Taglines?.[0] ?? undefined,
    genres: dto.Genres ?? [],
    tags: dto.Tags ?? [],
    studios: (dto.Studios ?? []).map((studio) => studio.Name).filter(isNonEmpty),
    people: mapPeople(dto.People ?? [], LIBRARY_ACTOR_LIMIT),
    communityRating: dto.CommunityRating ?? undefined,
    criticRating: dto.CriticRating ?? undefined,
    officialRating: dto.OfficialRating ?? undefined,
    runtimeMinutes,
    dateAdded: dto.DateCreated ?? undefined,
    premiereDate: dto.PremiereDate ?? undefined,
    providerIds: compact({
      tmdb: dto.ProviderIds?.Tmdb ?? undefined,
      imdb: dto.ProviderIds?.Imdb ?? undefined,
      tvdb: dto.ProviderIds?.Tvdb ?? undefined,
    }),
    images: compact({
      primary: dto.ImageTags?.Primary,
      backdrop: dto.BackdropImageTags?.[0],
      logo: dto.ImageTags?.Logo,
      thumb: dto.ImageTags?.Thumb,
    }),
    trailers: mapTrailers(dto),
    episodeCount: kind === 'series' ? estimateEpisodeCount(dto) : undefined,
    seriesStatus: kind === 'series' ? (dto.Status ?? undefined) : undefined,
    userData: compact({
      played: user.Played ?? false,
      playCount: user.PlayCount ?? 0,
      favorite: user.IsFavorite ?? false,
      positionMinutes,
      playedPercentage: user.PlayedPercentage ?? undefined,
      unplayedCount: user.UnplayedItemCount ?? undefined,
      lastPlayed: user.LastPlayedDate ?? undefined,
      rating: user.Rating ?? undefined,
      likes: user.Likes ?? undefined,
    }),
  })
}

/** Directors and writers first-come, then actors in billing order (Jellyfin returns people sorted by billing). */
export function mapPeople(people: BaseItemPerson[], actorLimit = DETAIL_CAST_LIMIT): PersonRef[] {
  const out: PersonRef[] = []
  let actors = 0
  for (const person of people) {
    const role = personRole(person.Type)
    if (!role || !person.Id || !person.Name) continue
    if (role === 'actor') {
      if (actors >= actorLimit) continue
      actors++
    }
    out.push(
      compact({
        id: person.Id,
        name: person.Name,
        role,
        character: role === 'actor' ? (person.Role ?? undefined) : undefined,
        imageTag: person.PrimaryImageTag ?? undefined,
      }),
    )
  }
  return out
}

function personRole(type: string | undefined): PersonRole | null {
  switch (type) {
    case 'Director':
      return 'director'
    case 'Writer':
      return 'writer'
    case 'Actor':
    case 'GuestStar':
      return 'actor'
    default:
      return null
  }
}

/** YouTube trailers in Jellyfin's order, with the language their title gives away (D62). */
function mapTrailers(dto: BaseItemDto): LibraryItem['trailers'] {
  const youtube: string[] = []
  const languages: Record<string, string> = {}
  for (const trailer of dto.RemoteTrailers ?? []) {
    const id = youtubeId(trailer.Url)
    if (!id || youtube.includes(id)) continue
    youtube.push(id)
    const language = trailerNameLanguage(trailer.Name)
    if (language) languages[id] = language
  }
  return {
    localCount: dto.LocalTrailerCount ?? 0,
    youtube,
    ...(Object.keys(languages).length > 0 ? { languages } : {}),
  }
}

/** Extracts the video id from the YouTube URL shapes Jellyfin stores (watch, youtu.be, embed, shorts). */
export function youtubeId(url: string | null | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null = null
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      id =
        parsed.searchParams.get('v') ??
        parsed.pathname.match(/^\/(?:embed|shorts|v)\/([^/?#]+)/)?.[1] ??
        null
    } else if (host === 'youtu.be') {
      id = parsed.pathname.slice(1).split('/')[0] ?? null
    }
    return id && /^[\w-]{11}$/.test(id) ? id : null
  } catch {
    return null
  }
}

/** Jellyfin exposes episode totals only indirectly for a series: derive them from the unplayed count and percentage. */
function estimateEpisodeCount(dto: BaseItemDto): number | undefined {
  const unplayed = dto.UserData?.UnplayedItemCount
  const percent = dto.UserData?.PlayedPercentage
  if (typeof unplayed === 'number' && typeof percent === 'number' && percent < 100) {
    return Math.round(unplayed / (1 - percent / 100))
  }
  if (typeof unplayed === 'number' && !percent) return unplayed
  return undefined
}

function isNonEmpty(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/** Drops `undefined` properties so cached JSON stays small. */
function compact<T extends object>(value: T): T {
  for (const key of Object.keys(value) as Array<keyof T>) {
    if (value[key] === undefined) delete value[key]
  }
  return value
}
