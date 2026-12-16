import {
  type AuthenticationResult,
  decodePrefs,
  type ItemUserData,
  type JellyfinClient,
  JellyfinError,
  mapLibraryItem,
  PREFS_CLIENT,
  PREFS_ID,
} from '@wtw/core'
import { type Context, Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { COOKIE, clientIp, cookieOptions } from '../http.ts'
import type { AppEnv, Services } from '../services.ts'
import { randomToken, type Session } from '../session.ts'

/**
 * Movie night (D60): other household members join on the host's device, by approving Quick Connect in their own
 * Jellyfin app or typing their password. Their tokens live only in a sealed, httpOnly cookie for 8 hours, under
 * their own DeviceId (re-using the host's would revoke the host's token), and are revoked when the night ends.
 * The server stays stateless, so this works the same on Docker and Vercel.
 */

interface NightGuest {
  userId: string
  name: string
  token: string
  deviceId: string
}

interface NightState {
  v: 1
  /** Host user id and server: a night never leaks into another account's session on the same browser. */
  host: string
  serverUrl: string
  guests: NightGuest[]
}

interface NightQuickConnect {
  host: string
  secret: string
  deviceId: string
}

export interface NightMember {
  userId: string
  name: string
  items: Array<{ id: string; userData: ItemUserData }>
  dismissed: string[]
  liked: string[]
}

const NIGHT_MAX_AGE = 8 * 3600
const QUICK_CONNECT_MAX_AGE = 5 * 60
const MAX_GUESTS = 5
const PAGE = 500

export async function readNight(
  services: Services,
  c: Context,
  session: Session,
): Promise<NightState> {
  const sealer = await services.sealer
  const state = await sealer.unseal<NightState>(getCookie(c, COOKIE.night))
  return state?.v === 1 && state.host === session.userId && state.serverUrl === session.serverUrl
    ? state
    : { v: 1, host: session.userId, serverUrl: session.serverUrl, guests: [] }
}

async function writeNight(services: Services, c: Context, state: NightState) {
  if (state.guests.length === 0) {
    deleteCookie(c, COOKIE.night, { path: '/' })
    return
  }
  const sealer = await services.sealer
  setCookie(
    c,
    COOKIE.night,
    await sealer.seal(state, NIGHT_MAX_AGE),
    cookieOptions(c, NIGHT_MAX_AGE),
  )
}

function guestDeviceName(session: Session): string {
  return `Movie night · ${session.deviceName}`
}

function guestClient(
  services: Services,
  session: Session,
  guest: Pick<NightGuest, 'deviceId'> & { token?: string },
) {
  return services.client(session.serverUrl, guest.deviceId, guestDeviceName(session), guest.token)
}

/** Revokes guest tokens; failures (already revoked, server down) don't matter. */
async function revoke(services: Services, session: Session, guests: readonly NightGuest[]) {
  await Promise.all(
    guests.map((guest) =>
      guestClient(services, session, guest)
        .logout()
        .catch(() => {}),
    ),
  )
}

/** Ends the night for a signing-out host. */
export async function endNight(services: Services, c: Context, session: Session) {
  const state = await readNight(services, c, session)
  await revoke(services, session, state.guests)
  deleteCookie(c, COOKIE.night, { path: '/' })
  deleteCookie(c, COOKIE.nightQuickConnect, { path: '/' })
}

export function nightRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  async function addGuest(c: Context<AppEnv>, auth: AuthenticationResult, deviceId: string) {
    const session = c.get('session')
    const userId = auth.User?.Id
    if (!auth.AccessToken || !userId) throw new JellyfinError('bad-response', 'No token')
    const guest: NightGuest = {
      userId,
      name: auth.User.Name ?? 'Guest',
      token: auth.AccessToken,
      deviceId,
    }
    if (userId === session.userId) {
      await revoke(services, session, [guest])
      return c.json({ error: 'already_host' }, 409)
    }
    const state = await readNight(services, c, session)
    const previous = state.guests.filter((g) => g.userId === userId)
    const others = state.guests.filter((g) => g.userId !== userId)
    if (others.length >= MAX_GUESTS) {
      await revoke(services, session, [guest])
      return c.json({ error: 'too_many_guests' }, 409)
    }
    await revoke(services, session, previous)
    state.guests = [...others, guest]
    await writeNight(services, c, state)
    return c.json({ guests: state.guests.map(({ userId: id, name }) => ({ id, name })) })
  }

  routes.get('/night', async (c) => {
    const session = c.get('session')
    const state = await readNight(services, c, session)
    return c.json({
      guests: state.guests.map(({ userId, name }) => ({ id: userId, name })),
      quickConnect: await c.get('jellyfin').quickConnectEnabled(),
    })
  })

  /** Who can join: users listed on Jellyfin's sign-in screen, minus the host and current guests. */
  routes.get('/night/users', async (c) => {
    const session = c.get('session')
    const state = await readNight(services, c, session)
    const taken = new Set([session.userId, ...state.guests.map((g) => g.userId)])
    const users = await c
      .get('jellyfin')
      .publicUsers()
      .catch(() => [])
    return c.json({
      users: users
        .filter((u) => u.Id && !taken.has(u.Id))
        .map((u) => ({ id: u.Id, name: u.Name ?? '', hasPassword: u.HasPassword !== false })),
    })
  })

  routes.post('/night/guests/login', async (c) => {
    const body: unknown = await c.req.json().catch(() => null)
    const { username, password } = (body ?? {}) as { username?: unknown; password?: unknown }
    if (
      typeof username !== 'string' ||
      !username.trim() ||
      username.length > 128 ||
      typeof password !== 'string' ||
      password.length > 1024
    ) {
      return c.json({ error: 'invalid_request' }, 400)
    }
    // Same throttle as sign-in: Jellyfin disables an account after a few wrong passwords.
    const key = `${clientIp(c)}:${username.trim().toLowerCase()}`
    const retryAfter = services.limiter.retryAfterSeconds(key)
    if (retryAfter > 0) {
      return c.json({ error: 'rate_limited', retryAfter }, 429, {
        'Retry-After': String(retryAfter),
      })
    }
    const session = c.get('session')
    const deviceId = `${session.deviceId}-night-${randomToken(6)}`
    let auth: AuthenticationResult
    try {
      auth = await guestClient(services, session, { deviceId }).authenticateByName(
        username.trim(),
        password,
      )
    } catch (error) {
      if (error instanceof JellyfinError && error.code === 'unauthorized') {
        services.limiter.fail(key)
        return c.json({ error: 'invalid_credentials' }, 401)
      }
      throw error
    }
    services.limiter.succeed(key)
    return addGuest(c, auth, deviceId)
  })

  routes.post('/night/guests/quick-connect', async (c) => {
    const session = c.get('session')
    const deviceId = `${session.deviceId}-night-${randomToken(6)}`
    const client = guestClient(services, session, { deviceId })
    if (!(await client.quickConnectEnabled()))
      return c.json({ error: 'quick_connect_disabled' }, 400)
    const initiated = await client.quickConnectInitiate()
    const sealer = await services.sealer
    setCookie(
      c,
      COOKIE.nightQuickConnect,
      await sealer.seal(
        { host: session.userId, secret: initiated.Secret, deviceId } satisfies NightQuickConnect,
        QUICK_CONNECT_MAX_AGE,
      ),
      cookieOptions(c, QUICK_CONNECT_MAX_AGE),
    )
    return c.json({ code: initiated.Code, expiresIn: QUICK_CONNECT_MAX_AGE })
  })

  routes.post('/night/guests/quick-connect/poll', async (c) => {
    const session = c.get('session')
    const sealer = await services.sealer
    const pending = await sealer.unseal<NightQuickConnect>(getCookie(c, COOKIE.nightQuickConnect))
    if (!pending || pending.host !== session.userId) return c.json({ error: 'expired' }, 410)
    const client = guestClient(services, session, { deviceId: pending.deviceId })
    const status = await client.quickConnectState(pending.secret)
    if (!status.Authenticated) return c.json({ status: 'pending' })
    const auth = await client.authenticateWithQuickConnect(pending.secret)
    deleteCookie(c, COOKIE.nightQuickConnect, { path: '/' })
    return addGuest(c, auth, pending.deviceId)
  })

  routes.delete('/night/guests/:userId', async (c) => {
    const session = c.get('session')
    const state = await readNight(services, c, session)
    const userId = c.req.param('userId')
    await revoke(
      services,
      session,
      state.guests.filter((g) => g.userId === userId),
    )
    state.guests = state.guests.filter((g) => g.userId !== userId)
    await writeNight(services, c, state)
    return c.json({ guests: state.guests.map(({ userId: id, name }) => ({ id, name })) })
  })

  routes.delete('/night', async (c) => {
    await endNight(services, c, c.get('session'))
    return c.body(null, 204)
  })

  /**
   * Each guest's watch state and "not interested" list, read with their own token. A guest whose token was
   * revoked is dropped from the night; that must not sign the host out (hence no JellyfinError escapes).
   */
  routes.get('/night/members', async (c) => {
    const session = c.get('session')
    const state = await readNight(services, c, session)
    const members: NightMember[] = []
    const dropped: string[] = []
    for (const guest of state.guests) {
      const client = guestClient(services, session, guest)
      try {
        members.push(await readMember(client, guest))
      } catch (error) {
        if (error instanceof JellyfinError && error.code === 'unauthorized')
          dropped.push(guest.userId)
        else throw error
      }
    }
    if (dropped.length > 0) {
      state.guests = state.guests.filter((g) => !dropped.includes(g.userId))
      await writeNight(services, c, state)
    }
    return c.json({ members, dropped })
  })

  /** A title watched together counts as watched for every guest too (the host's own player reports for the host). */
  routes.put('/night/played/:itemId', async (c) => {
    const itemId = c.req.param('itemId')
    if (!/^[0-9a-fA-F-]{32,36}$/.test(itemId)) return c.json({ error: 'invalid_request' }, 400)
    const session = c.get('session')
    const state = await readNight(services, c, session)
    await Promise.all(
      state.guests.map((guest) =>
        guestClient(services, session, guest)
          .setPlayed(guest.userId, itemId, true)
          .catch(() => {}),
      ),
    )
    return c.body(null, 204)
  })

  return routes
}

async function readMember(client: JellyfinClient, guest: NightGuest): Promise<NightMember> {
  const items: NightMember['items'] = []
  for (let start = 0; ; start += PAGE) {
    const page = await client.libraryPage(guest.userId, start, PAGE, { light: true })
    for (const dto of page.Items) {
      const item = mapLibraryItem(dto)
      if (item) items.push({ id: item.id, userData: item.userData })
    }
    if (page.Items.length < PAGE || start + PAGE >= page.TotalRecordCount) break
  }
  const prefs = decodePrefs(
    (await client.getPreferences(guest.userId, PREFS_ID, PREFS_CLIENT)).CustomPrefs,
  )
  return {
    userId: guest.userId,
    name: guest.name,
    items,
    dismissed: prefs.notInterested,
    liked: prefs.liked,
  }
}
