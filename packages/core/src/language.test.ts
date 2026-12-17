import { describe, expect, it } from 'vitest'
import { mapLibraryItem } from './jellyfin/mapItem.ts'
import {
  audioTrackFor,
  isLanguage,
  parseLocale,
  preferLanguage,
  trailerNameLanguage,
} from './language.ts'

describe('isLanguage', () => {
  it('matches the codes Jellyfin and TMDB use for the app locale', () => {
    expect(isLanguage('fre', 'fr')).toBe(true)
    expect(isLanguage('fra', 'fr')).toBe(true)
    expect(isLanguage('fr-CA', 'fr')).toBe(true)
    expect(isLanguage('eng', 'en')).toBe(true)
    expect(isLanguage('eng', 'fr')).toBe(false)
    expect(isLanguage(null, 'fr')).toBe(false)
    expect(isLanguage('pl', 'pl')).toBe(true)
  })
})

describe('trailerNameLanguage', () => {
  it('reads the language from trailer titles, and says nothing when the title does not', () => {
    expect(trailerNameLanguage('Bande-annonce VF')).toBe('fr')
    expect(trailerNameLanguage('Trailer VOSTFR')).toBe('fr')
    expect(trailerNameLanguage('Official Trailer')).toBe('en')
    expect(trailerNameLanguage('Trailer (Deutsch)')).toBe('de')
    expect(trailerNameLanguage('Tráiler oficial')).toBe('es')
    expect(trailerNameLanguage('Clip: the heist')).toBeNull()
    expect(trailerNameLanguage(undefined)).toBeNull()
  })
})

describe('preferLanguage', () => {
  it('puts entries in the locale first and keeps the default order otherwise', () => {
    const languages: Record<string, string> = { a: 'en', b: 'fr', c: 'fr' }
    expect(preferLanguage(['a', 'b', 'x', 'c'], (id) => languages[id], 'fr')).toEqual([
      'b',
      'c',
      'a',
      'x',
    ])
    expect(preferLanguage(['a', 'x'], (id) => languages[id], 'de')).toEqual(['a', 'x'])
  })
})

describe('audioTrackFor', () => {
  const source = {
    MediaStreams: [
      { Type: 'Video', Index: 0 },
      { Type: 'Audio', Index: 1, Language: 'eng', IsDefault: true },
      { Type: 'Audio', Index: 2, Language: 'fre' },
    ],
  }

  it('finds the track in the locale and says whether a browser would play it by default', () => {
    expect(audioTrackFor(source, 'fr')).toEqual({ index: 2, isDefault: false })
    expect(audioTrackFor(source, 'en')).toEqual({ index: 1, isDefault: true })
    expect(audioTrackFor(source, 'de')).toBeNull()
  })

  it('treats the first audio track as the default when none is flagged', () => {
    const unflagged = {
      MediaStreams: [
        { Type: 'Audio', Index: 1, Language: 'fre' },
        { Type: 'Audio', Index: 2, Language: 'eng' },
      ],
    }
    expect(audioTrackFor(unflagged, 'fr')).toEqual({ index: 1, isDefault: true })
  })
})

describe('trailer languages in the library', () => {
  it('keeps the language each YouTube trailer title gives away', () => {
    const item = mapLibraryItem({
      Id: 'm1',
      Type: 'Movie',
      Name: 'Film',
      RemoteTrailers: [
        { Url: 'https://www.youtube.com/watch?v=aaaaaaaaaaa', Name: 'Official Trailer' },
        { Url: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', Name: 'Bande-annonce VF' },
        { Url: 'https://www.youtube.com/watch?v=ccccccccccc', Name: 'Clip' },
        { Url: 'https://youtu.be/aaaaaaaaaaa', Name: 'Duplicate' },
      ],
    })
    expect(item?.trailers).toEqual({
      localCount: 0,
      youtube: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc'],
      languages: { aaaaaaaaaaa: 'en', bbbbbbbbbbb: 'fr' },
    })
  })

  it('accepts only short locale codes from the browser', () => {
    expect(parseLocale('fr')).toBe('fr')
    expect(parseLocale('pt-BR')).toBe('pt-BR')
    expect(parseLocale('fr;drop')).toBeNull()
    expect(parseLocale(undefined)).toBeNull()
  })
})
