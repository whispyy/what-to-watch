import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '../library/types.ts'
import { decodePrefs, encodePrefs, setLiked, toggleNotInterested } from '../prefs.ts'
import { recommendForGroup } from './group.ts'
import { availableMoods, genreKeys, MOOD_THRESHOLD, moodMatch, moodPicks } from './moods.ts'
import { recommend, relatedSeedIds } from './recommend.ts'
import { externalKey, parseExternalKey, resolveRelated } from './related.ts'

const NOW = Date.parse('2026-12-15T12:00:00Z')
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString()

let counter = 0
function title(overrides: Partial<LibraryItem> & { title: string }): LibraryItem {
  counter++
  return {
    id: overrides.id ?? `t${counter}`,
    kind: 'movie',
    genres: [],
    tags: [],
    studios: [],
    people: [],
    providerIds: {},
    images: {},
    trailers: { localCount: 0, youtube: [] },
    runtimeMinutes: 110,
    dateAdded: daysAgo(300),
    communityRating: 7,
    userData: { played: false, playCount: 0, favorite: false },
    ...overrides,
  }
}

const seen = (days: number) => ({
  played: true,
  playCount: 1,
  favorite: false,
  lastPlayed: daysAgo(days),
})

/** A small, varied library where nothing links two titles except what each test adds. */
function library(): LibraryItem[] {
  counter = 0
  const genres = [
    ['Comedy'],
    ['Horror'],
    ['Documentary'],
    ['Romance'],
    ['Western'],
    ['Animation', 'Family'],
    ['Crime', 'Thriller'],
    ['Science Fiction', 'Mystery'],
    ['War', 'History'],
    ['Drama'],
  ]
  return Array.from({ length: 30 }, (_, i) =>
    title({
      id: `t${i}`,
      title: `Title ${i}`,
      genres: genres[i % genres.length] as string[],
      providerIds: { imdb: `tt00000${String(i).padStart(2, '0')}` },
      communityRating: 6 + (i % 4) * 0.5,
    }),
  )
}

describe('onboarding picks (liked)', () => {
  it('turn a brand-new user into a personalised one, and are never recommended back', () => {
    const items = library()
    const cold = recommend({ items, dismissed: [], userId: 'u', now: NOW })
    expect(cold.positiveCount).toBe(0)
    // t5, t15, t25 are the animation/family titles.
    const warm = recommend({ items, dismissed: [], userId: 'u', now: NOW, liked: ['t5', 't15'] })
    expect(warm.positiveCount).toBe(2)
    expect(warm.ranking).not.toContain('t5')
    expect(warm.ranking).not.toContain('t15')
    expect(warm.ranking.indexOf('t25')).toBeLessThan(cold.ranking.indexOf('t25'))
    // Two picks = 40 % personal (cold-start ramp): ratings and daily variety still count.
    expect(warm.ranking.slice(0, 5)).toContain('t25')
  })

  it('round-trips through Jellyfin display preferences without touching the other keys', () => {
    const encoded = encodePrefs(setLiked({ notInterested: ['x'], liked: [] }, ['a', 'b', 'a']), {
      other: 'kept',
    })
    expect(encoded.other).toBe('kept')
    expect(decodePrefs(encoded)).toEqual({ notInterested: ['x'], liked: ['a', 'b'] })
    expect(toggleNotInterested(decodePrefs(encoded), 'y', true).liked).toEqual(['a', 'b'])
  })
})

describe('"fans also liked" edges (Trakt)', () => {
  it('lifts titles fans of a watched title also liked, even with no metadata in common, and says why', () => {
    const items = library().map((item) =>
      item.id === 't0' ? { ...item, userData: seen(5) } : item,
    )
    // t0 is a comedy; Trakt says its fans also liked t2 (a documentary) and t13.
    const related = new Map([['t0', ['t2', 't13']]])
    const without = recommend({ items, dismissed: [], userId: 'u', now: NOW })
    const withEdges = recommend({ items, dismissed: [], userId: 'u', now: NOW, related })
    expect(withEdges.ranking.indexOf('t2')).toBeLessThan(without.ranking.indexOf('t2'))
    expect(withEdges.ranking.slice(0, 2)).toContain('t2')
    expect(withEdges.pool.find((rec) => rec.itemId === 't2')?.reason).toEqual({
      kind: 'fans',
      title: 'Title 0',
    })
  })

  it('ignores edges from titles that are not (or no longer) positives', () => {
    const items = library()
    const related = new Map([['t0', ['t2']]])
    const a = recommend({ items, dismissed: [], userId: 'u', now: NOW })
    const b = recommend({ items, dismissed: [], userId: 'u', now: NOW, related })
    expect(b.ranking).toEqual(a.ranking)
  })

  it('picks the strongest recent positives with an external id as seeds', () => {
    const items = library().map((item) => {
      if (item.id === 't1') return { ...item, userData: seen(400) }
      if (item.id === 't3') return { ...item, userData: seen(2) }
      if (item.id === 't4') return { ...item, providerIds: {}, userData: seen(1) }
      return item
    })
    expect(relatedSeedIds({ items, dismissed: [], now: NOW, liked: ['t7'] })).toEqual([
      't7',
      't3',
      't1',
    ])
  })

  it('maps external lists onto owned titles of the same kind, in order', () => {
    const items = [
      title({ id: 'seed', title: 'Seed', providerIds: { imdb: 'tt0000001' } }),
      title({ id: 'a', title: 'A', providerIds: { imdb: 'tt0000002' } }),
      title({ id: 'b', title: 'B', providerIds: { tmdb: '42' } }),
      title({ id: 'show', title: 'Show', kind: 'series', providerIds: { imdb: 'tt0000003' } }),
    ]
    const related = resolveRelated(
      items,
      new Map([
        [
          'seed',
          [
            { tmdb: '42' },
            { imdb: 'tt9999999' }, // not owned
            { imdb: 'tt0000003' }, // a series: wrong kind for a movie seed
            { imdb: 'tt0000002' },
            { imdb: 'tt0000001' }, // the seed itself
          ],
        ],
      ]),
    )
    expect(related.get('seed')).toEqual(['b', 'a'])
    expect(externalKey(items[0] as LibraryItem)).toBe('imdb:tt0000001')
    expect(externalKey(items[2] as LibraryItem)).toBe('tmdb:42')
    expect(parseExternalKey('imdb:tt0111161')).toEqual({ source: 'imdb', id: 'tt0111161' })
    expect(parseExternalKey('tvdb:81189')).toEqual({ source: 'tvdb', id: '81189' })
    expect(parseExternalKey('imdb:../users')).toBeNull()
  })
})

describe('moods', () => {
  it('understands localized and compound genre names', () => {
    expect([...genreKeys(['Comédie', 'Science-Fiction'])]).toEqual(['comedy', 'scifi'])
    expect([...genreKeys(['Action & Adventure'])]).toEqual(['action', 'adventure'])
    expect([...genreKeys(['Sci-Fi & Fantasy', 'Familial'])]).toEqual(['scifi', 'fantasy', 'family'])
    expect([...genreKeys(['Komödie', 'Terror'])]).toEqual(['comedy', 'horror'])
  })

  it('scores titles by genres and TMDB keywords, and keeps scary or adult titles out of gentle moods', () => {
    const cozy = title({
      title: 'Cozy',
      genres: ['Family', 'Comedy'],
      tags: ['christmas', 'friendship'],
    })
    const horror = title({ title: 'Horror', genres: ['Horror', 'Comedy'], tags: ['christmas'] })
    const loop = title({ title: 'Loop', genres: ['Drama'], tags: ['time loop', 'amnesia'] })
    const adultCartoon = title({ title: 'Adult', genres: ['Animation'], officialRating: 'R' })
    expect(moodMatch(cozy, 'cozy')).toBeGreaterThan(0.8)
    expect(moodMatch(horror, 'cozy')).toBeLessThan(moodMatch(cozy, 'cozy') - 0.4)
    expect(moodMatch(loop, 'mindBending')).toBeGreaterThanOrEqual(MOOD_THRESHOLD)
    expect(moodMatch(loop, 'funny')).toBe(0)
    expect(moodMatch(adultCartoon, 'family')).toBe(0)
  })

  it('lists matching unwatched titles, best fit and personal rank first, and offers only moods with enough titles', () => {
    const items = library()
    const byId = new Map(items.map((item) => [item.id, item]))
    const output = recommend({ items, dismissed: [], userId: 'u', now: NOW })
    const funny = moodPicks(output, byId, 'funny')
    expect(funny.map((rec) => rec.itemId).sort()).toEqual(['t0', 't10', 't20'])
    expect(availableMoods(output, byId, 3)).toContain('funny')
    expect(availableMoods(output, byId, 4)).not.toContain('funny')
  })
})

describe('movie night (group)', () => {
  function memberView(likes: string[], extra: (item: LibraryItem) => LibraryItem = (i) => i) {
    return library().map((item) =>
      extra(likes.includes(item.id) ? { ...item, userData: seen(10) } : item),
    )
  }

  it("prefers titles that suit everyone over one person's favourite", () => {
    // Alice loves comedies (t0, t10), Bob loves animation (t5, t15). t20 is a comedy, t25 animation.
    // A title both rank decently should beat each one's top pick.
    const picks = recommendForGroup(
      [
        { userId: 'a', name: 'Alice', items: memberView(['t0', 't10']), dismissed: [] },
        { userId: 'b', name: 'Bob', items: memberView(['t5', 't15']), dismissed: [] },
      ],
      { now: NOW },
    )
    const ids = picks.map((p) => p.itemId)
    const first = picks[0]
    expect(first).toBeDefined()
    for (const member of first?.members ?? []) expect(member.match).toBeGreaterThan(0.3)
    // Each favourite, loved by one and ranked low by the other, isn't first.
    expect(ids[0]).not.toBe('t20')
    expect(ids[0]).not.toBe('t25')
  })

  it('drops titles anyone hid, and pushes down titles someone already watched', () => {
    const picks = recommendForGroup(
      [
        { userId: 'a', name: 'Alice', items: memberView(['t1']), dismissed: ['t2'] },
        { userId: 'b', name: 'Bob', items: memberView(['t3']), dismissed: [] },
      ],
      { now: NOW, limit: 100 },
    )
    expect(picks.some((p) => p.itemId === 't2')).toBe(false)
    const t3 = picks.find((p) => p.itemId === 't3')
    expect(t3?.members.find((m) => m.userId === 'b')?.match).toBeNull()
    // Seen by both: gone.
    const both = recommendForGroup(
      [
        { userId: 'a', name: 'A', items: memberView(['t9']), dismissed: [] },
        { userId: 'b', name: 'B', items: memberView(['t9']), dismissed: [] },
      ],
      { now: NOW, limit: 100 },
    )
    expect(both.some((p) => p.itemId === 't9')).toBe(false)
  })

  it('only suggests titles every member can see in their library', () => {
    const picks = recommendForGroup(
      [
        { userId: 'a', name: 'A', items: library(), dismissed: [] },
        {
          userId: 'b',
          name: 'B',
          items: library().filter((item) => item.id !== 't7'),
          dismissed: [],
        },
      ],
      { now: NOW, limit: 100 },
    )
    expect(picks.some((p) => p.itemId === 't7')).toBe(false)
  })
})
