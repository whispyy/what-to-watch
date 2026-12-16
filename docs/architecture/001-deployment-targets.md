# ADR-001: One codebase, two deployment targets (Docker and Vercel)

- **Status:** accepted (2026-12-14)
- **Context:** The product owner wants the app to be generic: it talks to Jellyfin only through the public API, so anyone can deploy it against their own server. It should run both as **a Docker image** next to Jellyfin and **on Vercel** (with a small backend) when the Jellyfin server is exposed on the internet.

## Decision

### 1. Runtime-agnostic core, thin adapters

```
packages/core     isomorphic TS, Web APIs only (fetch, URL, Web Crypto)
                  · Jellyfin client · recommender · teaser resolver · feed builder
apps/server       Hono app built from createApp({ config, capabilities })
                  · src/node.ts          → Docker: @hono/node-server + serves the SPA + media proxy
                  · api/[[...route]].ts  → Vercel Function: hono/vercel handle(app)
apps/web          React SPA. Fetches /api/config at boot to learn the capabilities.
```

Hono uses Web-standard `Request`/`Response`, so the same app object runs on both targets. Only the entry files differ.

### 2. Stateless backend on both targets

- **Session:** an encrypted, httpOnly, Secure, SameSite=Lax cookie (AES-GCM via Web Crypto, key from `SESSION_SECRET`). It holds `{ serverUrl, serverId, userId, deviceId, token }`. We don't need a session store. Logging out calls `POST /Sessions/Logout` on Jellyfin to revoke the token.
- **User settings and feedback** ("not interested", autoplay and sound preferences) live **in Jellyfin itself**, through `GET/POST /DisplayPreferences/{id}?userId=…&client=what-to-watch`, in its free-form `CustomPrefs` map. Checked in the 10.11.11 source: it's per user and scoped to our client name, so other Jellyfin clients never see it, and it syncs across devices for free.
- **Library snapshot and recommender run in the browser.** The SPA pages through the library via the BFF (pages of about 500 items, which stays under Vercel's 4.5 MB response limit). It caches the result in IndexedDB and refreshes incrementally on open and on pull-to-refresh. `packages/core` scores about 5k items in milliseconds, even on a phone.
- **No database in the MVP.** Docker may add SQLite later for caches (clip index, server-side precompute). It's an optimisation, never a requirement.

### 3. Capabilities differ by target, and the UI adapts

| Capability                           | Docker                                          | Vercel                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| JSON API calls                       | Via the BFF; token from the encrypted cookie    | Same                                                                                                                                                                                                                                                                                 |
| Posters and backdrops                | Proxied and cached by the BFF                   | **Directly from Jellyfin.** Image endpoints are anonymous (no `[Authorize]` on `GET /Items/{id}/Images/*` in 10.11.11), so no token is involved.                                                                                                                                     |
| Local trailers, clips, full playback | **Proxied.** The token never leaves the server. | **Directly from Jellyfin** with `ApiKey=` in the media URL. The token reaches the browser, the same trade-off Jellyfin's own web client makes (it keeps the token in localStorage). Media bytes never go through Vercel, which keeps costs at about zero and avoids function limits. |
| Jellyfin only reachable on the LAN   | ✓                                               | ✗ It must be reachable from Vercel **and** the browser over **HTTPS** (mixed content otherwise).                                                                                                                                                                                     |
| Clip fallback (Phase 2, D43) | ✓ Direct play + seek, or a Jellyfin transcode proxied by the BFF | ✓ The same, loaded directly from Jellyfin (`ApiKey=` in the URL) |
| In-app playback (Phase 3, D51–D57) | ✓ Original file or Jellyfin HLS through the BFF (`/api/hls`, `/api/subtitles`), token stripped from every URL and playlist | ✓ Straight from Jellyfin (`ApiKey=` in the URL); the CSP allows hls.js to fetch from the Jellyfin origin. Progress reports go through the function (tiny JSON) |
| "Fans also liked" (Phase 4, D58) | ✓ Trakt called by the server, cached in memory for a week | ✓ The same, cache per function instance (cold starts refetch); browsers also cache for a week |
| Movie night (Phase 4, D60) | ✓ Guest tokens in a sealed cookie | ✓ Same (no server state) |
| Background sync (WebSocket per user) | Possible later                                  | ✗ Syncs on open and on pull-to-refresh                                                                                                                                                                                                                                               |
| YouTube trailers                     | Browser → youtube-nocookie                      | Same                                                                                                                                                                                                                                                                                 |
| TMDB key                             | Env var, used server-side                       | Same                                                                                                                                                                                                                                                                                 |

`GET /api/config` returns `{ target, mediaMode: 'proxy' | 'direct', features: { clips, backgroundSync } , lockedServer }`. The SPA reads it and picks URLs and fallbacks accordingly.

### 4. Generic server selection, guarded against SSRF

- `JELLYFIN_URL` set: the deployment is **locked** to that server and the login form doesn't ask for a URL. This is recommended for personal deployments.
- `JELLYFIN_URL` unset: the login form asks for the server URL. The BFF probes `/System/Info/Public` before anything else. **SSRF guard:** reject non-http(s) URLs, credentials in the URL, and loopback, link-local or private ranges unless `ALLOW_PRIVATE_NETWORK=true`. That's the Docker default, since Jellyfin usually lives on the LAN; on Vercel it's off. Vercel also requires HTTPS.
- The chosen `serverUrl` lives in the session cookie, so one deployment can serve users on different servers.

### 5. Jellyfin CORS

Jellyfin 10.11 defaults to `CorsHosts = ["*"]`, so `AllowAnyOrigin` applies. Browser-direct media works out of the box. hls.js segment requests (XHR) need CORS, and that default covers them. If an admin restricts `CorsHosts`, they must add the app's origin. We document that in the deploy guide.

### 6. Build and packaging (implemented in Phase 0)

- The server is **bundled** by Vite (SSR build, all dependencies inlined) into `apps/server/dist/{node,vercel}.mjs`. In dev, Node runs the TypeScript sources directly through its built-in type stripping. That's why imports carry explicit `.ts` extensions and the code sticks to erasable syntax.
- **Docker:** a multi-stage build. The runtime stage holds only `server/` (the bundle) and `public/` (the SPA), with no `node_modules`, and runs as user `node` with a healthcheck on `/api/health`.
- **Vercel:** `scripts/build-vercel.mjs` writes `.vercel/output` (Build Output API v3) directly. That gives us `static/` for the CDN and `functions/api.func` running `vercel.mjs`, which exports Hono's Node **request listener** (`getRequestListener`), so Vercel's Node launcher passes raw `req`/`res` straight to the same app. We chose this over Vercel's framework detection because the output is explicit and can be tested locally. The function bundle was exercised in Phase 0 by mounting it on a plain Node HTTP server.
- Security headers on both targets: `Referrer-Policy: strict-origin-when-cross-origin` (YouTube embeds fail under `no-referrer`), `nosniff`, `X-Frame-Options: SAMEORIGIN`. HSTS is left to the reverse proxy or Vercel.

## Consequences

- ✅ One code path for auth, sync, recommendations and feedback. Only the media URLs and a few fallbacks differ.
- ✅ The Vercel Hobby tier is enough for a household (personal, non-commercial use), because only small JSON responses go through functions.
- ✅ Docker needs no volume for state (`/config` stays optional, for future caches).
- ⚠️ In Vercel mode the Jellyfin token is visible to the browser for media URLs, so the encrypted cookie only protects the API path there. This is documented in the UI ("Direct media mode") and the deploy guide.
- ⚠️ Vercel mode requires a publicly reachable HTTPS Jellyfin. Users with a LAN-only Jellyfin must use Docker.
- ⚠️ Recommendations are computed on the device, so the first load on a new device downloads the library metadata (about 1–2 MB gzipped for 5k items) before the feed is fully personalised. We show a non-personalised feed (recently added + community rating) in the meantime.

## Supersedes / amends

- **D14:** the BFF stays, but it is now **stateless**. SQLite is no longer in the MVP.
- **D17:** "all media through the BFF" now applies to **Docker only**. Vercel uses direct media mode.
- **D21:** feedback is stored in **Jellyfin DisplayPreferences** (client-scoped), not in our SQLite. It still never touches Jellyfin's played, favourite or rating fields.
