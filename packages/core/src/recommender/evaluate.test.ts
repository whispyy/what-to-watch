import { describe, expect, it } from 'vitest'
import type { LibraryItem, PersonRef } from '../library/types.ts'
import { evaluateRecommender } from './evaluate.ts'

const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

let n = 0
function title(overrides: Partial<LibraryItem> & { title: string }): LibraryItem {
  n++
  return {
    id: `t${n}`,
    kind: 'movie',
    genres: [],
    tags: [],
    studios: [],
    people: [],
    providerIds: {},
    images: {},
    trailers: { localCount: 0, youtube: [] },
    runtimeMinutes: 110,
    dateAdded: ago(800),
    communityRating: 7,
    userData: { played: false, playCount: 0, favorite: false },
    ...overrides,
  }
}

const seen = (days: number) => ({
  played: true,
  playCount: 1,
  favorite: false,
  lastPlayed: ago(days),
})

/** A viewer who consistently watches one director's sci-fi, in a library full of highly rated other things. */
function library(): LibraryItem[] {
  n = 0
  const auteur: PersonRef = { id: 'd1', name: 'Mara Venn', role: 'director' }
  const scifi = (name: string, tags: string[], userData?: LibraryItem['userData']) =>
    title({
      title: name,
      genres: ['Science Fiction'],
      tags,
      people: [auteur],
      communityRating: 6.5,
      ...(userData ? { userData } : {}),
    })
  const other = (name: string, genre: string) =>
    title({ title: name, genres: [genre], tags: [genre.toLowerCase()], communityRating: 8.6 })
  return [
    scifi('Orbit One', ['space station'], seen(60)),
    scifi('Orbit Two', ['space station', 'isolation'], seen(40)),
    scifi('Orbit Three', ['isolation', 'first contact'], seen(20)),
    scifi('Orbit Four', ['first contact'], seen(5)),
    scifi('Orbit Five', ['space station']),
    ...[
      'Drama',
      'Comedy',
      'Romance',
      'Western',
      'Musical',
      'Horror',
      'Documentary',
      'Crime',
    ].flatMap((genre) => [other(`${genre} A`, genre), other(`${genre} B`, genre)]),
  ]
}

describe('evaluateRecommender (leave-last-out replay)', () => {
  it('replays recent watches and beats both random and quality-only baselines for a consistent viewer', () => {
    const result = evaluateRecommender(library(), 'u1', { k: 3 })
    expect(result).not.toBeNull()
    if (!result) return
    expect(result.cases).toBe(4)
    expect(result.hitRate).toBeGreaterThan(result.randomHitRate)
    expect(result.hitRate).toBeGreaterThan(result.qualityHitRate)
    expect(result.mrr).toBeGreaterThan(0)
  })

  it('returns null without any dated completed watch', () => {
    const fresh = library().map((item) => ({
      ...item,
      userData: { played: false, playCount: 0, favorite: false },
    }))
    expect(evaluateRecommender(fresh, 'u1')).toBeNull()
  })
})
