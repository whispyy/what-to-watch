import {
  decodePrefs,
  encodePrefs,
  mapLibraryItem,
  mapPeople,
  PREFS_CLIENT,
  PREFS_ID,
  toggleNotInterested,
} from '@wtw/core'
import { Hono } from 'hono'
import type { AppEnv, Services } from '../services.ts'

/** Library, title details, local trailers and per-user preferences. All require a session (see app.ts). */

const PAGE_LIMIT = 500
const ITEM_ID = /^[0-9a-fA-F-]{32,36}$/

export function libraryRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  routes.get('/library', async (c) => {
    const start = Math.max(0, Number(c.req.query('start') ?? 0) || 0)
    const limit = Math.min(
      PAGE_LIMIT,
      Math.max(1, Number(c.req.query('limit') ?? PAGE_LIMIT) || PAGE_LIMIT),
    )
    const session = c.get('session')
    const page = await c.get('jellyfin').libraryPage(session.userId, start, limit)
    return c.json({
      items: page.Items.map(mapLibraryItem).filter((item) => item !== null),
      total: page.TotalRecordCount,
      startIndex: page.StartIndex,
    })
  })

  routes.get('/items/:id', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const dto = await c.get('jellyfin').item(c.get('session').userId, id)
    const item = mapLibraryItem(dto)
    if (!item) return c.json({ error: 'not_found' }, 404)
    return c.json({ item, cast: mapPeople(dto.People ?? []) })
  })

  routes.get('/items/:id/local-trailer', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const session = c.get('session')
    const trailers = await c.get('jellyfin').localTrailers(session.userId, id)
    const trailer = trailers[0]
    if (!trailer?.Id) return c.json({ error: 'not_found' }, 404)
    if (services.config.target !== 'vercel') return c.json({ url: `/api/video/${trailer.Id}` })
    // Direct media mode (ADR-001 §3): the browser streams from Jellyfin with the user's token.
    const direct = services.client(
      services.publicUrl(session),
      session.deviceId,
      session.deviceName,
    )
    return c.json({ url: direct.videoStreamUrl(trailer.Id, session.token) })
  })

  routes.get('/prefs', async (c) => {
    const dto = await c
      .get('jellyfin')
      .getPreferences(c.get('session').userId, PREFS_ID, PREFS_CLIENT)
    return c.json(decodePrefs(dto.CustomPrefs))
  })

  routes.put('/prefs/not-interested/:id', async (c) => {
    const id = c.req.param('id')
    if (!ITEM_ID.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const body: unknown = await c.req.json().catch(() => null)
    const value = (body as { value?: unknown } | null)?.value
    if (typeof value !== 'boolean') return c.json({ error: 'invalid_request' }, 400)
    const jellyfin = c.get('jellyfin')
    const userId = c.get('session').userId
    const dto = await jellyfin.getPreferences(userId, PREFS_ID, PREFS_CLIENT)
    const next = toggleNotInterested(decodePrefs(dto.CustomPrefs), id, value)
    await jellyfin.setPreferences(userId, PREFS_ID, PREFS_CLIENT, {
      ...dto,
      Client: PREFS_CLIENT,
      CustomPrefs: encodePrefs(next, dto.CustomPrefs ?? {}),
    })
    return c.json(next)
  })

  return routes
}
