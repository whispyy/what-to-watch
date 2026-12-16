# What to Watch

A self-hosted, mobile-first "what should I watch tonight?" companion for **Jellyfin**. Each household member signs in with their own Jellyfin account and gets a vertical trailer feed of the **unwatched** titles in their library, ranked by a small built-in recommender that explains its picks. Play starts the film or episode right in the app, with resume and "watched" synced back to Jellyfin (or opens Jellyfin, per device).

> Status: **Phase 4**. Sign in with Jellyfin, get a personalised vertical trailer feed, browse rows and moods, watch in the app with progress synced to Jellyfin, and plan a movie night with your household. See [`docs/overview.md`](docs/overview.md).

## Stack

React 19 + TypeScript 7 + styled-components 6 (in-house UI kit) · Vite 8 · Hono 4 backend · Vitest · Biome · npm workspaces. One codebase, **two deployment targets: Docker and Vercel** ([ADR-001](docs/architecture/001-deployment-targets.md)).

```
apps/web          React SPA (screens, i18n en/fr, dev-only /playground)
apps/server       Hono backend: createApp() + node.ts (Docker/dev) + vercel.ts (Vercel Function)
packages/ui       UI kit: design tokens (CSS variables) + components
packages/core     Isomorphic logic shared by browser and server (config, Jellyfin client, recommender…)
scripts/          dev runner, Vercel Build Output assembler, dependency security scan
docs/             research, decisions, ADRs, security reports
```

## Develop

Requires **Node 22.18+** (`.nvmrc`). Adding or updating dependencies needs **npm ≥ 11.10**, because the `.npmrc` guardrails rely on `min-release-age`.

```sh
npm ci                # installs exactly the lockfile; install scripts are disabled (.npmrc)
cp .env.example .env  # optional
npm run dev           # API on :8097 + Vite on :5173 (reachable from your phone on the LAN)
npm run dev:mock      # same, plus a fake Jellyfin (and fake Trakt) on :8096 — alice/alice (sci-fi history), bob/bob (new user), carol/carol (comedy)
```

With the mock, set `MOCK_VIDEO_FILE=/path/to/small-h264.mp4` to make trailers, clips and direct play really play, and `MOCK_HLS_DIR` to an ffmpeg fMP4 HLS folder (`ffmpeg -i in.mp4 -c copy -f hls -hls_playlist_type vod -hls_segment_type fmp4 -hls_fmp4_init_filename init.mp4 -hls_segment_filename 'seg%d.m4s' main.m3u8`) to make in-app transcodes play. `PORT` and `MOCK_JELLYFIN_PORT` change the ports.

- App: http://localhost:5173 · UI kit playground: http://localhost:5173/playground (dev only)
- `npm run check`: lint (Biome) + type-check (tsc) + tests (Vitest)
- `npm run build`: production bundles (`apps/web/dist`, `apps/server/dist`)

**Before adding any dependency**, run the security scan in [`scripts/security/`](scripts/security/README.md) (org policy) and record the result in `docs/security/`.

## Deploy

### Docker (Jellyfin on your LAN or anywhere)

```sh
docker build -t what-to-watch .
docker run -d --name what-to-watch -p 8097:8097 \
  -e JELLYFIN_URL=http://192.168.1.20:8096 \
  -e SESSION_SECRET="$(openssl rand -hex 32)" \
  what-to-watch
```

Put it behind your HTTPS reverse proxy (needed to install the app on a phone: Me → Install, or Share → Add to Home Screen on iOS) and set `SESSION_SECRET`. Media is proxied through the app, so the Jellyfin token never reaches the browser. In Jellyfin, add the app's address to **Networking → Known proxies**. The reverse proxy must not send `Referrer-Policy: no-referrer`, because YouTube embeds fail with it.

### Vercel (Jellyfin must be reachable on public HTTPS)

Import the repository in Vercel. `vercel.json` is already set up: `npm run build:vercel` assembles `.vercel/output` (Build Output API v3) with the SPA on the CDN and one Node.js function for `/api/*`. Set `JELLYFIN_URL` (https) and `SESSION_SECRET` in the project's environment variables. Vercel runs in **direct media mode**: posters and video load straight from your Jellyfin server, so nothing heavy flows through Vercel. Trade-offs are in ADR-001.

### Configuration

| Variable | Default | Purpose |
|---|---|---|
| `JELLYFIN_URL` | *(empty)* | Lock to one Jellyfin server. Empty: users type their server at sign-in. |
| `ALLOW_PRIVATE_NETWORK` | `true` (Docker/dev), `false` (Vercel) | Whether user-typed server URLs may be LAN addresses (SSRF guard) |
| `PORT` | `8097` | Node server port |
| `SESSION_SECRET` | random per start (Docker), **required on Vercel** | Session cookie encryption key, 32+ chars (`openssl rand -hex 32`). Set it on Docker too, or users are signed out on every restart. |
| `JELLYFIN_PUBLIC_URL` | `JELLYFIN_URL` | Jellyfin address as phones see it (deep links, direct media), when the app reaches Jellyfin by a LAN address |
| `TRAKT_CLIENT_ID` | *(off)* | "Fans also liked" picks among titles you own (D58). Register a free app at trakt.tv (verified GitHub account; unused apps are deleted after 30 days). The server sends Trakt the ids of up to 12 titles each user recently watched or liked, nothing else. |

## Licence

Not chosen yet. The UI is inspired by [HolyArrs](https://github.com/HolyArrs/HolyArrs) (AGPL-3.0), but no HolyArrs code, CSS or assets are used.
