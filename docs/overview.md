# what-to-watch: overview

> Status: Phase 3 (in-app playback) done on 2026-12-16: films and episodes play inside the app (direct play, or Jellyfin HLS through hls.js or native HLS), with audio and subtitle choice, resume, progress and "watched" synced to Jellyfin, Up Next for series, lock-screen controls, and per-device play destination and quality settings. Next: Phase 4 (smarter recommendations). Try it without a Jellyfin server: `npm run dev:mock`. Decisions live in [`decisions.md`](decisions.md); detailed research in [`research/`](research/).

## The idea

A self-hosted, mobile-first companion app for Jellyfin. Each member of a household signs in with their own Jellyfin account. The app knows what they have and haven't watched, and answers _"what should I watch tonight?"_. It shows unwatched titles from **their own library** as trailers (or a short clip from the media itself), ranked by a small built-in recommender that explains its picks ("Because you watched _Arrival_"). Tapping **Play** plays it inside the app and syncs progress back to Jellyfin (or opens Jellyfin, if you prefer).

The look and feel follows HolyArrs' Explore (dark streaming UI, hero billboard, rails, trailer previews). On phones we go further: HolyArrs turns autoplay off there, while we use a **vertical, full-screen trailer feed**.

## Architecture

> Updated by [ADR-001](architecture/001-deployment-targets.md): **one codebase, two targets (Docker and Vercel)**, with a stateless backend. Read the ADR for the capability matrix.

```
 Phone / desktop browser (PWA)              Docker image  ─or─  Vercel (static + Function)        Your servers
┌──────────────────────────────────┐ HTTPS ┌───────────────────────────────────┐          ┌─────────────────────┐
│ React 19 + TS SPA                │──────▶│ Hono BFF (same app, 2 entries)    │─────────▶│ Jellyfin 10.11/12.x │
│  · packages/ui (styled-comp.)    │cookie │  · login → encrypted session cookie│  REST    │  · items, userdata  │
│  · packages/core in the browser: │◀──────│  · /api/jf/* allowlisted passthru │◀─────────│  · DisplayPrefs     │
│    library cache (IndexedDB),    │       │  · /api/config (capabilities)     │          │    (our feedback)   │
│    recommender, teaser resolver  │       │  · Docker only: media proxy,      │          │  · images (anon.)   │
│  · TrailerPlayer (1 <video>,     │       │    serves SPA, clips (Phase 2)    │          │  · streams          │
│    1 YouTube iframe)             │       └───────────────────────────────────┘          └─────────────────────┘
│  · i18n (en, fr)                 │─ ─ ─ Vercel "direct media mode": images and video straight from Jellyfin ─ ─▶
└──────────────┬───────────────────┘                                             (TMDB: optional, server-side key)
               ▼ youtube-nocookie iframe → YouTube (trailers)
```

**Key properties:**

- API calls always go through the BFF with the token taken from an encrypted httpOnly cookie (D14, D15). Media is proxied on Docker; on Vercel it loads directly from Jellyfin (D17).
- The server is stateless. Feedback and settings live in Jellyfin DisplayPreferences (D21), and the recommender runs on the device (D32).
- Teasers never report playback to Jellyfin, so they create no resume points or false "watched" marks (D18).
- No admin API key (D16). Generic server selection with an SSRF guard (D33).

## Core flows

1. **Sign in.**
   - The user enters their Jellyfin username and password, or uses Quick Connect. The BFF calls `AuthenticateByName` with a fresh DeviceId for that browser and user, stores the token, and sets the session cookie.
   - We rate-limit attempts, because Jellyfin locks an account after 3 failures.
   - We check the server version (≥ 10.11).
2. **Sync.**
   - **First login:** a full per-user pull of movies and series, with a minimal `fields=` list (genres, tags, people, studios, overview, ratings, provider IDs, `RemoteTrailers`, `LocalTrailerCount`, user data).
   - **Afterwards:** a WebSocket per signed-in user listens for `UserDataChanged` and `LibraryChanged`, backed by a periodic light re-pull. Jellyfin has no "watched since" query.
3. **Recommend.** On every sync change, recompute that user's profile and the row candidates (milliseconds at around 5k items). The feed endpoint returns ranked items, each with a reason string and a teaser descriptor.
4. **Teaser resolution** (D6, D19): a local trailer (proxied), then a YouTube key (played in the shared iframe), then a cached 25s clip (ffmpeg, made on demand), then a Ken Burns backdrop.
5. **Play.**
   - **MVP:** deep-link to `…/web/#/details?id=…&serverId=…`, or Swiftfin on iOS if installed.
   - **Later:** `PlaybackInfo` with our own DeviceProfile. Direct play, or HLS (native on Safari, hls.js elsewhere), with progress reported to Jellyfin every 10s and on pause, seek and stop.
6. **Feedback.** "Not interested" and swipe-away dwell time are stored in SQLite and feed the user's negative profile (D21).

## Screens (MVP)

| Tab          | Phone                                                                                                                                                                                                                                         | Desktop                                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **For you**  | Vertical full-screen feed: one item per screen, swipe up/down, muted autoplay with a persistent sound toggle, poster + tap-to-play fallback (iOS Low Power Mode). Title, metadata, reason, Play / My list / Not interested in the thumb zone. | Same feed, centred column; or hero + rails (decide at build time) |
| **Browse**   | HolyArrs-style hero billboard (backdrop zoom, then trailer after 1.5s) and recommendation rails                                                                                                                                               | Same, wider; hover preview card right after the MVP (D28)         |
| **Search**   | Search the user's library                                                                                                                                                                                                                     | Same                                                              |
| **Me**       | Profile, language, sound/cellular autoplay setting, sign out                                                                                                                                                                                  | Same                                                              |
| _Title page_ | Hero with logo, trailer, synopsis, scores, cast rail, Play / deep link                                                                                                                                                                        | Same                                                              |

## Mobile video rules we design around

- Autoplay works only when `muted` and `playsinline`. Unmuting needs a tap, and the unmute state persists for the session.
- **iOS Low Power Mode blocks even muted autoplay.** Every item needs a poster with a tap-to-play fallback.
- **One shared `<video>` and one shared YouTube iframe**, moved between items. Preload only the next item. At most 2–3 live media elements.
- YouTube: nothing drawn over the player, at least 200×200 px, one autoplaying player per screen. The reverse proxy must not send `Referrer-Policy: no-referrer` (it causes Error 153). YouTube trailers are letterboxed; only Jellyfin-served video can fill the screen.
- Use `dvh`/`svh` units and scroll-snap. IntersectionObserver drives play and pause.
- No element fullscreen and no Picture-in-Picture on iPhone home-screen apps. Use the video's native fullscreen for full playback.

## Repository layout

```
what-to-watch/
├─ apps/
│  ├─ web/                 # React SPA (Vite), screens, i18n (en/fr), dev playground
│  └─ server/              # Hono BFF: createApp() + node.ts (Docker/dev) + vercel.ts (Vercel)
├─ packages/
│  ├─ ui/                  # UI kit: tokens (CSS vars) + styled-components components
│  └─ core/                # isomorphic TS: Jellyfin client, recommender, teasers, feed
├─ docs/                   # this folder
├─ scripts/                # dev runner, build-vercel (Build Output API), security/ scan tooling (D9)
├─ Dockerfile              # Docker target (amd64/arm64)
└─ vercel.json             # Vercel target
```

## Roadmap

| Phase                  | Goal                                    | Contents                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0. Foundations** ✅ (2026-12-14) | A skeleton that builds and runs         | Security-scan the chosen dependencies (D9; done, see `security/`). npm-workspaces monorepo, Vite/React/TS, Hono server with Node and Vercel entries, Biome, Vitest. Design tokens (violet + Geist). First UI kit primitives (Button, IconButton, Chip, Skeleton, Sheet, AppShell, BottomTabBar) in a dev-only playground. Dockerfile + vercel.json. |
| **1. MVP** ✅ (2026-12-15) | "What should I watch?" works on a phone | Done: sign-in (password + Quick Connect) with encrypted stateless sessions, library sync (IndexedDB snapshot + refetch on focus), recommender V1 with reasons, For you vertical feed (muted autoplay, sound toggle, not interested + undo), Browse (hero + rails), title page, TrailerPlayer (local → YouTube → Ken Burns), deep link to Jellyfin web, instant search, i18n en/fr, mock Jellyfin for dev and tests. Deferred: Swiftfin deep link, WebSocket sync (see D40). |
| **2. Polish** ✅ (2026-12-15) | Feels like a real app | Done: teaser clips from the media (no ffmpeg; direct play + seek or a short Jellyfin transcode, D43), installable PWA with an offline shell (D45, D46), Content Security Policy (D47), YouTube privacy mode (D48), on-device recommendation check (D49), desktop hover preview (D50), search (pulled into Phase 1). Media Session moves to Phase 3 with full playback. |
| **3. In-app playback** ✅ (2026-12-16) | Watch without leaving | Done: DeviceProfile built by our server from browser capabilities + `PlaybackInfo` (D51), original file or HLS via hls.js / native (D52), token-free HLS proxy on Docker (D53), progress sync, resume, mark watched (D54), play destination and quality settings (D55), audio and subtitle tracks (D56), Up Next and Media Session (D57). Later: skip intro/credits (Jellyfin media segments), trickplay thumbnails on the seek bar, Chromecast/AirPlay polish. |
| **4. Smarter recs**    | Better picks for sparse histories       | TMDB/Trakt "related" edges limited to owned items (check licences first), optional overview embeddings via Ollama, "mood" queries via a local LLM, a household "movie night" mode.                                                                                                                                                                  |

## Biggest risks

1. **Mobile autoplay limits.** Low Power Mode, data saver and YouTube's rules decide how magical the feed feels. Test early on a real iPhone and Android phone.
2. **YouTube availability.** Embeds can be blocked, region-locked or removed. Local trailers and clips are the fallback, and they need server work.
3. **Jellyfin auth quirks.** DeviceId reuse revokes tokens, and 3 failed logins lock the account. Both are easy to get wrong and painful for users.
4. **Sparse history for new users.** Cold start needs a good fallback (community rating + recently added + favourites) and maybe a short onboarding picker.
5. **styled-components single-maintainer risk.** Mitigated by the guardrails in D27.
6. **Supply chain.** The axios compromise (Mar 2026) is a reminder. Keep dependencies few, pin and scan them (D9).

## Research documents

- [`research/jellyfin-api.md`](research/jellyfin-api.md): auth, sync, trailers and clips, images, Similar endpoints, playback, progress sync, deep links, CORS, SDK.
- [`research/recommender.md`](research/recommender.md): why no collaborative filtering, the V1 content-based maths and weights, embeddings, external data and licences, ranking and UX, evaluation, TypeScript sketch.
- [`research/holyarrs-ui-ux.md`](research/holyarrs-ui-ux.md): design language, layout, Explore and title-page anatomy, component inventory mapped to our kit, mobile gaps.
- [`research/frontend-stack-and-playback.md`](research/frontend-stack-and-playback.md): styled-components status, scaffold, BFF, mobile video realities, PWA, Docker packaging.
