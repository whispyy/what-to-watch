import type { LibraryItem } from '../library/types.ts'
import type { Reason, Recommendation, RecommendOutput } from './recommend.ts'
import { ratingBucket } from './vectors.ts'

/**
 * Mood chips (D59): "something cozy", "mind-bending"… without any LLM. Each mood is a hand-written mix of genres
 * and keywords (Jellyfin imports TMDB keywords as tags, in English), matched against the library, then ranked by
 * the user's own recommendations. Genres are localized by Jellyfin, so they go through an alias table first.
 */

export const MOODS = [
  'cozy',
  'funny',
  'thrilling',
  'mindBending',
  'dark',
  'romantic',
  'epic',
  'family',
  'real',
] as const
export type MoodId = (typeof MOODS)[number]

type GenreKey =
  | 'action'
  | 'adventure'
  | 'animation'
  | 'comedy'
  | 'crime'
  | 'documentary'
  | 'drama'
  | 'family'
  | 'fantasy'
  | 'history'
  | 'horror'
  | 'music'
  | 'mystery'
  | 'romance'
  | 'scifi'
  | 'thriller'
  | 'war'
  | 'western'

/** Localized genre names (accents stripped, lower case) → canonical key. English, French, German, Spanish. */
const GENRE_ALIASES: Record<string, GenreKey> = {
  action: 'action',
  adventure: 'adventure',
  aventure: 'adventure',
  abenteuer: 'adventure',
  aventura: 'adventure',
  animation: 'animation',
  animacion: 'animation',
  anime: 'animation',
  zeichentrick: 'animation',
  comedy: 'comedy',
  comedie: 'comedy',
  komodie: 'comedy',
  comedia: 'comedy',
  sitcom: 'comedy',
  crime: 'crime',
  policier: 'crime',
  krimi: 'crime',
  crimen: 'crime',
  documentary: 'documentary',
  documentaire: 'documentary',
  dokumentarfilm: 'documentary',
  dokumentation: 'documentary',
  documental: 'documentary',
  drama: 'drama',
  drame: 'drama',
  family: 'family',
  familial: 'family',
  famille: 'family',
  familie: 'family',
  familia: 'family',
  kids: 'family',
  enfants: 'family',
  kinder: 'family',
  fantasy: 'fantasy',
  fantastique: 'fantasy',
  fantasia: 'fantasy',
  history: 'history',
  histoire: 'history',
  historique: 'history',
  historie: 'history',
  historia: 'history',
  horror: 'horror',
  horreur: 'horror',
  terror: 'horror',
  music: 'music',
  musique: 'music',
  musik: 'music',
  musica: 'music',
  musical: 'music',
  mystery: 'mystery',
  mystere: 'mystery',
  misterio: 'mystery',
  romance: 'romance',
  romantique: 'romance',
  liebesfilm: 'romance',
  'science fiction': 'scifi',
  'science-fiction': 'scifi',
  'sci-fi': 'scifi',
  scifi: 'scifi',
  'ciencia ficcion': 'scifi',
  thriller: 'thriller',
  suspense: 'thriller',
  war: 'war',
  guerre: 'war',
  kriegsfilm: 'war',
  krieg: 'war',
  belica: 'war',
  western: 'western',
}

/** "Action & Adventure", "Sci-Fi & Fantasy", "War & Politics" (TMDB TV genres) count for each part. */
export function genreKeys(genres: readonly string[]): Set<GenreKey> {
  const keys = new Set<GenreKey>()
  for (const genre of genres) {
    const normalized = genre
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase()
      .trim()
    const whole = GENRE_ALIASES[normalized]
    if (whole) {
      keys.add(whole)
      continue
    }
    for (const part of normalized.split(/\s*(?:&|\/|\band\b|\bet\b|\bund\b|\by\b)\s*/)) {
      const key = GENRE_ALIASES[part.trim()]
      if (key) keys.add(key)
    }
  }
  return keys
}

interface MoodDefinition {
  genres: Partial<Record<GenreKey, number>>
  keywords: RegExp
  /** Any of these genres makes a title a poor fit (e.g. no horror when cozy). */
  avoid?: GenreKey[]
  /** Adult-rated titles are excluded. */
  noAdult?: boolean
}

const DEFINITIONS: Record<MoodId, MoodDefinition> = {
  cozy: {
    genres: { family: 0.8, animation: 0.7, comedy: 0.6, romance: 0.5, music: 0.4 },
    keywords:
      /feel[- ]?good|heart[- ]?warming|friendship|christmas|holiday|small town|cooking|food|wholesome|cozy|cosy|slice of life|coming of age|gentle/i,
    avoid: ['horror', 'war', 'crime', 'thriller'],
  },
  funny: {
    genres: { comedy: 1, animation: 0.3 },
    keywords:
      /satire|parody|spoof|slapstick|stand[- ]?up|sitcom|buddy|mockumentary|dark comedy|absurd|farce|comedian/i,
  },
  thrilling: {
    genres: { thriller: 0.9, action: 0.8, crime: 0.6, mystery: 0.4 },
    keywords:
      /heist|chase|hostage|conspiracy|survival|assassin|espionage|\bspy\b|manhunt|race against time|escape|kidnapping|terrorist|bomb|fugitive/i,
  },
  mindBending: {
    genres: { scifi: 0.75, mystery: 0.75, thriller: 0.3, fantasy: 0.3 },
    keywords:
      /time travel|time loop|dream|alternate (?:reality|universe|history|timeline)|parallel (?:world|universe)|twist|simulation|memory|nonlinear|amnesia|multiverse|artificial intelligence|philosoph|surreal|mind/i,
  },
  dark: {
    genres: { horror: 0.85, crime: 0.6, thriller: 0.55, war: 0.4, drama: 0.25 },
    keywords:
      /dystopi|revenge|serial killer|noir|psychological|tragedy|bleak|grief|addiction|murder|post[- ]apocalyptic|nihilis|dark/i,
    avoid: ['family', 'animation'],
  },
  romantic: {
    genres: { romance: 1, comedy: 0.25, drama: 0.25 },
    keywords:
      /\blove\b|wedding|relationship|romantic|first love|lovers|marriage|dating|love triangle/i,
    avoid: ['horror'],
  },
  epic: {
    genres: { adventure: 0.85, fantasy: 0.75, war: 0.55, history: 0.55, scifi: 0.4, action: 0.3 },
    keywords:
      /epic|quest|kingdom|space opera|battle|empire|sword|mytholog|hero's journey|saga|medieval|ancient/i,
  },
  family: {
    genres: { family: 1, animation: 0.85, adventure: 0.3, comedy: 0.3 },
    keywords: /\bkids?\b|children|family|animal|fairy tale|friendship|toy|magic/i,
    avoid: ['horror'],
    noAdult: true,
  },
  real: {
    genres: { documentary: 1, history: 0.5 },
    keywords:
      /based on (?:a )?true story|biograph|true crime|historical figure|based on real|real events|nature|wildlife/i,
  },
}

/** How well a title fits a mood, 0 → 1. */
export function moodMatch(item: LibraryItem, mood: MoodId): number {
  const definition = DEFINITIONS[mood]
  const genres = genreKeys(item.genres)
  if (definition.noAdult && ratingBucket(item.officialRating) === 'adult') return 0
  // Noisy-or over genres: two fitting genres beat one.
  let miss = 1
  for (const key of genres) miss *= 1 - (definition.genres[key] ?? 0)
  const genreScore = 1 - miss
  const keywordHits = item.tags.filter((tag) => definition.keywords.test(tag)).length
  const keywordScore = Math.min(1, keywordHits * 0.5)
  const avoided = definition.avoid?.some((key) => genres.has(key)) ? 0.5 : 0
  return Math.max(0, Math.min(1, 0.75 * genreScore + 0.45 * keywordScore - avoided))
}

export const MOOD_THRESHOLD = 0.45

/**
 * Titles for a mood: unwatched titles that fit it, ordered by fit and by the user's own ranking. Reasons come from
 * the recommender's pool when the title is in it.
 */
export function moodPicks(
  output: RecommendOutput,
  itemsById: ReadonlyMap<string, LibraryItem>,
  mood: MoodId,
  limit = 40,
): Recommendation[] {
  const total = Math.max(1, output.ranking.length - 1)
  const reasons = new Map<string, Reason>(output.pool.map((rec) => [rec.itemId, rec.reason]))
  const scored: Recommendation[] = []
  output.ranking.forEach((id, index) => {
    const item = itemsById.get(id)
    if (!item) return
    const match = moodMatch(item, mood)
    if (match < MOOD_THRESHOLD) return
    const personal = 1 - index / total
    scored.push({
      itemId: id,
      score: Math.round((0.55 * match + 0.45 * personal) * 1000) / 1000,
      reason: reasons.get(id) ?? { kind: 'quality' },
    })
  })
  return scored.sort((a, b) => b.score - a.score).slice(0, limit)
}

/** Moods with enough unwatched titles to be worth offering (at least `min`). */
export function availableMoods(
  output: RecommendOutput,
  itemsById: ReadonlyMap<string, LibraryItem>,
  min = 4,
): MoodId[] {
  return MOODS.filter((mood) => {
    let count = 0
    for (const id of output.ranking) {
      const item = itemsById.get(id)
      if (item && moodMatch(item, mood) >= MOOD_THRESHOLD && ++count >= min) return true
    }
    return false
  })
}
