import type { LibraryItem } from '@wtw/core'
import { describe, expect, it } from 'vitest'
import { searchLibrary } from './SearchScreen.tsx'

const item = (id: string, title: string, extra: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  kind: 'movie',
  title,
  genres: [],
  tags: [],
  studios: [],
  people: [],
  providerIds: {},
  images: {},
  trailers: { localCount: 0, youtube: [] },
  userData: { played: false, playCount: 0, favorite: false },
  ...extra,
})

const items = [
  item('1', 'Caminandes 2: Gran Dillama', { tags: ['llama'] }),
  item('2', 'Caminandes 3: Llamigos', { tags: ['llama', 'penguin'] }),
  item('3', 'Amélie', { people: [{ id: 'p', name: 'Audrey Tautou', role: 'actor' }], year: 2001 }),
  item('4', 'Llama Drama'),
]

describe('searchLibrary', () => {
  it('matches titles first, then people, then keywords', () => {
    expect(searchLibrary(items, 'llama').map((i) => i.id)).toEqual(['4', '1', '2'])
  })

  it('ignores accents and case, and requires every word', () => {
    expect(searchLibrary(items, 'AMELIE').map((i) => i.id)).toEqual(['3'])
    expect(searchLibrary(items, 'tautou 2001').map((i) => i.id)).toEqual(['3'])
    expect(searchLibrary(items, 'tautou 1999')).toEqual([])
  })

  it('returns nothing for a blank query', () => {
    expect(searchLibrary(items, '   ')).toEqual([])
  })
})
