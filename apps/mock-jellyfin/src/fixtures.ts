import { createHash } from 'node:crypto'
import type { BaseItemDto, BaseItemPerson, MediaSourceInfo, UserItemDataDto } from '@wtw/core'

/**
 * Sample library for the mock server.
 * - The 10 "Blender Studio" titles are real open movies (CC licence) and point at their official YouTube uploads.
 *   They carry no people, so no credit is attributed to anyone.
 * - Every other title, person and studio is FICTIONAL.
 */

const TICKS = 600_000_000
const DAY = 86_400_000

export const SERVER_ID = 'f1e2d3c4b5a697887766554433221100'

export function idFor(seed: string): string {
  return createHash('md5').update(seed).digest('hex')
}

/** A stable, fake IMDb id per title (`tt` + 7 digits), so external lists can be matched to the library. */
export function imdbFor(title: string): string {
  return `tt${1_000_000 + (Number.parseInt(idFor(`imdb:${title}`).slice(0, 8), 16) % 8_000_000)}`
}

function person(
  name: string,
  type: 'Director' | 'Writer' | 'Actor',
  role?: string,
): BaseItemPerson {
  return { Id: idFor(`person:${name}`), Name: name, Type: type, Role: role ?? null }
}

interface Fixture {
  title: string
  type: 'Movie' | 'Series'
  year: number
  minutes: number
  genres: string[]
  tags: string[]
  studio: string
  rating: number
  certification: string
  addedDaysAgo: number
  overview: string
  youtube?: string
  people?: BaseItemPerson[]
  /** Series only. */
  episodes?: number
}

const blender = (f: Omit<Fixture, 'type' | 'studio' | 'certification'>): Fixture => ({
  ...f,
  type: 'Movie',
  studio: 'Blender Studio',
  certification: 'PG',
})

const MARA_VENN = person('Mara Venn', 'Director')
const OTTO_KESSEL = person('Otto Kessel', 'Director')
const LIN_ARCOS = person('Lin Arcos', 'Director')
const cast = (...names: string[]) => names.map((n, i) => person(n, 'Actor', `Role ${i + 1}`))

export const FIXTURES: Fixture[] = [
  blender({
    title: 'Big Buck Bunny',
    year: 2008,
    minutes: 10,
    genres: ['Animation', 'Comedy'],
    tags: ['forest', 'revenge', 'rabbit'],
    rating: 6.5,
    addedDaysAgo: 400,
    youtube: 'aqz-KE-bpKQ',
    overview: 'A giant rabbit takes a gentle revenge on three bullying rodents.',
  }),
  blender({
    title: 'Sintel',
    year: 2010,
    minutes: 15,
    genres: ['Animation', 'Fantasy'],
    tags: ['dragon', 'quest'],
    rating: 7.4,
    addedDaysAgo: 380,
    youtube: 'eRsGyueVLvQ',
    overview: 'A lonely young woman searches for the baby dragon she once rescued.',
  }),
  blender({
    title: 'Tears of Steel',
    year: 2012,
    minutes: 12,
    genres: ['Science Fiction', 'Action'],
    tags: ['robots', 'time travel', 'amsterdam'],
    rating: 6.2,
    addedDaysAgo: 360,
    youtube: 'R6MlUcmOul8',
    overview: 'Scientists try to save the world from robots by restaging a breakup.',
  }),
  blender({
    title: 'Cosmos Laundromat',
    year: 2015,
    minutes: 12,
    genres: ['Animation', 'Fantasy', 'Comedy'],
    tags: ['sheep', 'parallel worlds'],
    rating: 7.1,
    addedDaysAgo: 300,
    youtube: 'Y-rmzh0PI3c',
    overview: 'A suicidal sheep meets a salesman who offers him the gift of a lifetime.',
  }),
  blender({
    title: 'Spring',
    year: 2019,
    minutes: 8,
    genres: ['Animation', 'Fantasy'],
    tags: ['spirits', 'mountains'],
    rating: 7.6,
    addedDaysAgo: 120,
    youtube: 'WhWc3b3KhnY',
    overview: 'A shepherd girl and her dog face ancient spirits to continue the cycle of life.',
  }),
  blender({
    title: 'Agent 327: Operation Barbershop',
    year: 2017,
    minutes: 4,
    genres: ['Animation', 'Action', 'Comedy'],
    tags: ['spy', 'barbershop'],
    rating: 7.3,
    addedDaysAgo: 90,
    youtube: 'mN0zPOpADL4',
    overview: 'A secret agent investigates a barbershop hiding a dangerous secret.',
  }),
  blender({
    title: 'Caminandes 2: Gran Dillama',
    year: 2013,
    minutes: 3,
    genres: ['Animation', 'Comedy'],
    tags: ['llama', 'patagonia'],
    rating: 6.9,
    addedDaysAgo: 60,
    youtube: 'Z4C82eyhwgU',
    overview: 'A llama wants the grass on the other side of the fence.',
  }),
  blender({
    title: 'Sprite Fright',
    year: 2021,
    minutes: 10,
    genres: ['Animation', 'Horror', 'Comedy'],
    tags: ['forest', 'teenagers', 'creatures'],
    rating: 7.2,
    addedDaysAgo: 8,
    youtube: '_cMxraX_5RE',
    overview: 'Rowdy teenagers meet the forest’s mushroom-like sprites.',
  }),
  blender({
    title: 'Caminandes 3: Llamigos',
    year: 2016,
    minutes: 3,
    genres: ['Animation', 'Comedy'],
    tags: ['llama', 'penguin', 'patagonia'],
    rating: 7.0,
    addedDaysAgo: 5,
    youtube: 'SkVqJ1SGeL0',
    overview: 'A llama and a penguin compete for berries in winter.',
  }),
  blender({
    title: 'Charge',
    year: 2022,
    minutes: 4,
    genres: ['Animation', 'Action', 'Science Fiction'],
    tags: ['dystopia', 'energy'],
    rating: 6.8,
    addedDaysAgo: 3,
    youtube: 'UXqq0ZvbOnk',
    overview: 'In a dystopian future, an old man fights for the last drop of energy.',
  }),
  // ---- fictional movies ----
  {
    title: 'Orbital Drift',
    type: 'Movie',
    year: 2021,
    minutes: 128,
    genres: ['Science Fiction', 'Drama'],
    tags: ['space station', 'isolation'],
    studio: 'Northlight Pictures',
    rating: 7.8,
    certification: 'PG-13',
    addedDaysAgo: 220,
    people: [MARA_VENN, ...cast('Ines Aldana', 'Teo Marsh', 'Ruth Okafor')],
    overview: 'A lone engineer keeps a failing station alive while the crew sleeps.',
  },
  {
    title: 'The Quiet Signal',
    type: 'Movie',
    year: 2019,
    minutes: 116,
    genres: ['Science Fiction', 'Mystery'],
    tags: ['first contact', 'radio'],
    studio: 'Northlight Pictures',
    rating: 7.5,
    certification: 'PG-13',
    addedDaysAgo: 260,
    people: [MARA_VENN, ...cast('Teo Marsh', 'Ada Lindqvist')],
    overview: 'A radio astronomer decodes a message that seems addressed to her alone.',
  },
  {
    title: 'Glass Horizon',
    type: 'Movie',
    year: 2023,
    minutes: 134,
    genres: ['Science Fiction', 'Drama'],
    tags: ['terraforming', 'isolation'],
    studio: 'Northlight Pictures',
    rating: 8.1,
    certification: 'PG-13',
    addedDaysAgo: 30,
    people: [MARA_VENN, ...cast('Ines Aldana', 'Kofi Brandt')],
    overview: 'Terraformers on a glass-domed colony face a choice that will split them.',
  },
  {
    title: 'Low Earth',
    type: 'Movie',
    year: 2024,
    minutes: 109,
    genres: ['Science Fiction', 'Thriller'],
    tags: ['space station', 'sabotage'],
    studio: 'Northlight Pictures',
    rating: 7.2,
    certification: 'PG-13',
    addedDaysAgo: 6,
    people: [MARA_VENN, ...cast('Ruth Okafor', 'Sam Iwu')],
    overview: 'A saboteur is loose on the last orbital shipyard.',
  },
  {
    title: 'Static Bloom',
    type: 'Movie',
    year: 2020,
    minutes: 101,
    genres: ['Science Fiction', 'Romance'],
    tags: ['first contact', 'botany'],
    studio: 'Paper Moon',
    rating: 6.9,
    certification: 'PG',
    addedDaysAgo: 150,
    people: [LIN_ARCOS, ...cast('Ada Lindqvist', 'Milo Grant')],
    overview: 'A botanist falls for the alien plant life she was sent to destroy.',
  },
  {
    title: 'Dead Reckoning Bay',
    type: 'Movie',
    year: 2018,
    minutes: 112,
    genres: ['Thriller', 'Crime'],
    tags: ['harbour', 'smuggling'],
    studio: 'Greywater',
    rating: 7.0,
    certification: 'R',
    addedDaysAgo: 340,
    people: [OTTO_KESSEL, ...cast('Viktor Hale', 'June Park')],
    overview: 'A harbour pilot is pulled into a smuggling ring she once exposed.',
  },
  {
    title: 'The Ninth Floor',
    type: 'Movie',
    year: 2022,
    minutes: 98,
    genres: ['Thriller', 'Mystery'],
    tags: ['hotel', 'conspiracy'],
    studio: 'Greywater',
    rating: 6.7,
    certification: 'R',
    addedDaysAgo: 75,
    people: [OTTO_KESSEL, ...cast('June Park', 'Elias Roe')],
    overview: 'A night auditor notices a floor that is not on any blueprint.',
  },
  {
    title: 'Cold Ledger',
    type: 'Movie',
    year: 2016,
    minutes: 121,
    genres: ['Crime', 'Drama'],
    tags: ['bank', 'heist'],
    studio: 'Greywater',
    rating: 7.3,
    certification: 'R',
    addedDaysAgo: 500,
    people: [OTTO_KESSEL, ...cast('Viktor Hale', 'Nadia Faro')],
    overview: 'An auditor plans the perfect heist against the bank that ruined her father.',
  },
  {
    title: 'Best Man Down',
    type: 'Movie',
    year: 2015,
    minutes: 94,
    genres: ['Comedy', 'Romance'],
    tags: ['wedding', 'friendship'],
    studio: 'Sunny Day Films',
    rating: 6.1,
    certification: 'PG-13',
    addedDaysAgo: 420,
    people: [person('Benny Clark', 'Director'), ...cast('Milo Grant', 'Tess Rowe')],
    overview: 'The best man loses the groom two days before the wedding.',
  },
  {
    title: 'Roommates Forever',
    type: 'Movie',
    year: 2017,
    minutes: 97,
    genres: ['Comedy'],
    tags: ['friendship', 'apartment'],
    studio: 'Sunny Day Films',
    rating: 6.4,
    certification: 'PG-13',
    addedDaysAgo: 210,
    people: [person('Benny Clark', 'Director'), ...cast('Tess Rowe', 'Omar Little-Jones')],
    overview: 'Two exes are forced to share an apartment for a year.',
  },
  {
    title: 'Holiday Rental',
    type: 'Movie',
    year: 2023,
    minutes: 102,
    genres: ['Comedy', 'Family'],
    tags: ['vacation', 'family'],
    studio: 'Sunny Day Films',
    rating: 6.6,
    certification: 'PG',
    addedDaysAgo: 2,
    people: [person('Benny Clark', 'Director'), ...cast('Milo Grant')],
    overview: 'Three families book the same beach house for the same week.',
  },
  {
    title: 'Paper Lanterns',
    type: 'Movie',
    year: 2019,
    minutes: 118,
    genres: ['Drama'],
    tags: ['grief', 'family'],
    studio: 'Paper Moon',
    rating: 7.9,
    certification: 'PG',
    addedDaysAgo: 180,
    people: [LIN_ARCOS, ...cast('Nadia Faro', 'Kofi Brandt')],
    overview: 'A family reunites to keep their late mother’s lantern shop open.',
  },
  {
    title: 'Under the Pines',
    type: 'Movie',
    year: 2021,
    minutes: 89,
    genres: ['Horror'],
    tags: ['forest', 'cabin'],
    studio: 'Black Lantern',
    rating: 6.0,
    certification: 'R',
    addedDaysAgo: 40,
    people: [person('Hedda Quist', 'Director'), ...cast('Elias Roe', 'Sam Iwu')],
    overview: 'A weekend cabin trip goes wrong when the trees start whispering.',
  },
  {
    title: 'Saltwater Kings',
    type: 'Movie',
    year: 2022,
    minutes: 95,
    genres: ['Documentary'],
    tags: ['ocean', 'fishing'],
    studio: 'Field Notes',
    rating: 8.0,
    certification: 'G',
    addedDaysAgo: 14,
    people: [person('Ana Ruiz', 'Director')],
    overview: 'A year with the last family of free-diving fishers on a remote coast.',
  },
  // ---- fictional series ----
  {
    title: 'Signal Lost',
    type: 'Series',
    year: 2022,
    minutes: 52,
    genres: ['Science Fiction', 'Drama'],
    tags: ['first contact', 'isolation'],
    studio: 'Northlight TV',
    rating: 8.2,
    certification: 'TV-14',
    addedDaysAgo: 100,
    episodes: 16,
    people: [MARA_VENN, ...cast('Ada Lindqvist', 'Teo Marsh')],
    overview:
      'An Antarctic research base loses contact with the world, and gains contact with something else.',
  },
  {
    title: 'Harbour Lights',
    type: 'Series',
    year: 2020,
    minutes: 45,
    genres: ['Crime', 'Drama'],
    tags: ['harbour', 'detective'],
    studio: 'Greywater TV',
    rating: 7.7,
    certification: 'TV-MA',
    addedDaysAgo: 320,
    episodes: 24,
    people: [OTTO_KESSEL, ...cast('June Park', 'Viktor Hale')],
    overview: 'A detective returns to the port town she swore she would never see again.',
  },
  {
    title: 'The Commune',
    type: 'Series',
    year: 2023,
    minutes: 30,
    genres: ['Comedy'],
    tags: ['friendship', 'farm'],
    studio: 'Sunny Day TV',
    rating: 7.1,
    certification: 'TV-14',
    addedDaysAgo: 50,
    episodes: 10,
    people: cast('Tess Rowe', 'Omar Little-Jones'),
    overview: 'Burned-out city friends try to run an organic farm.',
  },
  {
    title: 'Deep Field',
    type: 'Series',
    year: 2024,
    minutes: 55,
    genres: ['Science Fiction', 'Mystery'],
    tags: ['space station', 'conspiracy'],
    studio: 'Northlight TV',
    rating: 8.4,
    certification: 'TV-14',
    addedDaysAgo: 4,
    episodes: 8,
    people: [MARA_VENN, ...cast('Ruth Okafor', 'Kofi Brandt')],
    overview: 'The crew of a deep-space telescope find a pattern nobody wants them to see.',
  },
  {
    title: 'Family Recipes',
    type: 'Series',
    year: 2021,
    minutes: 25,
    genres: ['Documentary', 'Family'],
    tags: ['cooking', 'family'],
    studio: 'Field Notes',
    rating: 7.4,
    certification: 'TV-G',
    addedDaysAgo: 200,
    episodes: 12,
    people: [person('Ana Ruiz', 'Director')],
    overview: 'Grandparents teach the dish their family cannot live without.',
  },
]

/** Per-user watch history. alice has taste (sci-fi, Mara Venn); bob is a brand-new user (cold start). */
type History = Record<
  string,
  {
    played?: boolean
    playCount?: number
    progress?: number
    daysAgo: number
    favorite?: boolean
    rating?: number
  }
>

const HISTORY: Record<string, History> = {
  alice: {
    'Orbital Drift': { played: true, daysAgo: 12 },
    'The Quiet Signal': { played: true, daysAgo: 45, favorite: true },
    Sintel: { played: true, daysAgo: 30 },
    'Tears of Steel': { played: true, playCount: 2, daysAgo: 20 },
    'Cosmos Laundromat': { played: true, daysAgo: 70 },
    'Best Man Down': { progress: 0.25, daysAgo: 60 }, // abandoned comedy
    'Cold Ledger': { progress: 0.4, daysAgo: 2 }, // continue watching
    'Signal Lost': { progress: 1, daysAgo: 25 }, // finished series
    'Harbour Lights': { progress: 0.35, daysAgo: 6 }, // series in progress
  },
  bob: {},
  // Comedy and animation fan, for movie night against alice's sci-fi.
  carol: {
    'Big Buck Bunny': { played: true, daysAgo: 8, favorite: true },
    'Caminandes 2: Gran Dillama': { played: true, daysAgo: 15 },
    'Roommates Forever': { played: true, daysAgo: 22 },
    'Best Man Down': { played: true, daysAgo: 40 },
  },
}

export const USERS = [
  { id: idFor('user:alice'), name: 'alice', password: 'alice' },
  { id: idFor('user:bob'), name: 'bob', password: 'bob' },
  { id: idFor('user:carol'), name: 'carol', password: 'carol' },
] as const

/** Playback state written by `/Sessions/Playing*` and `/UserPlayedItems` (the mock keeps it in memory). */
export interface PlayState {
  positionTicks: number
  played: boolean
  playCount: number
  lastPlayed: string | null
}

export type StateLookup = (itemId: string) => PlayState | undefined

const noState: StateLookup = () => undefined

function episodeCount(fixture: Fixture): number {
  return fixture.episodes ?? 10
}

function episodeSeed(fixture: Fixture, number: number): string {
  return `episode:${fixture.title}:S01E${String(number).padStart(2, '0')}`
}

/** Season 1 episodes of a series, in order. alice's history marks the first ones played. */
export function episodesOf(
  fixture: Fixture,
  userName: string,
  now = Date.now(),
  state: StateLookup = noState,
): BaseItemDto[] {
  const h = HISTORY[userName]?.[fixture.title]
  const count = episodeCount(fixture)
  const watched = Math.round(count * (h?.progress ?? (h?.played ? 1 : 0)))
  const seriesId = idFor(`item:${fixture.title}`)
  return Array.from({ length: count }, (_, i) => {
    const number = i + 1
    const seed = episodeSeed(fixture, number)
    const id = idFor(seed)
    const saved = state(id)
    const historyPlayed = number <= watched
    return {
      Id: id,
      Name: number === 1 ? 'Pilot' : `Episode ${number}`,
      Type: 'Episode',
      ServerId: SERVER_ID,
      SeriesId: seriesId,
      SeriesName: fixture.title,
      SeriesPrimaryImageTag: idFor(`primary:${fixture.title}`).slice(0, 12),
      ParentBackdropItemId: seriesId,
      ParentBackdropImageTags: [idFor(`backdrop:${fixture.title}`).slice(0, 12)],
      ParentIndexNumber: 1,
      IndexNumber: number,
      RunTimeTicks: fixture.minutes * TICKS,
      UserData: {
        Played: saved?.played ?? historyPlayed,
        PlayCount: saved?.playCount ?? (historyPlayed ? 1 : 0),
        PlaybackPositionTicks: saved?.positionTicks ?? 0,
        IsFavorite: false,
        LastPlayedDate:
          saved?.lastPlayed ??
          (historyPlayed && h ? new Date(now - h.daysAgo * DAY).toISOString() : null),
      },
      MediaSources: [mediaSourceFor(seed, fixture.minutes, false)],
    }
  })
}

export function buildItems(
  userName: string,
  now = Date.now(),
  state: StateLookup = noState,
): BaseItemDto[] {
  const history = HISTORY[userName] ?? {}
  return FIXTURES.map((f) => {
    const id = idFor(`item:${f.title}`)
    const h = history[f.title]
    const lastPlayed = h ? new Date(now - h.daysAgo * DAY).toISOString() : null
    let userData: UserItemDataDto
    if (f.type === 'Series') {
      const episodes = episodesOf(f, userName, now, state)
      const watched = episodes.filter((e) => e.UserData?.Played).length
      const latest = episodes
        .map((e) => e.UserData?.LastPlayedDate)
        .filter((date): date is string => Boolean(date))
        .sort()
        .at(-1)
      userData = {
        Played: watched >= episodes.length,
        PlayCount: watched > 0 ? 1 : 0,
        IsFavorite: h?.favorite ?? false,
        UnplayedItemCount: episodes.length - watched,
        PlayedPercentage: (100 * watched) / episodes.length,
        LastPlayedDate: latest ?? lastPlayed,
        PlaybackPositionTicks: 0,
      }
    } else {
      const saved = state(id)
      const positionTicks =
        saved?.positionTicks ?? (h?.progress ? Math.round(h.progress * f.minutes * TICKS) : 0)
      userData = {
        Played: saved?.played ?? h?.played ?? false,
        PlayCount: saved?.playCount ?? h?.playCount ?? (h?.played ? 1 : 0),
        IsFavorite: h?.favorite ?? false,
        PlaybackPositionTicks: positionTicks,
        PlayedPercentage: positionTicks ? (100 * positionTicks) / (f.minutes * TICKS) : null,
        LastPlayedDate: saved?.lastPlayed ?? lastPlayed,
        Rating: h?.rating ?? null,
      }
    }
    return {
      Id: id,
      Name: f.title,
      ServerId: SERVER_ID,
      Type: f.type,
      ProductionYear: f.year,
      PremiereDate: `${f.year}-06-01T00:00:00.0000000Z`,
      DateCreated: new Date(now - f.addedDaysAgo * DAY).toISOString(),
      RunTimeTicks: f.minutes * TICKS,
      Overview: f.overview,
      Taglines: [],
      Genres: f.genres,
      Tags: f.tags,
      Studios: [{ Name: f.studio, Id: idFor(`studio:${f.studio}`) }],
      People: f.people ?? [],
      CommunityRating: f.rating,
      OfficialRating: f.certification,
      ProviderIds: { Imdb: imdbFor(f.title) },
      RemoteTrailers: f.youtube
        ? [{ Url: `https://www.youtube.com/watch?v=${f.youtube}`, Name: 'Trailer' }]
        : [],
      LocalTrailerCount: 0,
      UserData: userData,
      ImageTags: { Primary: idFor(`primary:${f.title}`).slice(0, 12) },
      BackdropImageTags: [idFor(`backdrop:${f.title}`).slice(0, 12)],
      Status: f.type === 'Series' ? 'Continuing' : null,
      MediaSources:
        f.type === 'Movie' ? [mediaSourceFor(`item:${f.title}`, f.minutes, isRemux(f))] : null,
    }
  })
}

/**
 * Media files: R-rated fictional titles are "MKV remuxes" (HEVC/AC3, browsers can't play them → transcoded clip),
 * everything else is browser-friendly MP4 (H.264/AAC → direct stream + seek).
 */
export function mediaSourceFor(seed: string, minutes: number, remux: boolean): MediaSourceInfo {
  return {
    Id: idFor(`ms:${seed}`),
    Container: remux ? 'mkv' : 'mov,mp4,m4a,3gp,3g2,mj2',
    Protocol: 'File',
    IsRemote: false,
    RunTimeTicks: minutes * TICKS,
    SupportsDirectPlay: true,
    SupportsDirectStream: true,
    SupportsTranscoding: true,
    MediaStreams: [
      {
        Type: 'Video',
        Codec: remux ? 'hevc' : 'h264',
        BitDepth: remux ? 10 : 8,
        VideoRange: 'SDR',
        Index: 0,
      },
      { Type: 'Audio', Codec: remux ? 'ac3' : 'aac', Language: 'eng', IsDefault: true, Index: 1 },
      // A dubbed track, so language-aware clips have something to pick (D62).
      { Type: 'Audio', Codec: 'aac', Language: 'fre', IsDefault: false, Index: 2 },
    ],
  }
}

export function isRemux(fixture: Fixture): boolean {
  return fixture.studio !== 'Blender Studio' && fixture.certification === 'R'
}

/** S01E01 of a fixture series. */
export function firstEpisodeOf(fixture: Fixture): BaseItemDto {
  return episodesOf(fixture, '')[0] as BaseItemDto
}

/** The series and episode number behind an episode id. */
export function findEpisode(itemId: string): { fixture: Fixture; number: number } | undefined {
  for (const fixture of FIXTURES) {
    if (fixture.type !== 'Series') continue
    for (let number = 1; number <= episodeCount(fixture); number++) {
      if (idFor(episodeSeed(fixture, number)) === itemId) return { fixture, number }
    }
  }
  return undefined
}

/** The media source behind a playable id (movie or episode), with its runtime. */
export function playableSource(
  itemId: string,
): { source: MediaSourceInfo; runtimeTicks: number; remux: boolean } | undefined {
  const movie = FIXTURES.find((f) => f.type === 'Movie' && idFor(`item:${f.title}`) === itemId)
  if (movie) {
    const remux = isRemux(movie)
    return {
      source: mediaSourceFor(`item:${movie.title}`, movie.minutes, remux),
      runtimeTicks: movie.minutes * TICKS,
      remux,
    }
  }
  const episode = findEpisode(itemId)
  if (!episode) return undefined
  return {
    source: mediaSourceFor(
      episodeSeed(episode.fixture, episode.number),
      episode.fixture.minutes,
      false,
    ),
    runtimeTicks: episode.fixture.minutes * TICKS,
    remux: false,
  }
}

export function findFixture(itemId: string): Fixture | undefined {
  return FIXTURES.find((f) => idFor(`item:${f.title}`) === itemId)
}

/** Any playable video id: a movie or an episode. */
export function isPlayableId(itemId: string): boolean {
  return playableSource(itemId) !== undefined
}

export function personName(personId: string): string | undefined {
  for (const f of FIXTURES)
    for (const p of f.people ?? []) if (p.Id === personId) return p.Name ?? undefined
  return undefined
}
