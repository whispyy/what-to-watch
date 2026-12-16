import { randomBytes } from 'node:crypto'
import type { AuthenticationResult, BaseItemDto, DisplayPreferencesDto } from '@wtw/core'
import { type Context, Hono } from 'hono'
import {
  buildItems,
  findFixture,
  firstEpisodeOf,
  idFor,
  isPlayableId,
  personName,
  SERVER_ID,
  USERS,
} from './fixtures.ts'
import { backdropSvg, personSvg, posterSvg } from './svg.ts'

/**
 * A fake Jellyfin 10.11 server implementing exactly the endpoints what-to-watch calls.
 * Behaves like the real one where it matters: MediaBrowser header parsing, token auth, 3-strike lockout,
 * Quick Connect, per-client DisplayPreferences, anonymous images, Range-aware video streams.
 */

export interface MockJellyfinOptions {
  now?: () => number
  /** Quick Connect requests are auto-approved (for `alice`) after this many polls. */
  quickConnectApproveAfter?: number
  /** Reported server version (to test the minimum-version check). */
  version?: string
  /** Bytes served for every video stream. Defaults to 4 KB of fake data (players will fail and fall back). */
  videoBytes?: Uint8Array<ArrayBuffer>
}

const LOCKOUT_AFTER = 3
/** One fictional title has a (fake-bytes) local trailer, to exercise the local-trailer path. */
const LOCAL_TRAILER_TITLE = 'Glass Horizon'
const LOCAL_TRAILER_ID = idFor('trailer:Glass Horizon')
const FAKE_VIDEO = new Uint8Array(4096).map((_, i) => i % 256)

export function createMockJellyfin(options: MockJellyfinOptions = {}) {
  const now = options.now ?? Date.now
  const approveAfter = options.quickConnectApproveAfter ?? 2
  const tokens = new Map<string, { userId: string; deviceId: string }>()
  const failures = new Map<string, number>()
  const prefs = new Map<string, DisplayPreferencesDto>()
  const quickConnect = new Map<string, { code: string; polls: number; approved: boolean }>()
  const transcodeRequests: string[] = []
  const video = options.videoBytes ?? FAKE_VIDEO

  const app = new Hono()

  function parseAuth(c: Context): Record<string, string> | null {
    const header = c.req.header('Authorization')
    if (!header?.startsWith('MediaBrowser ')) return null
    const fields: Record<string, string> = {}
    for (const match of header.matchAll(/(\w+)="([^"]*)"/g)) {
      fields[match[1] as string] = decodeURIComponent(match[2] as string)
    }
    return fields
  }

  /** Every request from a client must identify itself (Jellyfin rejects incomplete headers). */
  function requireClient(c: Context): Record<string, string> | Response {
    const fields = parseAuth(c)
    if (!fields?.Client || !fields.Device || !fields.DeviceId || !fields.Version) {
      return c.text('Invalid authorization header', 400)
    }
    return fields
  }

  function requireUser(c: Context): { userId: string; name: string } | Response {
    const fields = parseAuth(c)
    const token = fields?.Token ?? c.req.query('ApiKey')
    const session = token ? tokens.get(token) : undefined
    if (!session) return c.text('Unauthorized', 401)
    const user = USERS.find((u) => u.id === session.userId)
    return user ? { userId: user.id, name: user.name } : c.text('Unauthorized', 401)
  }

  function authenticate(userId: string, deviceId: string): AuthenticationResult {
    // Like Jellyfin: re-authenticating the same device revokes its previous token.
    for (const [token, session] of tokens) if (session.deviceId === deviceId) tokens.delete(token)
    const token = randomBytes(16).toString('hex')
    tokens.set(token, { userId, deviceId })
    const user = USERS.find((u) => u.id === userId)
    return {
      User: { Id: userId, Name: user?.name ?? null, ServerId: SERVER_ID },
      AccessToken: token,
      ServerId: SERVER_ID,
    }
  }

  function userItems(userName: string): BaseItemDto[] {
    return buildItems(userName, now()).map((item) =>
      item.Name === LOCAL_TRAILER_TITLE ? { ...item, LocalTrailerCount: 1 } : item,
    )
  }

  app.get('/System/Info/Public', (c) =>
    c.json({
      ServerName: 'Mock Jellyfin',
      Version: options.version ?? '10.11.11',
      ProductName: 'Jellyfin Server',
      Id: SERVER_ID,
      StartupWizardCompleted: true,
    }),
  )

  app.post('/Users/AuthenticateByName', async (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const body = await c.req.json<{ Username?: string; Pw?: string }>()
    const user = USERS.find((u) => u.name.toLowerCase() === (body.Username ?? '').toLowerCase())
    if (!user) return c.text('Error processing request.', 401)
    if ((failures.get(user.id) ?? 0) >= LOCKOUT_AFTER)
      return c.text('User account has been disabled.', 401)
    if (user.password !== body.Pw) {
      failures.set(user.id, (failures.get(user.id) ?? 0) + 1)
      return c.text('Error processing request.', 401)
    }
    failures.delete(user.id)
    return c.json(authenticate(user.id, client.DeviceId as string))
  })

  app.get('/QuickConnect/Enabled', (c) => c.json(true))

  app.post('/QuickConnect/Initiate', (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const secret = randomBytes(16).toString('hex')
    const code = String(100000 + (randomBytes(3).readUIntBE(0, 3) % 900000))
    quickConnect.set(secret, { code, polls: 0, approved: false })
    return c.json({ Authenticated: false, Secret: secret, Code: code })
  })

  app.get('/QuickConnect/Connect', (c) => {
    const entry = quickConnect.get(c.req.query('secret') ?? '')
    if (!entry) return c.text('Unknown secret', 404)
    entry.polls++
    if (entry.polls > approveAfter) entry.approved = true
    return c.json({
      Authenticated: entry.approved,
      Secret: c.req.query('secret'),
      Code: entry.code,
    })
  })

  app.post('/Users/AuthenticateWithQuickConnect', async (c) => {
    const client = requireClient(c)
    if (client instanceof Response) return client
    const { Secret } = await c.req.json<{ Secret?: string }>()
    const entry = quickConnect.get(Secret ?? '')
    if (!entry?.approved) return c.text('Unauthorized', 401)
    quickConnect.delete(Secret as string)
    return c.json(authenticate(USERS[0].id, client.DeviceId as string))
  })

  app.post('/Sessions/Logout', (c) => {
    const token = parseAuth(c)?.Token
    if (!token || !tokens.has(token)) return c.text('Unauthorized', 401)
    tokens.delete(token)
    return c.body(null, 204)
  })

  app.get('/Users/Me', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    return c.json({ Id: user.userId, Name: user.name, ServerId: SERVER_ID })
  })

  app.get('/Items', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const ids = c.req.query('ids')?.split(',')
    const types = (c.req.query('includeItemTypes') ?? 'Movie,Series').split(',')
    const all = userItems(user.name).filter((item) =>
      ids ? ids.includes(item.Id) : types.includes(item.Type as string),
    )
    const start = Number(c.req.query('startIndex') ?? 0)
    const limit = Number(c.req.query('limit') ?? all.length)
    return c.json({
      Items: all.slice(start, start + limit),
      TotalRecordCount: all.length,
      StartIndex: start,
    })
  })

  app.get('/Items/:id', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const item = userItems(user.name).find((i) => i.Id === c.req.param('id'))
    return item ? c.json(item) : c.text('Not found', 404)
  })

  app.get('/Items/:id/LocalTrailers', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const fixture = findFixture(c.req.param('id'))
    if (fixture?.title !== LOCAL_TRAILER_TITLE) return c.json([])
    return c.json([
      { Id: LOCAL_TRAILER_ID, Name: `${LOCAL_TRAILER_TITLE} (Trailer)`, Type: 'Trailer' },
    ])
  })

  // Images are anonymous in Jellyfin.
  app.get('/Items/:id/Images/:type', (c) => {
    const id = c.req.param('id')
    const type = c.req.param('type')
    const fixture = findFixture(id)
    let svg: string | undefined
    if (fixture && type === 'Primary') svg = posterSvg(fixture.title, `${fixture.year}`)
    else if (fixture && (type === 'Backdrop' || type === 'Thumb')) svg = backdropSvg(fixture.title)
    else if (!fixture && type === 'Primary') {
      const name = personName(id)
      if (name) svg = personSvg(name)
    }
    if (!svg) return c.text('Not found', 404)
    return c.body(svg, 200, {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
    })
  })

  app.get('/Shows/:id/Episodes', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const fixture = findFixture(c.req.param('id'))
    if (fixture?.type !== 'Series') return c.text('Not found', 404)
    const items = c.req.query('season') === '1' ? [firstEpisodeOf(fixture)] : []
    return c.json({ Items: items, TotalRecordCount: items.length, StartIndex: 0 })
  })

  // Static streams (trailers, direct-play clips) with Range support, like Jellyfin.
  app.get('/Videos/:id/stream', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const id = c.req.param('id')
    if (id !== LOCAL_TRAILER_ID && !isPlayableId(id)) return c.text('Not found', 404)
    const range = /^bytes=(\d+)-(\d*)$/.exec(c.req.header('Range') ?? '')
    if (!range) {
      return c.body(video, 200, {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(video.length),
      })
    }
    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), video.length - 1) : video.length - 1
    return c.body(video.slice(start, end + 1), 206, {
      'Content-Type': 'video/mp4',
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${video.length}`,
      'Content-Length': String(end - start + 1),
    })
  })

  // "Transcoded" progressive MP4: the mock just checks the request shape and returns the same bytes.
  app.get('/Videos/:id/stream.mp4', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    if (!isPlayableId(c.req.param('id'))) return c.text('Not found', 404)
    if (
      c.req.query('static') !== 'false' ||
      !c.req.query('startTimeTicks') ||
      !c.req.query('mediaSourceId')
    ) {
      return c.text('Bad transcode request', 400)
    }
    transcodeRequests.push(c.req.url)
    return c.body(video, 200, { 'Content-Type': 'video/mp4' })
  })

  app.get('/DisplayPreferences/:id', (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const client = c.req.query('client')
    if (!client) return c.text('client is required', 400)
    const key = `${user.userId}:${client}:${c.req.param('id')}`
    return c.json(
      prefs.get(key) ?? {
        Id: c.req.param('id'),
        Client: client,
        CustomPrefs: {},
        SortBy: 'SortName',
        RememberIndexing: false,
        PrimaryImageHeight: 0,
        PrimaryImageWidth: 0,
        ScrollDirection: 'Horizontal',
        ShowBackdrop: true,
        RememberSorting: false,
        SortOrder: 'Ascending',
        ShowSidebar: false,
      },
    )
  })

  app.post('/DisplayPreferences/:id', async (c) => {
    const user = requireUser(c)
    if (user instanceof Response) return user
    const client = c.req.query('client')
    if (!client) return c.text('client is required', 400)
    prefs.set(
      `${user.userId}:${client}:${c.req.param('id')}`,
      await c.req.json<DisplayPreferencesDto>(),
    )
    return c.body(null, 204)
  })

  app.notFound((c) => c.text(`Mock Jellyfin: no route for ${c.req.method} ${c.req.path}`, 404))

  return Object.assign(app, {
    /** Test helper: number of live tokens. */
    activeTokens: () => tokens.size,
    /** Test helper: simulates an admin revoking every session (e.g. password change). */
    revokeAllTokens: () => tokens.clear(),
    /** Test helper: URLs of the transcode requests received. */
    transcodeRequests: () => [...transcodeRequests],
  })
}

export { FIXTURES, firstEpisodeOf, idFor, SERVER_ID, USERS } from './fixtures.ts'
export const MOCK_LOCAL_TRAILER_ID = LOCAL_TRAILER_ID
