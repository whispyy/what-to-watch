import { type ExternalKind, parseExternalKey } from '@wtw/core'
import { Hono } from 'hono'
import type { AppEnv, Services } from '../services.ts'
import { TraktClient, TraktError } from '../trakt.ts'

/**
 * `GET /api/related/:kind/:key` → `{ related: ExternalRef[] }`: Trakt's "fans also liked" list for one title (D58).
 * Trakt learns the id of that title (one the user watched or liked), never who asked or the rest of the library;
 * the browser maps the answer onto its own library.
 */
export function relatedRoutes(services: Services) {
  const routes = new Hono<AppEnv>()
  const { traktClientId, traktApiUrl, version } = services.config
  const trakt = traktClientId
    ? new TraktClient({
        baseUrl: traktApiUrl,
        clientId: traktClientId,
        version,
        fetch: services.fetch,
      })
    : null

  routes.get('/related/:kind/:key', async (c) => {
    if (!trakt) return c.json({ error: 'related_disabled' }, 404)
    const kind = c.req.param('kind') as ExternalKind
    const parsed = parseExternalKey(c.req.param('key'))
    if ((kind !== 'movie' && kind !== 'series') || !parsed) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    try {
      const related = await trakt.related(kind, parsed.source, parsed.id)
      return c.json({ related }, 200, { 'Cache-Control': 'private, max-age=604800' })
    } catch (error) {
      if (error instanceof TraktError) {
        return c.json({ error: 'related_unavailable' }, 503, {
          'Retry-After': String(error.retryAfter ?? 60),
        })
      }
      throw error
    }
  })

  return routes
}
