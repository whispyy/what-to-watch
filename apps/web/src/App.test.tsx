import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { LibraryItem, PersonRef, PlaybackSession, PlayTarget, SessionView } from '@wtw/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { setMood } from './features/moods/useMoods.ts'
import { setPlayIn, setYoutubeAuto } from './features/player/playbackPrefs.ts'

/** App-level flows against a fake /api: sign in, personalised feed, not interested + undo, title page, sign out. */

const SESSION: SessionView = {
  user: { id: 'u1', name: 'alice' },
  server: { id: 'srv', name: 'Home Jellyfin', publicUrl: 'https://jellyfin.example.com' },
}

const director: PersonRef = { id: 'd1', name: 'Mara Venn', role: 'director' }
const base = {
  genres: ['Science Fiction'],
  tags: ['space station'],
  studios: ['Northlight'],
  providerIds: {},
  images: {},
  trailers: { localCount: 0, youtube: [] },
  runtimeMinutes: 110,
  dateAdded: '2026-01-01T00:00:00Z',
  communityRating: 7.5,
}
const ITEMS: LibraryItem[] = [
  {
    ...base,
    id: 'a1',
    kind: 'movie',
    title: 'Orbital Drift',
    people: [director],
    userData: { played: true, playCount: 1, favorite: false, lastPlayed: '2026-12-01T00:00:00Z' },
  },
  {
    ...base,
    id: 'a2',
    kind: 'movie',
    title: 'The Quiet Signal',
    people: [director],
    userData: { played: true, playCount: 1, favorite: false, lastPlayed: '2026-11-01T00:00:00Z' },
  },
  {
    ...base,
    id: 'b1',
    kind: 'movie',
    title: 'Glass Horizon',
    trailers: { localCount: 0, youtube: ['tFMo3UJ4B4g'] },
    people: [director],
    overview: 'Terraformers on a glass-domed colony.',
    userData: { played: false, playCount: 0, favorite: false },
  },
  {
    ...base,
    id: 'c1',
    kind: 'movie',
    title: 'Best Man Down',
    genres: ['Comedy'],
    tags: ['wedding'],
    studios: ['Sunny'],
    people: [],
    userData: { played: false, playCount: 0, favorite: false },
  },
  // Neutral fillers so Browse has full rows (rows need at least 4 titles).
  ...['North', 'South', 'East', 'West'].map(
    (name): LibraryItem => ({
      ...base,
      id: `f${name}`,
      kind: 'movie',
      title: `${name} Garden`,
      genres: ['Drama'],
      tags: ['garden'],
      studios: ['Indie'],
      people: [],
      userData: { played: false, playCount: 0, favorite: false },
    }),
  ),
]

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const PLAY_TARGET: PlayTarget = {
  id: 'b1',
  kind: 'movie',
  title: 'Glass Horizon',
  runtimeSeconds: 6000,
  resumeSeconds: 1200,
  played: false,
}

const PLAYBACK_SESSION: PlaybackSession = {
  itemId: 'b1',
  mediaSourceId: 'ms1',
  playSessionId: 'ps1',
  playMethod: 'DirectPlay',
  stream: { url: '/api/video/b1?ms=ms1', protocol: 'file' },
  durationSeconds: 6000,
  audioTracks: [{ index: 1, label: 'English - AAC', isDefault: true }],
  subtitleTracks: [
    {
      index: 2,
      label: 'English - SUBRIP',
      isDefault: false,
      isForced: false,
      delivery: 'external',
      url: '/api/subtitles/b1/ms1/2.vtt',
    },
  ],
  audioStreamIndex: 1,
  subtitleStreamIndex: -1,
}

let state: {
  session: SessionView | null
  items: LibraryItem[]
  liked: string[]
  guests: Array<{ id: string; name: string }>
  notInterested: string[]
  sessionRequests: unknown[]
  reports: Array<{ event: string; body: Record<string, unknown>; keepalive?: boolean }>
  clipRequests: string[]
}

beforeEach(() => {
  state = {
    session: null,
    items: ITEMS,
    liked: [],
    guests: [],
    notInterested: [],
    sessionRequests: [],
    reports: [],
    clipRequests: [],
  }
  localStorage.setItem('wtw.locale', 'en')
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(input, 'http://app.test')
      const method = init.method ?? 'GET'
      if (url.pathname === '/api/config') {
        return json({
          target: 'docker',
          version: '0.1.0',
          mediaMode: 'proxy',
          features: { clips: false, backgroundSync: false, related: false, movieNight: true },
          lockedServer: { url: 'https://jellyfin.example.com' },
        })
      }
      if (url.pathname === '/api/auth/session')
        return state.session ? json(state.session) : json({ error: 'unauthenticated' }, 401)
      if (url.pathname === '/api/auth/server') {
        return json({
          url: null,
          locked: true,
          name: 'Home Jellyfin',
          version: '10.11.11',
          quickConnect: true,
        })
      }
      if (url.pathname === '/api/auth/login' && method === 'POST') {
        const body = JSON.parse(String(init.body)) as { password: string }
        if (body.password !== 'secret') return json({ error: 'invalid_credentials' }, 401)
        state.session = SESSION
        return json(SESSION)
      }
      if (url.pathname === '/api/auth/logout') {
        state.session = null
        return new Response(null, { status: 204 })
      }
      if (!state.session) return json({ error: 'unauthenticated' }, 401)
      if (url.pathname === '/api/library')
        return json({ items: state.items, total: state.items.length, startIndex: 0 })
      if (url.pathname === '/api/prefs')
        return json({ notInterested: state.notInterested, liked: state.liked })
      if (url.pathname === '/api/prefs/liked' && method === 'PUT') {
        state.liked = (JSON.parse(String(init.body)) as { ids: string[] }).ids
        return json({ notInterested: state.notInterested, liked: state.liked })
      }
      if (url.pathname === '/api/night' && method === 'GET')
        return json({ guests: state.guests, quickConnect: false })
      if (url.pathname === '/api/night' && method === 'DELETE') {
        state.guests = []
        return new Response(null, { status: 204 })
      }
      if (url.pathname === '/api/night/users')
        return json({ users: [{ id: 'u2', name: 'carol', hasPassword: true }] })
      if (url.pathname === '/api/night/guests/login' && method === 'POST') {
        const body = JSON.parse(String(init.body)) as { username: string; password: string }
        if (body.username !== 'carol' || body.password !== 'carol')
          return json({ error: 'invalid_credentials' }, 401)
        state.guests = [{ id: 'u2', name: 'carol' }]
        return json({ guests: state.guests })
      }
      if (url.pathname === '/api/night/members') {
        // carol has seen the comedy, nothing else.
        return json({
          members: state.guests.map((guest) => ({
            userId: guest.id,
            name: guest.name,
            items: state.items.map((item) => ({
              id: item.id,
              userData: {
                played: item.id === 'c1',
                playCount: item.id === 'c1' ? 1 : 0,
                favorite: false,
              },
            })),
            dismissed: [],
            liked: [],
          })),
          dropped: [],
        })
      }
      const notInterested = /^\/api\/prefs\/not-interested\/(\w+)$/.exec(url.pathname)
      if (notInterested && method === 'PUT') {
        const { value } = JSON.parse(String(init.body)) as { value: boolean }
        const id = notInterested[1] as string
        state.notInterested = value
          ? [...state.notInterested, id]
          : state.notInterested.filter((x) => x !== id)
        return json({ notInterested: state.notInterested })
      }
      if (url.pathname === '/api/items/b1/clip') {
        state.clipRequests.push(url.search)
        return json({
          url: '/api/video/b1?ms=ms1',
          startSeconds: 792,
          durationSeconds: 25,
          mode: 'direct',
        })
      }
      if (url.pathname === '/api/play/b1') return json(PLAY_TARGET)
      if (url.pathname === '/api/play/b1/session' && method === 'POST') {
        state.sessionRequests.push(JSON.parse(String(init.body)))
        return json(PLAYBACK_SESSION)
      }
      const report = /^\/api\/playback\/(start|progress|stopped)$/.exec(url.pathname)
      if (report && method === 'POST') {
        state.reports.push({
          event: report[1] as string,
          body: JSON.parse(String(init.body)),
          keepalive: init.keepalive,
        })
        return new Response(null, { status: 204 })
      }
      const item = /^\/api\/items\/(\w+)$/.exec(url.pathname)
      if (item) {
        const found = ITEMS.find((i) => i.id === item[1])
        return found
          ? json({
              item: found,
              cast: [{ id: 'p1', name: 'Ines Aldana', role: 'actor', character: 'Engineer' }],
            })
          : json({ error: 'not_found' }, 404)
      }
      return json({ error: 'not_found' }, 404)
    }),
  )
})

afterEach(() => {
  cleanup()
  setMood(null)
  vi.unstubAllGlobals()
  localStorage.clear()
  window.history.replaceState(null, '', '/')
})

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  )
}

// Whole-app flows (real timers, the full player) take up to ~4.5 s on a quiet machine: room for a busy one.
describe('App', { timeout: 15_000 }, () => {
  it('signs in with the locked server, warning after a wrong password', async () => {
    renderApp()
    expect(await screen.findByText('Connected to Home Jellyfin')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'alice' } })
    fireEvent.change(screen.getByLabelText('Password', { selector: 'input' }), {
      target: { value: 'nope' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Wrong username or password.')).toBeTruthy()
    expect(screen.getByText(/Jellyfin disables an account/)).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Password', { selector: 'input' }), {
      target: { value: 'secret' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByRole('navigation', { name: 'Main navigation' })).toBeTruthy()
  })

  it('shows a personalised feed with reasons, and hides a title with undo', async () => {
    state.session = SESSION
    renderApp()
    const first = await screen.findByRole('article', { name: 'Glass Horizon' })
    expect(
      within(first).getByText(/Directed by Mara Venn, like (Orbital Drift|The Quiet Signal)/),
    ).toBeTruthy()
    // Plays in the app by default (D55).
    expect(within(first).getByRole('button', { name: 'Play' })).toBeTruthy()
    // Watched titles never appear.
    expect(screen.queryByRole('article', { name: 'Orbital Drift' })).toBeNull()

    fireEvent.click(within(first).getByRole('button', { name: 'Not interested' }))
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Glass Horizon' })).toBeNull())
    expect(state.notInterested).toEqual(['b1'])
    fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
    expect(await screen.findByRole('article', { name: 'Glass Horizon' })).toBeTruthy()
    await waitFor(() => expect(state.notInterested).toEqual([]))
  })

  it('opens a title page with cast, and goes back', async () => {
    state.session = SESSION
    renderApp()
    const first = await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(within(first).getByRole('button', { name: 'Details' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Glass Horizon' })).toBeTruthy()
    expect(await screen.findByText('Ines Aldana')).toBeTruthy()
    expect(window.location.pathname).toBe('/title/b1')
    act(() => screen.getByRole('button', { name: 'Back' }).click())
    await waitFor(() => expect(window.location.pathname).toBe('/'))
  })

  it('in privacy mode, contacts YouTube only after a tap', async () => {
    state.session = SESSION
    setYoutubeAuto(false)
    try {
      renderApp()
      const card = await screen.findByRole('article', { name: 'Glass Horizon' })
      const gate = await within(card).findByRole('button', { name: 'Play trailer (YouTube)' })
      // No YouTube player (and so no request to YouTube) exists before consent.
      expect(card.querySelector('[data-youtube-player]')).toBeNull()
      fireEvent.click(gate)
      await waitFor(() => expect(card.querySelector('[data-youtube-player]')).not.toBeNull())
      expect(within(card).queryByRole('button', { name: 'Play trailer (YouTube)' })).toBeNull()
    } finally {
      setYoutubeAuto(true)
    }
  })

  it('switches a feed card between its trailer and a scene from the film (D63)', async () => {
    state.session = SESSION
    setYoutubeAuto(false) // the trailer side shows our own gate, so nothing loads from YouTube here
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    try {
      renderApp()
      const card = await screen.findByRole('article', { name: 'Glass Horizon' })
      const trailer = within(card).getByRole('radio', { name: 'Trailer' })
      const scene = within(card).getByRole('radio', { name: 'Scene from the film' })
      expect(within(card).getByRole('radiogroup', { name: 'Preview' })).toBeTruthy()
      expect(trailer.getAttribute('aria-checked')).toBe('true')
      await within(card).findByRole('button', { name: 'Play trailer (YouTube)' })
      // A working trailer never asks Jellyfin for a clip (D6).
      expect(state.clipRequests).toEqual([])

      fireEvent.click(scene)
      await waitFor(() => expect(card.querySelector('video')).not.toBeNull())
      expect(card.querySelector('video')?.getAttribute('src')).toBe('/api/video/b1?ms=ms1#t=792')
      expect(state.clipRequests).toEqual(['?lang=en'])
      expect(scene.getAttribute('aria-checked')).toBe('true')
      expect(within(card).queryByRole('button', { name: 'Play trailer (YouTube)' })).toBeNull()

      fireEvent.click(trailer)
      await within(card).findByRole('button', { name: 'Play trailer (YouTube)' })
      expect(card.querySelector('video')).toBeNull()
      expect(trailer.getAttribute('aria-checked')).toBe('true')
    } finally {
      setYoutubeAuto(true)
    }
  })

  it('offers both the trailer and a scene on the title page, then a switch while one plays', async () => {
    state.session = SESSION
    setYoutubeAuto(false)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    try {
      window.history.replaceState(null, '', '/title/b1')
      renderApp()
      await screen.findByRole('heading', { level: 1, name: 'Glass Horizon' })
      expect(screen.getByRole('button', { name: 'Trailer' })).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Scene from the film' }))

      const group = await screen.findByRole('radiogroup', { name: 'Preview' })
      expect(
        within(group)
          .getByRole('radio', { name: 'Scene from the film' })
          .getAttribute('aria-checked'),
      ).toBe('true')
      await waitFor(() =>
        expect(document.querySelector('video')?.getAttribute('src')).toBe(
          '/api/video/b1?ms=ms1#t=792',
        ),
      )
      // The buttons gave way to the switch.
      expect(screen.queryByRole('button', { name: 'Trailer' })).toBeNull()

      fireEvent.click(within(group).getByRole('radio', { name: 'Trailer' }))
      await screen.findByRole('button', { name: 'Play trailer (YouTube)' })
      expect(document.querySelector('video')).toBeNull()
    } finally {
      setYoutubeAuto(true)
    }
  })

  it('runs the on-device recommendation check from Me', async () => {
    state.session = SESSION
    renderApp()
    await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run the check' }))
    expect(await screen.findByText(/of your last 2 watches were in our top 20\./)).toBeTruthy()
    expect(screen.getByText(/Random picks: about \d+\. Highest rated first: \d+\./)).toBeTruthy()
  })

  it('opens a hover preview on desktop after resting on a poster, but not for touch', async () => {
    state.session = SESSION
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: fine'),
      addEventListener() {},
      removeEventListener() {},
    }))
    renderApp()
    await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    const [poster] = await screen.findAllByRole('button', { name: /^Best Man Down/ })
    const zone = poster?.parentElement as HTMLElement

    fireEvent.pointerEnter(zone, { pointerType: 'touch' })
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(screen.queryByRole('group', { name: 'Best Man Down' })).toBeNull()

    fireEvent.pointerEnter(zone, { pointerType: 'mouse' })
    const card = await screen.findByRole('group', { name: 'Best Man Down' })
    expect(within(card).getByRole('button', { name: 'Play' })).toBeTruthy()

    fireEvent.pointerLeave(zone, { pointerType: 'mouse' })
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Best Man Down' })).toBeNull())
  })

  it('opens the installed app offline with the last known session instead of an error', async () => {
    localStorage.setItem('wtw.session', JSON.stringify(SESSION))
    localStorage.setItem(
      'wtw.config',
      JSON.stringify({
        target: 'docker',
        version: '0.1.0',
        mediaMode: 'proxy',
        features: { clips: true, backgroundSync: false },
        lockedServer: null,
      }),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))),
    )
    renderApp()
    expect(await screen.findByRole('navigation', { name: 'Main navigation' })).toBeTruthy()
  })

  it('searches the library instantly and signs out', async () => {
    state.session = SESSION
    renderApp()
    await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'mara' } })
    expect(await screen.findByRole('button', { name: 'Glass Horizon' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Best Man Down' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('Sign in with Jellyfin')).toBeTruthy()
  })
  it('opens Jellyfin instead when the device is set to play there', async () => {
    state.session = SESSION
    setPlayIn('jellyfin')
    try {
      renderApp()
      const first = await screen.findByRole('article', { name: 'Glass Horizon' })
      expect(within(first).getByRole('link', { name: 'Play' }).getAttribute('href')).toBe(
        'https://jellyfin.example.com/web/#/details?id=b1&serverId=srv',
      )
    } finally {
      setPlayIn('app')
    }
  })

  it('plays in the app from the resume point and reports progress to Jellyfin', async () => {
    state.session = SESSION
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {})
    renderApp()
    const first = await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(within(first).getByRole('button', { name: 'Play' }))

    const player = await screen.findByRole('region', { name: 'Video player' })
    expect(window.location.pathname).toBe('/watch/b1')
    // No tab bar over the film.
    expect(screen.queryByRole('navigation', { name: 'Main navigation' })).toBeNull()
    expect(within(player).getByRole('heading', { name: 'Glass Horizon' })).toBeTruthy()

    // The server got this browser's capabilities (it builds the Jellyfin DeviceProfile from them).
    await waitFor(() => expect(state.sessionRequests).toHaveLength(1))
    expect(state.sessionRequests[0]).toMatchObject({ capabilities: { hls: expect.any(Boolean) } })
    const video = player.querySelector('video') as HTMLVideoElement
    await waitFor(() => expect(video.getAttribute('src')).toBe('/api/video/b1?ms=ms1'))
    await waitFor(() => expect(play).toHaveBeenCalled())
    // External subtitles are side tracks the browser can switch instantly.
    expect(video.querySelector('track')?.getAttribute('src')).toBe('/api/subtitles/b1/ms1/2.vtt')

    // Resume: once the metadata is known, playback jumps to the saved position.
    fireEvent(video, new Event('loadedmetadata'))
    expect(video.currentTime).toBe(1200)

    fireEvent(video, new Event('playing'))
    await waitFor(() => expect(state.reports.map((r) => r.event)).toEqual(['start']))
    expect(state.reports[0]?.body).toMatchObject({
      itemId: 'b1',
      playSessionId: 'ps1',
      playMethod: 'DirectPlay',
      positionSeconds: 1200,
    })

    fireEvent.click(within(player).getByRole('button', { name: 'Audio and subtitles' }))
    const sheet = await screen.findByRole('dialog', { name: 'Audio and subtitles' })
    expect(within(sheet).getByRole('radio', { name: 'Off' }).getAttribute('aria-checked')).toBe(
      'true',
    )
    fireEvent.click(within(sheet).getByRole('radio', { name: 'English - SUBRIP' }))
    await waitFor(() =>
      expect(state.reports.at(-1)).toMatchObject({
        event: 'progress',
        body: { event: 'subtitletrackchange', subtitleStreamIndex: 2 },
      }),
    )
    // Still the same stream: subtitles switched without a new playback session.
    expect(state.sessionRequests).toHaveLength(1)
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }))

    // Leaving stops the session with the position, as a request that survives the page.
    fireEvent.click(within(player).getByRole('button', { name: 'Close player' }))
    await waitFor(() => expect(state.reports.at(-1)?.event).toBe('stopped'))
    expect(state.reports.at(-1)).toMatchObject({
      keepalive: true,
      body: { positionSeconds: 1200 },
    })
    expect(await screen.findByRole('navigation', { name: 'Main navigation' })).toBeTruthy()
  })
  it('asks a brand-new user for a few titles they enjoyed, then personalises the feed', async () => {
    state.session = SESSION
    const unplayed = { played: false, playCount: 0, favorite: false }
    state.items = ITEMS.map((item) => ({ ...item, images: { primary: 'p' }, userData: unplayed }))
    renderApp()
    expect(await screen.findByRole('heading', { name: 'What have you enjoyed?' })).toBeTruthy()
    const pick = screen.getByRole('button', { name: 'Orbital Drift' })
    fireEvent.click(pick)
    expect(pick.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Done (1)' }))
    await waitFor(() => expect(state.liked).toEqual(['a1']))
    // A picked title is a taste signal, never a suggestion: same director first, the pick itself gone.
    const first = await screen.findByRole('article', { name: 'The Quiet Signal' })
    expect(first).toBeTruthy()
    expect(screen.queryByRole('article', { name: 'Orbital Drift' })).toBeNull()
  })

  it('lets a new user skip the picker', async () => {
    state.session = SESSION
    const unplayed = { played: false, playCount: 0, favorite: false }
    state.items = ITEMS.map((item) => ({ ...item, images: { primary: 'p' }, userData: unplayed }))
    renderApp()
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }))
    expect(await screen.findAllByRole('article')).not.toHaveLength(0)
    expect(state.liked).toEqual([])
  })

  it('filters Browse by mood', async () => {
    state.session = SESSION
    // Make the four fillers comedies: "Funny" then has enough unwatched titles to be offered.
    state.items = ITEMS.map((item) =>
      item.id.startsWith('f') ? { ...item, genres: ['Comedy'] } : item,
    )
    renderApp()
    await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    const moods = await screen.findByRole('group', { name: 'Mood' })
    fireEvent.click(within(moods).getByRole('button', { name: 'Funny' }))
    const grid = await screen.findByRole('region', { name: 'Funny' })
    const titles = within(grid)
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label')?.split(',')[0])
    expect(titles.sort()).toEqual([
      'Best Man Down',
      'East Garden',
      'North Garden',
      'South Garden',
      'West Garden',
    ])
    fireEvent.click(within(moods).getByRole('button', { name: 'Everything' }))
    expect(await screen.findByRole('heading', { name: 'Glass Horizon' })).toBeTruthy()
  })

  it('picks and clears a mood from the button in a feed card’s top bar', async () => {
    state.session = SESSION
    state.items = ITEMS.map((item) =>
      item.id.startsWith('f') ? { ...item, genres: ['Comedy'] } : item,
    )
    renderApp()
    const card = await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(within(card).getByRole('button', { name: 'Mood' }))
    const sheet = await screen.findByRole('dialog', { name: 'Pick a mood' })
    fireEvent.click(within(sheet).getByRole('radio', { name: 'Funny' }))
    const [first] = await screen.findAllByRole('article', { name: /Best Man Down|Garden/ })
    const clear = within(first as HTMLElement).getByRole('button', { name: 'Clear mood Funny' })
    expect(screen.queryByRole('article', { name: 'Glass Horizon' })).toBeNull()
    fireEvent.click(clear)
    expect(await screen.findByRole('article', { name: 'Glass Horizon' })).toBeTruthy()
  })

  it('runs a movie night: add a member with their password, get picks for both, end it', async () => {
    state.session = SESSION
    renderApp()
    await screen.findByRole('article', { name: 'Glass Horizon' })
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Movie night' }))
    expect(await screen.findByRole('heading', { name: 'Movie night' })).toBeTruthy()
    expect(screen.getByText(/Add who’s watching with you/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Add someone' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add someone' })
    fireEvent.click(await within(sheet).findByRole('button', { name: 'carol' }))
    expect((within(sheet).getByLabelText('Username') as HTMLInputElement).value).toBe('carol')
    fireEvent.change(within(sheet).getByLabelText('Password', { selector: 'input' }), {
      target: { value: 'carol' },
    })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Join' }))
    await waitFor(() => expect(state.guests).toHaveLength(1))

    const pick = await screen.findByRole('article', { name: 'Glass Horizon' })
    expect(within(pick).getByText(/^You: \d+%$/)).toBeTruthy()
    expect(within(pick).getByText(/^carol: \d+%$/)).toBeTruthy()
    // carol already saw the comedy: if it shows at all, it says so.
    const comedy = screen.queryByRole('article', { name: 'Best Man Down' })
    if (comedy) expect(within(comedy).getByText('carol has seen it')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'End movie night' }))
    await waitFor(() => expect(state.guests).toEqual([]))
    expect(await screen.findByText(/Add who’s watching with you/)).toBeTruthy()
  })
})
