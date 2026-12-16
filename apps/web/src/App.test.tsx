import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { LibraryItem, PersonRef, SessionView } from '@wtw/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.tsx'
import { setYoutubeAuto } from './features/player/playbackPrefs.ts'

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

let state: { session: SessionView | null; notInterested: string[] }

beforeEach(() => {
  state = { session: null, notInterested: [] }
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
          features: { clips: false, backgroundSync: false },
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
        return json({ items: ITEMS, total: ITEMS.length, startIndex: 0 })
      if (url.pathname === '/api/prefs') return json({ notInterested: state.notInterested })
      const notInterested = /^\/api\/prefs\/not-interested\/(\w+)$/.exec(url.pathname)
      if (notInterested && method === 'PUT') {
        const { value } = JSON.parse(String(init.body)) as { value: boolean }
        const id = notInterested[1] as string
        state.notInterested = value
          ? [...state.notInterested, id]
          : state.notInterested.filter((x) => x !== id)
        return json({ notInterested: state.notInterested })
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

describe('App', () => {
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
    expect(within(first).getByRole('link', { name: 'Play' }).getAttribute('href')).toBe(
      'https://jellyfin.example.com/web/#/details?id=b1&serverId=srv',
    )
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
    expect(within(card).getByRole('link', { name: 'Play' })).toBeTruthy()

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
})
