import type { AppConfig, ExternalRef } from '@wtw/core'
import { idFor, imdbFor } from '@wtw/mock-jellyfin'
import { describe, expect, it } from 'vitest'
import type { NightMember } from './routes/night.ts'
import { setup } from './test-harness.ts'

/** Phase 4 server routes: Trakt "fans also liked", onboarding picks, movie night (D58–D61). */

const TRAKT_ENV = { TRAKT_CLIENT_ID: 'test-client', TRAKT_API_URL: 'http://trakt.test' }
const id = (title: string) => idFor(`item:${title}`)

describe('fans also liked (Trakt)', () => {
  it('is off without a client ID, and says so in the config', async () => {
    const { call, login } = setup()
    await login()
    const config = (await (await call('/api/config')).json()) as AppConfig
    expect(config.features.related).toBe(false)
    expect((await call(`/api/related/movie/imdb:${imdbFor('Orbital Drift')}`)).status).toBe(404)
  })

  it('returns Trakt related ids for one title, cached, with a generic client name and the client ID', async () => {
    const { call, login, trakt } = setup({ env: TRAKT_ENV })
    await login()
    const config = (await (await call('/api/config')).json()) as AppConfig
    expect(config.features.related).toBe(true)
    const res = await call(`/api/related/movie/imdb:${imdbFor('Orbital Drift')}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('private, max-age=604800')
    const { related } = (await res.json()) as { related: ExternalRef[] }
    // Same director (Mara Venn) first, then shared genres; non-owned titles come through too (the browser filters).
    expect(related[0]).toEqual({ imdb: 'tt9900001', tmdb: '1001' })
    expect(related.map((r) => r.imdb)).toContain(imdbFor('The Quiet Signal'))
    await call(`/api/related/movie/imdb:${imdbFor('Orbital Drift')}`)
    expect(trakt.requests()).toHaveLength(1)
  })

  it('validates the kind and id, and requires a session', async () => {
    const { call, login } = setup({ env: TRAKT_ENV })
    expect((await call('/api/related/movie/imdb:tt0000001')).status).toBe(401)
    await login()
    expect((await call('/api/related/book/imdb:tt0000001')).status).toBe(400)
    expect((await call('/api/related/movie/imdb:..%2F..%2Fusers')).status).toBe(400)
    expect((await call('/api/related/movie/tmdb:12a')).status).toBe(400)
  })

  it('rejects a bad TRAKT_CLIENT_ID at boot', () => {
    expect(() => setup({ env: { TRAKT_CLIENT_ID: 'bad id with spaces' } })).toThrow(
      /TRAKT_CLIENT_ID/,
    )
  })
})

describe('onboarding picks', () => {
  it('stores the titles a user enjoyed in their Jellyfin preferences, next to "not interested"', async () => {
    const { call, login } = setup()
    await login('bob', 'bob')
    await call(`/api/prefs/not-interested/${id('Under the Pines')}`, {
      method: 'PUT',
      body: { value: true },
    })
    const res = await call('/api/prefs/liked', {
      method: 'PUT',
      body: { ids: [id('Sintel'), id('Spring')] },
    })
    expect(await res.json()).toEqual({
      notInterested: [id('Under the Pines')],
      liked: [id('Sintel'), id('Spring')],
    })
    expect(await (await call('/api/prefs')).json()).toMatchObject({
      liked: [id('Sintel'), id('Spring')],
    })
    expect(
      (await call('/api/prefs/liked', { method: 'PUT', body: { ids: ['../x'] } })).status,
    ).toBe(400)
    expect(
      (
        await call('/api/prefs/liked', {
          method: 'PUT',
          body: { ids: Array(51).fill(id('Sintel')) },
        })
      ).status,
    ).toBe(400)
  })
})

describe('movie night', () => {
  it("adds a household member with their password on the host's device, without signing the host out", async () => {
    const { call, login, mock } = setup()
    await login()
    const users = (await (await call('/api/night/users')).json()) as {
      users: Array<{ name: string }>
    }
    expect(users.users.map((u) => u.name)).toEqual(['bob', 'carol'])

    const res = await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    expect(await res.json()).toEqual({ guests: [{ id: idFor('user:carol'), name: 'carol' }] })
    // The host's own session still works: the guest got its own DeviceId.
    expect((await call('/api/auth/session')).status).toBe(200)
    expect((await call('/api/library')).status).toBe(200)
    expect(mock.activeTokens()).toBe(2)
    // Members can't be picked twice.
    const after = (await (await call('/api/night/users')).json()) as {
      users: Array<{ name: string }>
    }
    expect(after.users.map((u) => u.name)).toEqual(['bob'])
  })

  it('adds a member through Quick Connect approved in their own Jellyfin app', async () => {
    const { call, login } = setup()
    await login()
    const start = await call('/api/night/guests/quick-connect', { method: 'POST' })
    expect(await start.json()).toMatchObject({ code: expect.stringMatching(/^\d{6}$/) })
    // The mock approves Quick Connect for alice after one poll; here alice is the host, which is refused.
    await call('/api/night/guests/quick-connect/poll', { method: 'POST' })
    const done = await call('/api/night/guests/quick-connect/poll', { method: 'POST' })
    expect(done.status).toBe(409)
    expect(await done.json()).toEqual({ error: 'already_host' })
    expect((await call('/api/auth/session')).status).toBe(200)
  })

  it("reads each guest's watch state and preferences with their own token", async () => {
    const { call, login } = setup()
    await login()
    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    const { members } = (await (await call('/api/night/members')).json()) as {
      members: NightMember[]
    }
    expect(members).toHaveLength(1)
    const carol = members[0] as NightMember
    expect(carol.name).toBe('carol')
    const bunny = carol.items.find((item) => item.id === id('Big Buck Bunny'))
    expect(bunny?.userData).toMatchObject({ played: true, favorite: true })
    // alice's history isn't carol's.
    expect(carol.items.find((item) => item.id === id('Orbital Drift'))?.userData.played).toBe(false)
  })

  it('drops a guest whose token was revoked, without signing the host out', async () => {
    const { call, login, mock } = setup()
    await login()
    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    // Every token revoked (e.g. carol changed her password); the host signs in again, carol doesn't.
    mock.revokeAllTokens()
    await login() // the host signs in again; carol's token stays revoked
    const res = await call('/api/night/members')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ members: [], dropped: [idFor('user:carol')] })
    expect((await call('/api/auth/session')).status).toBe(200)
    expect(await (await call('/api/night')).json()).toMatchObject({ guests: [] })
  })

  it('marks a title watched together as played for every guest', async () => {
    const { call, login } = setup()
    await login()
    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    expect((await call(`/api/night/played/${id('Glass Horizon')}`, { method: 'PUT' })).status).toBe(
      204,
    )
    const { members } = (await (await call('/api/night/members')).json()) as {
      members: NightMember[]
    }
    expect(members[0]?.items.find((item) => item.id === id('Glass Horizon'))?.userData.played).toBe(
      true,
    )
  })

  it('revokes guest tokens when the night ends, and when the host signs out', async () => {
    const { call, login, mock } = setup()
    await login()
    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'bob', password: 'bob' },
    })
    expect(mock.activeTokens()).toBe(3)
    await call(`/api/night/guests/${idFor('user:bob')}`, { method: 'DELETE' })
    expect(mock.activeTokens()).toBe(2)
    await call('/api/night', { method: 'DELETE' })
    expect(mock.activeTokens()).toBe(1)

    await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'carol' },
    })
    await call('/api/auth/logout', { method: 'POST' })
    expect(mock.activeTokens()).toBe(0)
  })

  it('refuses wrong guest passwords with the sign-in throttle, and the host as a guest', async () => {
    const { call, login, mock } = setup()
    await login()
    const wrong = await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'carol', password: 'nope' },
    })
    expect(wrong.status).toBe(401)
    const self = await call('/api/night/guests/login', {
      method: 'POST',
      body: { username: 'alice', password: 'alice' },
    })
    expect(self.status).toBe(409)
    expect(mock.activeTokens()).toBe(1)
  })
})
