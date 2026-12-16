import { Hono } from 'hono'
import { FIXTURES, imdbFor } from './fixtures.ts'

/**
 * A fake Trakt API (just the endpoints "fans also liked" uses). Related lists favour titles with the same director or
 * studio, then a shared genre, and include a few titles the library doesn't own, like real lists do.
 */

export function createMockTrakt(options: { clientId?: string } = {}) {
  const clientId = options.clientId ?? 'mock'
  const requests: string[] = []
  const app = new Hono()

  app.use('*', async (c, next) => {
    if (c.req.header('trakt-api-key') !== clientId || c.req.header('trakt-api-version') !== '2') {
      return c.json({ error: 'invalid api key' }, 403)
    }
    requests.push(c.req.path)
    return next()
  })

  const entry = (index: number) => {
    const fixture = FIXTURES[index]
    if (!fixture) return null
    return {
      title: fixture.title,
      year: fixture.year,
      ids: {
        trakt: index + 1,
        slug: fixture.title.toLowerCase().replace(/\W+/g, '-'),
        imdb: imdbFor(fixture.title),
        tmdb: null,
      },
    }
  }

  for (const [path, type] of [
    ['/movies/:id/related', 'Movie'],
    ['/shows/:id/related', 'Series'],
  ] as const) {
    app.get(path, (c) => {
      const id = c.req.param('id')
      const index = FIXTURES.findIndex((f, i) => imdbFor(f.title) === id || String(i + 1) === id)
      const seed = FIXTURES[index]
      if (!seed || seed.type !== type) return c.json({ error: 'not found' }, 404)
      const director = (f: (typeof FIXTURES)[number]) =>
        f.people?.find((p) => p.Type === 'Director')?.Id
      const ranked = FIXTURES.map((f, i) => ({ f, i }))
        .filter(({ f, i }) => i !== index && f.type === seed.type)
        .map(({ f, i }) => ({
          i,
          score:
            (director(f) && director(f) === director(seed) ? 3 : 0) +
            (f.studio === seed.studio ? 2 : 0) +
            f.genres.filter((g) => seed.genres.includes(g)).length,
        }))
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score || a.i - b.i)
        .slice(0, 8)
        .map(({ i }) => entry(i))
      const notOwned = [1, 2].map((n) => ({
        title: `Not in the library ${n}`,
        year: 2020,
        ids: { trakt: 9000 + n, slug: `not-owned-${n}`, imdb: `tt990000${n}`, tmdb: 1000 + n },
      }))
      const limit = Number(c.req.query('limit') ?? 10)
      return c.json([notOwned[0], ...ranked, notOwned[1]].slice(0, limit))
    })
  }

  app.get('/search/:source/:id', (c) => c.json([]))

  return Object.assign(app, {
    /** Test helper: paths requested. */
    requests: () => [...requests],
  })
}
