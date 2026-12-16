import { describe, expect, it } from 'vitest'
import type { LibraryItem, PersonRef } from '../library/types.ts'
import { interactionFor, isCandidate } from './interactions.ts'
import { seededRandom } from './random.ts'
import { recommend } from './recommend.ts'
import { buildFeatureSpace, dot, EMPTY_VECTOR, ratingBucket } from './vectors.ts'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

const villeneuve: PersonRef = { id: 'd-villeneuve', name: 'Denis Villeneuve', role: 'director' }
const nolan: PersonRef = { id: 'd-nolan', name: 'Christopher Nolan', role: 'director' }
const comedyDirector: PersonRef = { id: 'd-comedy', name: 'Comedy Director', role: 'director' }

let counter = 0
function movie(overrides: Partial<LibraryItem> & { title: string }): LibraryItem {
  counter++
  return {
    id: overrides.id ?? `m${counter}`,
    kind: 'movie',
    genres: [],
    tags: [],
    studios: [],
    people: [],
    providerIds: {},
    images: {},
    trailers: { localCount: 0, youtube: [] },
    runtimeMinutes: 120,
    dateAdded: daysAgo(200),
    communityRating: 7,
    userData: { played: false, playCount: 0, favorite: false },
    ...overrides,
  }
}

const watched = (days: number) => ({
  played: true,
  playCount: 1,
  favorite: false,
  lastPlayed: daysAgo(days),
})

/** Household-sized library: a sci-fi/Villeneuve fan who abandoned a comedy. */
function library(): LibraryItem[] {
  counter = 0
  // Realistic metadata: genres are shared widely, keywords (tags) and studios only by a few titles.
  const scifi = (title: string, tags: string[], extra: Partial<LibraryItem> = {}) =>
    movie({ title, genres: ['Science Fiction', 'Drama'], tags, ...extra })
  const comedy = (title: string, tags: string[], extra: Partial<LibraryItem> = {}) =>
    movie({ title, genres: ['Comedy'], tags, people: [comedyDirector], ...extra })
  return [
    scifi('Arrival', ['alien', 'linguistics', 'time'], {
      id: 'arrival',
      people: [villeneuve],
      userData: watched(10),
    }),
    scifi('Blade Runner 2049', ['dystopia', 'android'], {
      id: 'br2049',
      people: [villeneuve],
      userData: watched(40),
    }),
    scifi('Interstellar', ['space travel', 'time'], {
      id: 'interstellar',
      people: [nolan],
      userData: watched(90),
    }),
    scifi('Dune: Part Two', ['desert', 'dystopia'], { id: 'dune2', people: [villeneuve] }),
    scifi('Sicario', ['cartel'], {
      id: 'sicario',
      people: [villeneuve],
      genres: ['Thriller', 'Drama'],
    }),
    scifi('Enemy', ['doppelganger'], {
      id: 'enemy',
      people: [villeneuve],
      genres: ['Thriller', 'Mystery'],
    }),
    scifi('Contact', ['alien', 'space travel'], { id: 'contact' }),
    scifi('Gravity', ['space travel'], { id: 'gravity', runtimeMinutes: 91 }),
    scifi('Moon', ['android', 'space travel'], {
      id: 'moon',
      runtimeMinutes: 97,
      dateAdded: daysAgo(3),
    }),
    scifi('Sunshine', ['space travel'], { id: 'sunshine', runtimeMinutes: 107 }),
    comedy('Wedding Crashers', ['wedding', 'friendship'], {
      id: 'crashers',
      userData: {
        played: false,
        playCount: 0,
        favorite: false,
        positionMinutes: 30,
        lastPlayed: daysAgo(60),
      },
    }),
    comedy('Bridesmaids', ['wedding'], { id: 'bridesmaids', communityRating: 6.8 }),
    comedy('The Hangover', ['friendship', 'las vegas'], { id: 'hangover', communityRating: 7.7 }),
    comedy('Step Brothers', ['family'], { id: 'stepbrothers', communityRating: 6.9 }),
    comedy('Superbad', ['friendship'], { id: 'superbad', communityRating: 7.6 }),
    comedy('Old School', ['friendship'], { id: 'oldschool', dateAdded: daysAgo(2) }),
  ]
}

describe('interactions', () => {
  it('scores completions positively, abandonment negatively, and keeps recent progress for Continue watching', () => {
    const [arrival] = library()
    expect(interactionFor(arrival as LibraryItem, NOW, false).weight).toBeGreaterThan(0.9)
    const abandoned = movie({
      title: 'X',
      userData: {
        played: false,
        playCount: 0,
        favorite: false,
        positionMinutes: 30,
        lastPlayed: daysAgo(60),
      },
    })
    expect(interactionFor(abandoned, NOW, false)).toMatchObject({ state: 'abandoned' })
    expect(interactionFor(abandoned, NOW, false).weight).toBeLessThan(0)
    const inProgress = movie({
      title: 'Y',
      userData: {
        played: false,
        playCount: 0,
        favorite: false,
        positionMinutes: 40,
        lastPlayed: daysAgo(2),
      },
    })
    expect(interactionFor(inProgress, NOW, false).state).toBe('in-progress')
    expect(isCandidate(inProgress)).toBe(false)
  })

  it('treats a favourite as a strong positive even if abandoned, and a dismissal as negative', () => {
    const fav = movie({
      title: 'F',
      userData: {
        played: false,
        playCount: 0,
        favorite: true,
        positionMinutes: 30,
        lastPlayed: daysAgo(60),
      },
    })
    expect(interactionFor(fav, NOW, false).weight).toBeGreaterThan(1)
    const unwatched = movie({ title: 'U' })
    expect(interactionFor(unwatched, NOW, false).weight).toBeNull()
    expect(interactionFor(unwatched, NOW, true).weight).toBeLessThan(0)
  })

  it('classifies series by the share of episodes played', () => {
    const series = (playedPercentage: number, lastPlayedDays: number): LibraryItem => ({
      ...movie({ title: 'S' }),
      kind: 'series',
      episodeCount: 20,
      userData: {
        played: false,
        playCount: 0,
        favorite: false,
        playedPercentage,
        lastPlayed: daysAgo(lastPlayedDays),
      },
    })
    expect(interactionFor(series(95, 10), NOW, false).weight).toBeGreaterThan(1.2)
    expect(interactionFor(series(5, 100), NOW, false)).toMatchObject({ state: 'abandoned' }) // pilot dropped
    expect(isCandidate(series(0, 0))).toBe(true)
    expect(isCandidate(series(5, 0))).toBe(false)
  })
})

describe('feature space', () => {
  it('makes titles sharing a director or a rare keyword more similar than titles sharing only genres', () => {
    const items = library()
    const { vectors } = buildFeatureSpace(items)
    const v = (id: string) => vectors.get(id) ?? EMPTY_VECTOR
    const genreOnly = dot(v('sunshine'), v('arrival'))
    expect(dot(v('dune2'), v('arrival'))).toBeGreaterThan(genreOnly) // same director
    expect(dot(v('contact'), v('arrival'))).toBeGreaterThan(genreOnly) // shared keyword "alien"
    expect(dot(v('dune2'), v('hangover'))).toBeLessThan(0.05)
  })

  it('buckets certifications', () => {
    expect(ratingBucket('PG-13')).toBe('teen')
    expect(ratingBucket('TV-MA')).toBe('adult')
    expect(ratingBucket('FR-12')).toBe('teen')
    expect(ratingBucket('G')).toBe('kids')
    expect(ratingBucket(undefined)).toBeNull()
  })
})

describe('recommend', () => {
  const run = (overrides: { dismissed?: string[]; items?: LibraryItem[] } = {}) =>
    recommend({
      items: overrides.items ?? library(),
      dismissed: overrides.dismissed ?? [],
      userId: 'u1',
      now: NOW,
    })

  it('ranks unwatched Villeneuve sci-fi first and comedies last for this profile', () => {
    const { feed } = run()
    const ids = feed.map((r) => r.itemId)
    expect(ids.slice(0, 3)).toContain('dune2')
    expect(ids.indexOf('dune2')).toBeLessThan(ids.indexOf('hangover'))
    expect(ids.indexOf('contact')).toBeLessThan(ids.indexOf('bridesmaids'))
  })

  it('never recommends watched, in-progress or dismissed titles', () => {
    const { feed } = run({ dismissed: ['dune2'] })
    const ids = feed.map((r) => r.itemId)
    for (const excluded of ['arrival', 'br2049', 'interstellar', 'crashers', 'dune2']) {
      expect(ids).not.toContain(excluded)
    }
  })

  it('explains picks with the strongest shared feature and a watched title', () => {
    const { feed } = run()
    const reason = feed.find((r) => r.itemId === 'dune2')?.reason
    expect(reason).toMatchObject({ kind: 'director', name: 'Denis Villeneuve' })
    expect(reason?.kind === 'director' ? reason.title : null).toMatch(
      /^(Arrival|Blade Runner 2049)$/,
    )
  })

  it('builds rows: because-you-watched, director, short, recent, top rated', () => {
    const { rows } = run()
    const kinds = rows.map((r) => r.kind)
    expect(kinds).toContain('top')
    expect(kinds).toContain('because')
    expect(kinds).toContain('director')
    const director = rows.find((r) => r.kind === 'director')
    expect(director).toMatchObject({ name: 'Denis Villeneuve' })
    expect(director?.items.map((r) => r.itemId)).toEqual(
      expect.arrayContaining(['dune2', 'sicario', 'enemy']),
    )
    for (const row of rows.filter((r) => r.kind === 'short')) {
      for (const rec of row.items) expect(['gravity', 'moon']).toContain(rec.itemId)
    }
  })

  it('is deterministic for a given user and day, and items appear in at most two rows', () => {
    const a = run()
    const b = run()
    expect(a.feed.map((r) => r.itemId)).toEqual(b.feed.map((r) => r.itemId))
    const counts = new Map<string, number>()
    for (const row of a.rows) {
      if (row.kind === 'continue') continue
      for (const rec of row.items) counts.set(rec.itemId, (counts.get(rec.itemId) ?? 0) + 1)
    }
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual(2)
  })

  it('falls back to quality and freshness for a user with no history (cold start)', () => {
    const fresh = library().map((item) => ({
      ...item,
      communityRating:
        item.id === 'hangover' ? 9 : item.id === 'bridesmaids' ? 5 : item.communityRating,
      userData: { played: false, playCount: 0, favorite: false },
    }))
    const { feed, positiveCount } = run({ items: fresh })
    expect(positiveCount).toBe(0)
    expect(feed.length).toBe(fresh.length)
    expect(feed.every((r) => r.reason.kind === 'fresh' || r.reason.kind === 'quality')).toBe(true)
    // Positions are diversified (MMR) and jittered daily; the underlying score follows quality.
    const score = (id: string) => feed.find((r) => r.itemId === id)?.score ?? 0
    expect(score('hangover')).toBeGreaterThan(score('bridesmaids'))
  })

  it('handles an empty library', () => {
    expect(recommend({ items: [], dismissed: [], userId: 'u', now: NOW })).toEqual({
      feed: [],
      rows: [],
      positiveCount: 0,
      ranking: [],
      pool: [],
    })
  })
})

describe('performance', () => {
  it('handles a 5,000-title library well within an interactive budget', () => {
    const random = seededRandom(42)
    const pick = <T>(list: readonly T[], n: number) =>
      Array.from({ length: n }, () => list[Math.floor(random() * list.length)] as T)
    const genres = Array.from({ length: 25 }, (_, i) => `genre-${i}`)
    const tags = Array.from({ length: 1500 }, (_, i) => `tag-${i}`)
    const people = Array.from(
      { length: 4000 },
      (_, i): PersonRef => ({
        id: `p${i}`,
        name: `Person ${i}`,
        role: i % 10 === 0 ? 'director' : 'actor',
      }),
    )
    const items: LibraryItem[] = Array.from({ length: 5000 }, (_, i) =>
      movie({
        id: `perf-${i}`,
        title: `Title ${i}`,
        genres: pick(genres, 2),
        tags: pick(tags, 8),
        people: pick(people, 7),
        studios: pick(['A', 'B', 'C', 'D', 'E', 'F'], 1),
        year: 1960 + Math.floor(random() * 65),
        userData:
          i % 7 === 0
            ? watched(Math.floor(random() * 400))
            : { played: false, playCount: 0, favorite: false },
      }),
    )
    const start = performance.now()
    const { feed, rows } = recommend({ items, dismissed: [], userId: 'u', now: NOW })
    const elapsed = performance.now() - start
    expect(feed).toHaveLength(40)
    expect(rows.length).toBeGreaterThan(2)
    console.info(`[perf] recommend() on 5,000 titles: ${elapsed.toFixed(0)} ms`)
    expect(elapsed).toBeLessThan(2000)
  })
})

describe('explanations', () => {
  it('never explains a pick by era or audience rating alone', () => {
    const items: LibraryItem[] = library().map((item) => ({
      ...item,
      year: 2020,
      officialRating: 'PG-13',
    }))
    // A documentary sharing only the decade and rating with the watched titles.
    items.push(
      movie({
        id: 'doc',
        title: 'Ocean Doc',
        genres: ['Documentary'],
        tags: ['ocean'],
        year: 2021,
        officialRating: 'PG-13',
      }),
    )
    const { feed } = recommend({ items, dismissed: [], userId: 'u1', now: NOW })
    const doc = feed.find((r) => r.itemId === 'doc')
    expect(doc?.reason.kind === 'fresh' || doc?.reason.kind === 'quality').toBe(true)
  })
})

describe('small candidate pools', () => {
  it('does not crown a weak series just because few series are unwatched', () => {
    const series = (id: string, title: string, genres: string[], tags: string[]): LibraryItem => ({
      ...movie({ id, title, genres, tags }),
      kind: 'series',
      episodeCount: 10,
    })
    const items = [
      ...library(),
      series('cooking', 'Family Recipes', ['Documentary', 'Family'], ['cooking']),
      series('farm', 'The Commune', ['Comedy'], ['friendship']),
    ]
    const { feed } = recommend({ items, dismissed: [], userId: 'u1', now: NOW })
    const top3 = feed.slice(0, 3).map((r) => r.itemId)
    expect(top3).not.toContain('cooking')
    expect(top3).not.toContain('farm')
  })
})
