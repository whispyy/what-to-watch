import {
  type AuthenticationResult,
  isSupportedVersion,
  JellyfinError,
  type ServerProbe,
  type SessionView,
} from '@wtw/core'
import { type Context, Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { COOKIE, clientIp, cookieOptions, deviceName } from '../http.ts'
import type { AppEnv, Services } from '../services.ts'
import { SESSION_MAX_AGE_SECONDS, type Session } from '../session.ts'
import { endNight } from './night.ts'

/** Sign-in with Jellyfin credentials or Quick Connect; the Jellyfin token only ever lives in the sealed cookie. */

interface QuickConnectState {
  serverUrl: string
  serverName: string
  serverId: string
  secret: string
  deviceId: string
  deviceName: string
}

const QUICK_CONNECT_MAX_AGE = 5 * 60

export function sessionView(services: Services, session: Session): SessionView {
  return {
    user: { id: session.userId, name: session.userName },
    server: {
      id: session.serverId,
      name: session.serverName,
      publicUrl: services.publicUrl(session),
    },
  }
}

async function readJsonObject(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {}
}

export async function readSession(services: Services, c: Context): Promise<Session | null> {
  const sealer = await services.sealer
  const session = await sealer.unseal<Session>(getCookie(c, COOKIE.session))
  return session?.v === 1 ? session : null
}

export function authRoutes(services: Services) {
  const routes = new Hono<AppEnv>()

  async function probe(c: Context, input: string | undefined) {
    const resolved = services.resolveServer(input)
    if (!resolved.ok) return { error: c.json({ error: resolved.error }, 400) } as const
    const client = services.client(
      resolved.url,
      services.deviceId(c),
      deviceName(c.req.header('user-agent')),
    )
    const info = await client.publicInfo()
    if (!isSupportedVersion(info.Version)) {
      return {
        error: c.json({ error: 'unsupported_version', version: info.Version ?? null }, 400),
      } as const
    }
    return { url: resolved.url, client, info } as const
  }

  async function startSession(
    c: Context,
    serverUrl: string,
    serverName: string,
    device: string,
    auth: AuthenticationResult,
  ) {
    if (!auth.AccessToken || !auth.User?.Id)
      throw new JellyfinError('bad-response', 'Authentication returned no token')
    const session: Session = {
      v: 1,
      serverUrl,
      serverId: auth.ServerId ?? auth.User.ServerId ?? '',
      serverName,
      userId: auth.User.Id,
      userName: auth.User.Name ?? 'User',
      deviceId: services.deviceId(c),
      deviceName: device,
      token: auth.AccessToken,
    }
    const sealer = await services.sealer
    setCookie(
      c,
      COOKIE.session,
      await sealer.seal(session, SESSION_MAX_AGE_SECONDS),
      cookieOptions(c, SESSION_MAX_AGE_SECONDS),
    )
    return sessionView(services, session)
  }

  routes.get('/server', async (c) => {
    const result = await probe(c, c.req.query('url'))
    if ('error' in result) return result.error
    return c.json<ServerProbe>({
      url: services.config.jellyfinUrl ? null : result.url,
      locked: services.config.jellyfinUrl !== null,
      name: result.info.ServerName ?? 'Jellyfin',
      version: result.info.Version,
      quickConnect: await result.client.quickConnectEnabled(),
    })
  })

  routes.post('/login', async (c) => {
    const body = await readJsonObject(c)
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    if (!username || username.length > 128 || password.length > 1024)
      return c.json({ error: 'invalid_request' }, 400)

    const key = `${clientIp(c)}:${username.toLowerCase()}`
    const retryAfter = services.limiter.retryAfterSeconds(key)
    if (retryAfter > 0)
      return c.json({ error: 'rate_limited', retryAfter }, 429, {
        'Retry-After': String(retryAfter),
      })

    const result = await probe(c, typeof body.url === 'string' ? body.url : undefined)
    if ('error' in result) return result.error
    let auth: AuthenticationResult
    try {
      auth = await result.client.authenticateByName(username, password)
    } catch (error) {
      if (error instanceof JellyfinError && error.code === 'unauthorized') {
        services.limiter.fail(key)
        return c.json({ error: 'invalid_credentials' }, 401)
      }
      throw error
    }
    services.limiter.succeed(key)
    const device = deviceName(c.req.header('user-agent'))
    return c.json(
      await startSession(c, result.url, result.info.ServerName ?? 'Jellyfin', device, auth),
    )
  })

  routes.post('/quick-connect', async (c) => {
    const body = await readJsonObject(c)
    const result = await probe(c, typeof body.url === 'string' ? body.url : undefined)
    if ('error' in result) return result.error
    if (!(await result.client.quickConnectEnabled()))
      return c.json({ error: 'quick_connect_disabled' }, 400)
    const initiated = await result.client.quickConnectInitiate()
    const state: QuickConnectState = {
      serverUrl: result.url,
      serverName: result.info.ServerName ?? 'Jellyfin',
      serverId: result.info.Id ?? '',
      secret: initiated.Secret,
      deviceId: services.deviceId(c),
      deviceName: deviceName(c.req.header('user-agent')),
    }
    const sealer = await services.sealer
    setCookie(
      c,
      COOKIE.quickConnect,
      await sealer.seal(state, QUICK_CONNECT_MAX_AGE),
      cookieOptions(c, QUICK_CONNECT_MAX_AGE),
    )
    return c.json({ code: initiated.Code, expiresIn: QUICK_CONNECT_MAX_AGE })
  })

  routes.post('/quick-connect/poll', async (c) => {
    const sealer = await services.sealer
    const state = await sealer.unseal<QuickConnectState>(getCookie(c, COOKIE.quickConnect))
    if (!state) return c.json({ error: 'expired' }, 410)
    const client = services.client(state.serverUrl, state.deviceId, state.deviceName)
    const status = await client.quickConnectState(state.secret)
    if (!status.Authenticated) return c.json({ status: 'pending' })
    const auth = await client.authenticateWithQuickConnect(state.secret)
    deleteCookie(c, COOKIE.quickConnect, { path: '/' })
    return c.json({
      status: 'authenticated',
      session: await startSession(c, state.serverUrl, state.serverName, state.deviceName, auth),
    })
  })

  routes.get('/session', async (c) => {
    const session = await readSession(services, c)
    return session
      ? c.json(sessionView(services, session))
      : c.json({ error: 'unauthenticated' }, 401)
  })

  routes.post('/logout', async (c) => {
    const session = await readSession(services, c)
    if (session) {
      await endNight(services, c, session)
      try {
        await services
          .client(session.serverUrl, session.deviceId, session.deviceName, session.token)
          .logout()
      } catch {
        // Token already revoked or server unreachable: the local session is dropped regardless.
      }
    }
    deleteCookie(c, COOKIE.session, { path: '/' })
    return c.body(null, 204)
  })

  return routes
}
