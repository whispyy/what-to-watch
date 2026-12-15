import { describe, expect, it } from 'vitest'
import { isSupportedVersion } from './client.ts'
import type { BaseItemDto } from './dto.ts'
import { mapLibraryItem, youtubeId } from './mapItem.ts'

const movie: BaseItemDto = {
  Id: 'm1',
  Name: 'Arrival',
  OriginalTitle: 'Arrival',
  Type: 'Movie',
  ProductionYear: 2016,
  RunTimeTicks: 116 * 600_000_000,
  Genres: ['Science Fiction', 'Drama'],
  Tags: ['first contact', 'linguistics'],
  Studios: [{ Id: 's1', Name: 'Paramount' }],
  People: [
    { Id: 'p0', Name: 'Producer Person', Type: 'Producer' },
    { Id: 'p1', Name: 'Denis Villeneuve', Type: 'Director' },
    { Id: 'p2', Name: 'Amy Adams', Type: 'Actor', Role: 'Louise Banks', PrimaryImageTag: 'img' },
    ...Array.from({ length: 8 }, (_, i) => ({ Id: `a${i}`, Name: `Actor ${i}`, Type: 'Actor' })),
  ],
  RemoteTrailers: [
    { Url: 'https://www.youtube.com/watch?v=tFMo3UJ4B4g' },
    { Url: 'https://youtu.be/tFMo3UJ4B4g' },
    { Url: 'https://vimeo.com/123' },
  ],
  LocalTrailerCount: 1,
  ImageTags: { Primary: 'p-tag', Logo: 'l-tag' },
  BackdropImageTags: ['b-tag'],
  ProviderIds: { Tmdb: '329865', Imdb: 'tt2543164' },
  UserData: {
    Played: false,
    PlayCount: 0,
    IsFavorite: true,
    PlaybackPositionTicks: 30 * 600_000_000,
  },
}

describe('mapLibraryItem', () => {
  it('maps a movie into the compact shape', () => {
    const item = mapLibraryItem(movie)
    expect(item).toMatchObject({
      id: 'm1',
      kind: 'movie',
      title: 'Arrival',
      year: 2016,
      runtimeMinutes: 116,
      studios: ['Paramount'],
      providerIds: { tmdb: '329865', imdb: 'tt2543164' },
      images: { primary: 'p-tag', backdrop: 'b-tag', logo: 'l-tag' },
      trailers: { localCount: 1, youtube: ['tFMo3UJ4B4g'] },
      userData: { played: false, playCount: 0, favorite: true, positionMinutes: 30 },
    })
    expect(item?.originalTitle).toBeUndefined() // same as the title
  })

  it('keeps directors and writers, drops producers, caps actors in billing order', () => {
    const people = mapLibraryItem(movie)?.people ?? []
    expect(people[0]).toEqual({ id: 'p1', name: 'Denis Villeneuve', role: 'director' })
    expect(people[1]).toEqual({
      id: 'p2',
      name: 'Amy Adams',
      role: 'actor',
      character: 'Louise Banks',
      imageTag: 'img',
    })
    expect(people.filter((p) => p.role === 'actor')).toHaveLength(6)
    expect(people.some((p) => p.name === 'Producer Person')).toBe(false)
  })

  it('derives the episode count of a series from its user data', () => {
    const series = mapLibraryItem({
      Id: 's1',
      Name: 'Severance',
      Type: 'Series',
      UserData: { Played: false, PlayedPercentage: 25, UnplayedItemCount: 15 },
    })
    expect(series).toMatchObject({
      kind: 'series',
      episodeCount: 20,
      userData: { playedPercentage: 25, unplayedCount: 15 },
    })
  })

  it('ignores items that are not movies or series', () => {
    expect(mapLibraryItem({ Id: 'e1', Type: 'Episode' })).toBeNull()
  })
})

describe('youtubeId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=tFMo3UJ4B4g', 'tFMo3UJ4B4g'],
    ['https://youtube.com/watch?v=tFMo3UJ4B4g&t=10', 'tFMo3UJ4B4g'],
    ['https://youtu.be/tFMo3UJ4B4g', 'tFMo3UJ4B4g'],
    ['https://www.youtube-nocookie.com/embed/tFMo3UJ4B4g', 'tFMo3UJ4B4g'],
    ['https://m.youtube.com/shorts/tFMo3UJ4B4g', 'tFMo3UJ4B4g'],
    ['https://vimeo.com/123', null],
    ['https://www.youtube.com/watch?v=bad', null],
    ['not a url', null],
  ])('%s → %s', (url, expected) => {
    expect(youtubeId(url)).toBe(expected)
  })
})

describe('isSupportedVersion', () => {
  it.each([
    ['10.11.11', true],
    ['10.11.0', true],
    ['12.4.0', true],
    ['10.10.7', false],
    ['10.9.11', false],
    ['', false],
    [null, false],
  ])('%s → %s', (version, expected) => {
    expect(isSupportedVersion(version)).toBe(expected)
  })
})
