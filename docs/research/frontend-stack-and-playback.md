# Frontend stack, platform and mobile playback: research

- **Status:** research input for architecture decisions. Not a final decision record.
- **Researched:** 2026-12-14. Versions are the npm `latest` dist-tag on that date (queried from registry.npmjs.org) unless stated otherwise.
- **Scope:** the frontend and platform stack, the backend-for-frontend (BFF), packaging, and mobile video behaviour. Jellyfin API details, the recommender and the visual design are covered in sibling research docs.
- **Org policy:** every third-party package named here is a *candidate* only. Each one needs a security scan of its code, install scripts and transitive dependencies before we adopt it. Versions, maintenance signals and direct dependencies are listed to scope those scans.
- **How sizes were measured:** gzip sizes marked "measured" come from running `gzip -9` on the published `dist` files fetched from jsDelivr. The files were not executed and were deleted afterwards.

---

## TL;DR

- **styled-components is still fine for this SPA, with guardrails.** It went into "maintenance mode" on 2025-03-17, when the maintainer advised against using it for new projects. It was revived in 2026:
  - 6.4 (April 2026) made re-renders 1.5 to 3.5x faster.
  - **6.7.0 is the latest release (2026-11-24).**
  - v7 is in prerelease and requires React 19.

  Its SSR and RSC limits don't affect a client-only SPA. The real risks are a single maintainer and runtime cost on low-end phones. **Precaution:** define every design token as a CSS custom property, keep styled-components inside `packages/ui`, and don't use `ThemeProvider` function interpolations. If we do that, moving to a zero-runtime library later (Linaria, `@yak/react`) is mostly mechanical.
- **Lean scaffold:**
  - Vite 8, React 19.3, TypeScript 7 (for type-checking).
  - TanStack Router, TanStack Query 5, and a tiny Zustand store.
  - Vitest 5 with Testing Library and MSW 3; Playwright for end-to-end tests.
  - Biome for lint and formatting.
  - A hand-made, dev-only playground route for the UI kit instead of Storybook, at least to start.
- **Yes, we need a thin BFF.** It:
  - keeps the Jellyfin token on the server and gives the browser an httpOnly cookie;
  - removes CORS, mixed-content and Chrome Local Network Access problems by proxying Jellyfin on the same origin;
  - hides the TMDB key;
  - runs the recommender against SQLite;
  - serves the SPA with runtime config and sub-path support.

  Suggested stack: **Node 26 LTS, Hono (zero dependencies), and `node:sqlite` (no native addon, so multi-arch builds stay simple)**.
- **Hard constraints for mobile video:**
  - Autoplay only works when the video is `muted` and `playsinline`. Unmuting needs a tap.
  - **iOS Low Power Mode blocks autoplay even for muted video**, so a poster with tap-to-play is a mandatory fallback.
  - Keep at most 2 or 3 live media elements.
  - Reuse one `<video>` element and one YouTube iframe across all cards.
  - Preload only the next item.
- **YouTube's rules shape the UI.** The policy forbids anything drawn over the player, requires a player of at least 200x200 px, and allows only one autoplaying player per screen. The `modestbranding` parameter no longer does anything. As a result:
  - YouTube trailers sit in a 16:9 window with our UI around it, never on top.
  - Full-bleed cropping is only possible for video served by Jellyfin.
  - The reverse proxy must not send `Referrer-Policy: no-referrer` or `same-origin`, or embeds fail with Error 153.
- **Never extract direct YouTube streams** (yt-dlp, ytdl and similar tools). YouTube's policy explicitly prohibits it, it carries legal risk, and it breaks constantly. Preferred order of trailer sources:
  1. Jellyfin local trailer
  2. YouTube iframe
  3. a short clip streamed from Jellyfin
  4. a still backdrop
- **HLS playback:**
  - Use the browser's native HLS on Apple WebKit, and **hls.js 1.7** (lazy-loaded, about 120 to 190 KB gzipped) everywhere else.
  - iPhone has had `ManagedMediaSource` since iOS 17.1, but native HLS is simpler there: it keeps AirPlay, saves battery and uses the native fullscreen player.
  - Shaka is overkill for us.
  - Video.js v10 (stable since 2026-10-01) is credible if we want ready-made controls.
- **PWA:** installable on both iOS and Android, and iOS 26 opens home-screen sites as web apps by default. iOS quirks in that mode:
  - no Picture-in-Picture;
  - no element fullscreen on iPhone (only the video's native fullscreen);
  - storage is separate from Safari.

  Cache the app shell and posters, never the video streams. Use the Media Session API for lock-screen controls during full playback.
- **Packaging:** ship one multi-arch image (amd64 and arm64) on a Node 26 slim base. It runs as non-root, stores data in a `/config` volume, takes configuration from environment variables, and injects `<base href>` at runtime so it can be hosted under a sub-path. **Plan for HTTPS**: service workers, install prompts, Web Crypto and Wake Lock only work in secure contexts.

---

## Recommended stack

| Layer | Recommendation | Version (2026-12-14) | Why | Direct deps / notes (all need a scan) |
|---|---|---|---|---|
| Build | **Vite** | 8.4.3 | Rolldown-based, stable since March 2026 ([Vite 8](https://vite.dev/blog/announcing-vite8)) | postcss, rolldown, lightningcss, picomatch, tinyglobby |
| React plugin | **@vitejs/plugin-react** | 6.3.1 | Oxc-based; Babel is optional; styled-components needs no build plugin | @rolldown/pluginutils |
| UI runtime | **react / react-dom** | 19.3.1 | Current React 19 | scheduler |
| Language | **TypeScript** | 7.0.2 (7.1 is at RC) | Go port, roughly 10x faster type-checks. 7.0 ships no JS API, so tools that need one must use `@typescript/typescript6` ([TS 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)) | – |
| Styling | **styled-components** (with the guardrails in section 1) | 6.7.0 | Product owner's choice; still viable | stylis, csstype, @types/stylis, css-to-react-native, @emotion/is-prop-valid. Published with npm provenance (SLSA) |
| Routing | **TanStack Router** (routes defined in code, no codegen plugin) | 1.171.0 | Typed path and search params, `basepath` option, no yearly major versions | isbot, @tanstack/history, @tanstack/react-store, @tanstack/router-core |
| Server state | **TanStack Query** | 5.108.7 | Caching, prefetching the next cards, optimistic feedback | @tanstack/query-core |
| Client state | **Zustand**, or just `useSyncExternalStore` | 5.1.0 | Holds the feed and player controller state; no dependencies | 0 deps |
| Schemas | **Valibot** (or Zod) | 1.6.0 / 4.6.7 | API contracts shared by web and server; env parsing | 0 deps |
| HLS | **hls.js** (lazy-loaded), native HLS on Apple | 1.7.5 | Industry default | 0 deps; 190 KB gz full / 120 KB gz light (measured) |
| YouTube | **IFrame Player API** loaded directly, no wrapper library | n/a | Wrappers are stale: react-youtube last released 2022, youtube-player 2023 | – |
| PWA | **vite-plugin-pwa** (`injectManifest`), or **Serwist** | 2.0.0 / 9.6.0 | Manifest, precache list, service worker build | Pulls in workbox-build 7.4.1 (37 deps, build time only) / zod, glob |
| Unit and component tests | **Vitest**, **@testing-library/react**, **MSW** | 5.1.2 / 16.3.3 / 3.0.11 | Same toolchain as Vite; MSW mocks Jellyfin and the BFF | Vitest 5 needs Node 22.12+ |
| End-to-end tests | **Playwright** | 1.66.0 | Chromium, WebKit and mobile emulation; **real devices are still required** | playwright-core |
| Lint and format | **Biome** | 2.6.11 | One tool, and it doesn't depend on the TypeScript JS API | Platform binary only |
| UI-kit playground | **Hand-made dev-only route**; Storybook 11 later if needed | – / 11.0.5 | No new dependencies | – |
| BFF runtime | **Node.js 26 LTS** | 26.x (Active LTS since 2026-10-28, end of life 2029-04-30) ([schedule](https://github.com/nodejs/Release)) | LTS; built-in `node:sqlite`, fetch and TS type stripping | – |
| BFF framework | **Hono** with **@hono/node-server** | 5.0.3 / 2.1.12 | No dependencies, Web-standard APIs, typed RPC client, also runs on Bun | 0 deps each. 5.0.0 is from 2026-12-08; 4.13.27 is still patched |
| Storage | **node:sqlite** with plain SQL migrations (Kysely optional) | built in (stability 1.2, release candidate) | No native addon, so arm64 builds are simple | Fallback: better-sqlite3 13.2.0 (native addon) |
| Monorepo | **pnpm workspaces** with catalogs | 12.29.0 | `allowBuilds` and `minimumReleaseAge` supply-chain controls | – |
| Container | **One multi-arch image** (linux/amd64 and linux/arm64), `node:26-slim`, built with buildx, published to GHCR | – | One deliverable | – |

---

## 1. Styling: styled-components in 2026

### 1.1 What actually happened

| Date | Event |
|---|---|
| 2025-03-17 | In the ["Thank you" post](https://opencollective.com/styled-components/updates/thank-you), the maintainer Evan Jacobs put the project into **maintenance mode**: "occasional bugfixes and misc improvements". He wrote: "For new projects, I would not recommend adopting styled-components or most other css-in-js solutions." Donations were stopped. His stated reasons were the React team's stance on Context in React Server Components, the ecosystem moving away from CSS-in-JS, and that he no longer used it in production. In the same thread (September 2025), Dan Abramov disputed the claim that Context is deprecated. |
| 2026-03-27 | In ["A Whole New World"](https://opencollective.com/styled-components/updates/a-whole-new-world), he wrote that the project "now has a path forward in modern React". 6.3.0 delivered a working RSC setup and 6.4 reached release candidate. He also said: "I'm the only remaining maintainer." Funding goal: $5k per month for about 25 hours of engineering. |
| 2026-04-10 | In the [10-year blog post](https://styled-components.com/blog/celebrating-a-decade-of-styled-components), he announced **6.4.0**: re-renders that don't change styling skip style resolution ("1.5-3.5x improvement depending on workload"), a `createTheme` helper based on CSS variables, CSP nonce support, IE11 dropped, and some dependencies removed. React 19 hydration and StrictMode fixes had shipped in 6.3.x. He also wrote that "Maintenance Mode" does not mean dead. |
| 2026-05-11 | [v7 alpha](https://opencollective.com/styled-components/updates/announcing-v7-alpha-your-help-needed): "requires latest react (19.x)". Its goals are cross-platform CSS, a minimal dependency surface, and near-invisible runtime cost. |
| 2026-11-24 | **6.7.0 is tagged `latest`**. v7 prereleases are published under the `test` tag ([releases](https://github.com/styled-components/styled-components/releases)). |

**How to read this:** the maintenance-mode label was never formally withdrawn, but releases are frequent and v7 is in active development. **One person maintains it.** Packages are published from GitHub Actions with SLSA provenance, which is a good supply-chain signal (npm registry metadata).

### 1.2 React 19, SSR and RSC: what matters for a client SPA

- **React 19:** 6.x declares `react >= 16.8` as its peer dependency, and the React 19 fixes landed in 6.3.x. [v7](https://styled-components.com/docs/v7) requires React 19 or later and drops `defaultProps`, because React 19 removed them for function components (use `.attrs()` instead). v7 also replaces stylis with an in-house parser and comes with a list of small breaking changes.
- **SSR and RSC limits:** these are about server rendering. For example, `ThemeProvider` does nothing in RSC because React context isn't available there, and server styles must go through the style registry. **None of this applies to a Vite SPA rendered only in the browser**: we have no SSR, no RSC and no hydration.
- **What does matter for our SPA:**
  1. **Runtime cost.** Styles are generated and injected while components render. The library file is about 14 KB gzipped (measured, browser ESM build) plus stylis. Prop-driven interpolations create new classes. On a feed with progress bars and scroll-driven state, this can cost frames on low-end Android phones. 6.4's skip-resolution change helps.
  2. **Bus factor of one,** plus a likely v6 to v7 migration later.
  3. **Tooling:** the Babel and SWC plugins (`babel-plugin-styled-components` 2.4.0, `@swc/plugin-styled-components` 18.0.6) are optional. We don't need them.

### 1.3 Is there a drop-in successor?

There is **no exact drop-in replacement**. The two closest options:

- **`@yak/react` 10.2.3** (previously `next-yak`, built by Digitec Galaxus). It compiles a styled-components-style API at build time and has a Vite (7+) plugin. Its migration guide says that usually only the import changes ([migration guide](https://yak.style/docs/migration-from-styled-components)). Unsupported: the `as` prop, object-syntax styles, and `.withConfig`. Dynamic mixins can't be shared across files, computed constants have to live in `.yak.ts` files, and `createGlobalStyle` becomes a `globalStyle` import. It depends on `@swc/core`, which is a native binary.
- **Linaria 8.5.0** (built on `@wyw-in-js/vite` 2.8.0). It uses the same `styled` tag; dynamic props compile to CSS variables, and styles are evaluated at build time. Its maintainer says Linaria "stays what it is, and stays maintained", while his new work goes into `dx-styles` 1.7.1 ([post](https://dev.to/anber/ive-maintained-linaria-for-six-years-heres-why-i-built-something-new-5eae)). Maintenance slowed during 2024–25.

### 1.4 Alternatives at a glance

| Option (version) | API similarity to styled-components | Runtime cost | Maintenance (Dec 2026) | Notes |
|---|---|---|---|---|
| styled-components 6.7.0 | – | Runtime CSS-in-JS: about 14 KB gz plus stylis; styles injected during render | Active again; one maintainer; v7 in prerelease | No build step |
| @yak/react 10.2.3 | Very close (`styled`, `css`, `keyframes`, `attrs`) | No style runtime; dynamic values become CSS variables | Active and company-backed | Uses an SWC transform; see gaps above |
| Linaria 8.5.0 / wyw-in-js 2.8.0 | Close (`styled` tag) | No style runtime | Maintained; slowed in 2024–25 | Build-time evaluation can be fragile with complex imports |
| vanilla-extract 1.21.3 (vite-plugin 5.2.6, supports Vite 8) | Low: separate `.css.ts` files, style objects, recipes | No style runtime | Mature and stable ([overview](https://dev.to/anber/the-state-of-zero-runtime-css-in-js-mid-2026-5ci6)) | Excellent typed theme contracts |
| Panda CSS 2.7.0 | Low to medium: object styles, recipes, a `styled` factory | No style runtime, atomic CSS | Active | Code generation step and PostCSS |
| Pigment CSS 0.0.31 | Close (MUI-style `styled`) | No style runtime | **On hold, still alpha** ("not being developed at the moment", [MUI, 2026-01-01](https://mui.com/blog/2026-and-beyond/)) | Avoid |
| StyleX 0.19.2 | Low (`stylex.create`) | Near zero, atomic CSS | Active (Meta) | Strict constraints |
| CSS Modules (built into Vite) | Low (class-name strings) | Zero; no dependencies | Part of the platform | Least lock-in; pairs well with CSS variables |

### 1.5 Verdict and precautions

**Use styled-components 6.7.x.** Pin the minor version, and don't adopt v7 until it is stable and we have profiled it. Guardrails that keep a migration cheap:

1. **Tokens are CSS custom properties.** `packages/ui/src/tokens.ts` holds the raw values, and a small helper turns them into `:root[data-theme=…]{--wtw-…}` CSS. Components only use a typed `vars` object that maps to `var(--wtw-…)` strings. Theme switching just flips `data-theme`. **We don't use `${({theme}) => …}` interpolations.**
   - styled-components 6.4+ has a similar `createTheme`, but its type signature changed between 6.4 and 6.7 ([type definitions](https://unpkg.com/browse/styled-components@6.7.0/dist/constructors/createTheme.d.ts)). A roughly 30-line in-house helper avoids that churn.
2. **Per-instance values go through CSS variables,** for example `style={{'--progress': pct}}` with static CSS, instead of prop interpolation. This avoids generating new classes and matches how zero-runtime libraries compile.
3. **Variants are static `css` blocks selected by transient props** (`$variant`). No CSS strings computed at runtime.
4. **Only `packages/ui` imports styled-components.** Enforce this with a restricted-import lint rule (Biome `noRestrictedImports`).
5. **Avoid features that are hard to migrate:** `as` polymorphism (use explicit components), `.withConfig`, object-syntax styles, dynamic mixins shared across files, prop-driven `createGlobalStyle`, and `useTheme` for logic.
6. **Hot-path animation** (feed transitions, scrubbers) uses transform and opacity with static classes or the Web Animations API. Never animate by re-rendering styled props.
7. **Triggers to revisit:** no release for 6 months, a React release that breaks it, or profiling that shows style work costing more than about 2 ms per frame on our low-end test phone.

```ts
// packages/ui/src/tokens.ts (sketch)
export const tokens = { color: { bg: '#0b0b0f', fg: '#f5f5f7', accent: '#e50914' }, space: { 1: '4px', 2: '8px' } } as const;
type Vars<T, P extends string = '--wtw'> = { [K in keyof T]: T[K] extends object ? Vars<T[K], `${P}-${K & string}`> : string };
export const vars = toVars(tokens); // vars.color.bg === 'var(--wtw-color-bg)'
// styled.div` background: ${vars.color.bg}; ` -> a static string, so it ports 1:1 to Linaria, yak or CSS Modules
```

---

## 2. App scaffolding (lean)

### 2.1 Build and language

- **Vite 8.4.3** (Rolldown, stable since 2026-03-12, per [Vite 8](https://vite.dev/blog/announcing-vite8)) with **@vitejs/plugin-react 6.3.1** (Oxc-based; Babel only if we later want the React Compiler).
- **TypeScript 7.0** (released 2026-07-08) **ships without a programmatic API until 7.1** ([announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)). The registry shows `typescript-eslint` 8.76 supports only TypeScript below 6.1 and `openapi-typescript` 7.13 expects `^5`. Two options:
  - use TS 7 for `tsc --noEmit`, plus the `@typescript/typescript6` alias for tools that need the API; or
  - **avoid tools that depend on the TS API** (one reason to choose Biome over typescript-eslint).

### 2.2 Router: React Router 8 vs TanStack Router

React Router is now on **v8** (released 2026-06-17). v7 only gets security fixes, and v6 is end-of-life ([Remix blog](https://remix.run/blog/react-router-v8)).

| | React Router 8.5.4 | TanStack Router 1.171.0 |
|---|---|---|
| Release cadence | Yearly majors (v7 in 2024-11, v8 in 2026-06) | v1 since 2023-12, frequent minor releases |
| SPA usage | Declarative and data modes are supported; the team's focus is framework mode and RSC | Built SPA-first |
| Type safety | Typed `href`; search params are strings | Fully typed params and schema-validated search params ([comparison](https://tanstack.com/router/latest/docs/framework/react/comparison), vendor-authored) |
| Requirements | React 19.2.7 or later, ESM-only, Vite 7 or later | React 18 or 19 |
| Sub-path hosting | `basename` | `basepath` |
| Direct deps | cookie-es, @remix-run/route-pattern | isbot, history, react-store, router-core; the optional codegen plugin adds Babel, chokidar and zod |

**Recommendation:** TanStack Router with **routes defined in code** (skip `@tanstack/router-plugin` to keep build dependencies down). Feed filters (`?type=&genre=`) and overlay state (`?item=`) become typed search params validated by Valibot. React Router 8 in declarative mode is a fine alternative if the team already knows it.

Expected routes: `/` (feed), `/title/:id`, `/play/:id`, `/settings`, `/login`, `/setup`, and the dev-only `/__kit` playground.

### 2.3 Data and state

- **TanStack Query 5.108:**
  - query keys scoped per Jellyfin user;
  - long `staleTime` for library metadata;
  - `prefetchQuery` for the next 2 cards (details plus trailer resolution);
  - optimistic `useMutation` for like and "not interested" feedback;
  - progress reports sent with `fetch(..., {keepalive:true})` on `pagehide`.
- **State split:**
  - the URL holds navigation state;
  - Query holds server state;
  - one small Zustand store (or a hand-written `useSyncExternalStore`) holds the **feed playback controller**: `activeIndex`, `audioUnlocked`, `mutedPref`, `autoplayBlocked`, `engine`.

### 2.4 Testing

- **Vitest 5.1** (requires Node 22.12+ and Vite 6.4+; `clearMocks` now defaults to true, per [OpenReplay](https://blog.openreplay.com/vitest-5-changes/)), with jsdom 31 or happy-dom 21, `@testing-library/react` 16.3, `user-event` 14.6, and **MSW 3.0** for Jellyfin and BFF mocks. The same mocks can feed the playground and offline development.
- **jsdom doesn't implement media playback.** Put `HTMLMediaElement`, hls.js and YouTube behind small adapters and unit-test the **feed controller as a pure state machine**. Those are the most valuable unit tests in the app.
- Use Vitest browser mode (`@vitest/browser-playwright`) for components that depend on real layout or IntersectionObserver.
- **Playwright 1.66** end-to-end tests on Chromium, WebKit and device emulation. **Emulation does not reproduce iOS behaviour** such as Low Power Mode, hardware decoder limits or gesture rules inside cross-origin iframes. We need a small real-device matrix:
  - an iPhone on current iOS (26.x or 27.x), in Safari and as a home-screen app, with Low Power Mode on and off;
  - a mid-range Android phone on Chrome;
  - Safari Web Inspector over USB for debugging.

### 2.5 UI-kit playground: Storybook vs Ladle vs hand-made

| Option | Status | Cost |
|---|---|---|
| Storybook 11.0.5 | Very active (11 shipped Dec 2026; 10 was ESM-only and 29% lighter, per [Storybook](https://storybook.js.org/blog/storybook-10/)) | Heavy dependency tree to scan (the core package alone unpacks to about 16 MB); the TS docgen path needs the TypeScript API |
| Ladle 5.1.1 | **Last release 2025-11-04**; bundles **Vite ^6** (a second Vite major in our tree) and 38 direct deps | Not recommended |
| **Hand-made `/__kit` route** | Ours | No dependencies. Each component ships `*.examples.tsx` with named examples. The route renders them with a theme switch, viewport presets and MSW data, and is compiled only when `import.meta.env.DEV` is set |

**Recommendation:** start hand-made. Adopt Storybook when we have several contributors, need visual regression tests, or want a documentation site.

### 2.6 Jellyfin client package

Two options (the details belong to the Jellyfin research doc):

- the official `@jellyfin/sdk` 1.0.2 (MPL-2.0; requires `axios ^1.12` as a peer, which is one more package to scan); or
- types generated from Jellyfin's OpenAPI spec with `openapi-typescript` 7.13 plus `openapi-fetch` 0.17 (needs the TS 6 alias, see 2.1).

The package should be isomorphic: the server uses it, and the web app mostly uses only its types.

---

## 3. Backend-for-frontend: yes, a thin one

### 3.1 Why we need one

| Concern | SPA talking to Jellyfin directly | With a BFF |
|---|---|---|
| Token storage | The Jellyfin access token sits in localStorage or IndexedDB, exposed to XSS. Jellyfin tokens are long-lived; confirm the details in the Jellyfin doc. | The token stays on the server (SQLite). The browser gets an `HttpOnly; Secure; SameSite=Lax` session cookie. |
| CORS | Works: Jellyfin's `CorsHosts` defaults to `["*"]` ([ServerConfiguration.cs](https://raw.githubusercontent.com/jellyfin/jellyfin/master/MediaBrowser.Model/Configuration/ServerConfiguration.cs)) | Same origin, so no CORS |
| Mixed content | An HTTPS app calling `http://192.168.x.x:8096` fails: fetch and XHR are **blocked**, and img/video URLs are auto-upgraded to HTTPS but **blocked when the host is an IP address** ([MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Mixed_content)) | The BFF talks to Jellyfin over plain HTTP on the LAN; the browser only sees same-origin HTTPS |
| Chrome Local Network Access | A public origin calling a LAN IP triggers a permission prompt (Chrome 142+), and service workers need the permission granted beforehand ([Chrome](https://developer.chrome.com/blog/local-network-access)) | Not triggered |
| Media URLs | `<video src>` and `<img src>` can't send headers, so the token goes in the query string and leaks into logs and history | Same-origin URLs authenticated by the cookie; the BFF adds the token when calling Jellyfin |
| Service worker image cache | Cross-origin images become opaque responses, each counted as about 7 MB of quota in Chrome ([Workbox](https://developer.chrome.com/docs/workbox/caching-resources-during-runtime)) | Same-origin images cache normally |
| TMDB key | Shipped to every browser | Kept on the server; responses cached |
| YouTube | Iframe only. We must not proxy the media itself (section 4.3). | Optional server-side checks that trailers are still available, plus caching |
| Recommender | Runs per device and recomputes on every load | Scheduled server job shared by all devices; feedback stored in SQLite |
| Serving SPA, runtime config, sub-path | Needs a separate static host | One process |

**Cost:** media bytes flow through Node when proxied. At household scale this is acceptable, since streams are piped with backpressure through Node's built-in undici. We could offer an optional "direct media" mode for setups where Jellyfin already has a public HTTPS hostname, at the price of putting the token in URLs.

**Security notes:**

- Proxy only an **allow-list** of Jellyfin paths and methods (Items, Images, Videos/HLS, Sessions/Playing…), never the admin endpoints.
- Protect against CSRF with SameSite cookies, an `Origin` check, and a custom header on requests that change state.
- Rate-limit login.
- Check during the Jellyfin spike that HLS playlists use relative segment URLs, so they keep working through `/jf/*`.

### 3.2 Node with Fastify or Hono, vs Bun

| | **Hono 5.0.3** with @hono/node-server 2.1.12 | Fastify 5.12.9 | Bun 1.4.5 (runtime) |
|---|---|---|---|
| Maturity | v4 from 2024-02; **v5 released 2026-12-08** (very new; 4.13.27 still gets patches). v5 changes the signed-cookie format ([release](https://newreleases.io/project/github/honojs/hono/release/v5.0.0)) | v5 since 2024-09; very mature | 1.4 (August 2026) is a Zig-to-Rust rewrite with a large Node-compatibility jump; 1.4.x fixed regressions ([Bun 1.4](https://bun.com/blog/bun-v1.4)). Owned by Anthropic since December 2025 ([announcement](https://www.anthropic.com/news/anthropic-acquires-bun-as-claude-code-reaches-usd1b-milestone)) |
| Dependencies to scan | **0 + 0** | 15 direct, plus plugins (@fastify/static, @fastify/reply-from (pulls undici), @fastify/cookie) | One binary |
| Strengths | Web-standard Request and Response; runs on Node, Bun and Deno; typed RPC client (`hono/client`) for web-to-server types; `hono/proxy` helper | Schema validation, pino logging, a large proven plugin ecosystem | Built-in `bun:sqlite`; fast startup; `bun build --compile` produces one executable |
| Weaknesses | Fewer built-in features; v5 ecosystem still catching up | Node only; more packages to vet | Newest runtime under rewrite; compatibility edge cases; less operational familiarity |

**Recommendation:** **Node 26 LTS with Hono.** Pin 5.0.x and watch its patches, or start on 4.13.x if we'd rather not adopt early; the migration is small. Keep the server code runtime-neutral (Web APIs and a small storage interface) so Bun stays a cheap later swap.

**SQLite options:**

- **`node:sqlite`** is built into Node 26 with stability **1.2 (release candidate)** and needs no flag since 22.13 and 23.4 ([docs](https://nodejs.org/api/sqlite.html)). Having no native addon makes multi-arch images trivial.
- Fallback: `better-sqlite3` 13.2.0, a mature native addon that needs per-arch prebuilt binaries or compilation.
- Keep migrations as plain `.sql` files. Kysely 0.29 (no dependencies) is optional for typed queries. Drizzle is still at 0.45, with 1.0 in RC.

### 3.3 Where the recommender runs

`packages/recommender` contains pure TypeScript with no DOM or Node APIs.

- **On the server:** it generates candidates and scores them on a schedule and at login, using the Jellyfin library and play history. It stores impressions, watch time, skips, likes and plays in SQLite. `GET /api/feed` returns ranked items with the trailer sources already resolved.
- **In the browser (optional):** it can re-rank within a session from in-session signals, in a Web Worker.

### 3.4 Monorepo layout

```
what-to-watch/
├─ apps/
│  ├─ web/                 # Vite SPA: React 19, TanStack Router + Query, imports @wtw/ui
│  └─ server/              # Hono on Node 26: /api/*, /jf/* proxy, static SPA, scheduler, SQLite
├─ packages/
│  ├─ ui/                  # in-house kit: tokens -> CSS vars, primitives, feed card, player controls,
│  │                       #   *.examples.tsx for the playground. The ONLY place that imports styled-components.
│  ├─ jellyfin-client/     # typed Jellyfin API client (isomorphic), DeviceProfile helpers
│  ├─ recommender/         # pure TS ranking; no I/O; heavily unit-tested
│  ├─ player/   (suggested)# playback engines (native | hls.js | youtube) behind one interface + feed controller FSM
│  └─ contracts/(suggested)# Valibot schemas/DTOs shared by web and server; env schema
├─ docker/                 # Dockerfile, compose.example.yml, reverse-proxy examples (Caddy/Traefik/nginx)
├─ docs/research/
├─ pnpm-workspace.yaml     # packages + catalog: (one version per dependency) + supply-chain settings
└─ package.json
```

**pnpm supply-chain settings** ([pnpm docs](https://pnpm.io/supply-chain-security)):

- Dependency build scripts don't run unless listed in `allowBuilds`.
- `strictDepBuilds` makes an install fail if a dependency has a build script that isn't allowed.
- `blockExoticSubdeps` stops transitive dependencies from pulling git repos or tarball URLs.
- `minimumReleaseAge` holds back freshly published versions. The docs list a 1-day default; consider one week.
- `trustPolicy: no-downgrade` blocks installs when a package's trust level drops between releases.

These fit the org's scan-before-adopt policy well.

---

## 4. Mobile video realities (critical)

### 4.1 Autoplay policies

| Rule | iOS / iPadOS Safari (including home-screen apps) | Android Chrome |
|---|---|---|
| Muted autoplay | Allowed with `muted` (or no audio track). On iPhone `playsinline` is also required, otherwise playback goes fullscreen. `autoplay` videos start only when visible and **pause when scrolled out of view**; `play()` is allowed offscreen ([WebKit](https://webkit.org/blog/6784/new-video-policies-for-ios/)) | "Muted autoplay is always allowed" ([Chrome](https://developer.chrome.com/blog/autoplay)); supported since Chrome 53 ([Chrome](https://developer.chrome.com/blog/autoplay-2)) |
| Unmuting | Must happen inside a tap handler. "If a `<video>` element … becomes un-muted without a user gesture, playback will pause." | Unmuting programmatically without a gesture pauses playback |
| Autoplay with sound | Needs a gesture. Undocumented community finding: since iOS 17, one gesture lets existing elements play unmuted, and **reusing one element by swapping `src` keeps it allowed** ([write-up](https://lovemewithoutall.github.io/it/browser-autoplay-policy-eng/), to verify on device) | Allowed after the user has interacted with the site, **or when the site is installed to the home screen**. The media engagement index only applies on desktop ([Chrome](https://developer.chrome.com/blog/autoplay)) |
| Power saving | **Low Power Mode disables autoplay, even when muted.** `play()` rejects with `NotAllowedError`, and WebKit says this is intentional ([bug 216887](https://bugs.webkit.org/show_bug.cgi?id=216887), [bug 219889](https://bugs.webkit.org/show_bug.cgi?id=219889)). There is no workaround besides a tap. | No evidence that Battery Saver blocks autoplay |
| Data saving | – | The old Data Saver / Lite mode disabled autoplay but was removed in Chrome 100 in 2022 ([The Register](https://www.theregister.com/2022/02/24/google_chrome_lite_mode_deprecated/)). Users can still block autoplay or sound per site. `navigator.connection.saveData` can drive our own toggle. |
| How many at once | Hardware decoder slots are finite, and paused videos still count: one bug reports 32 on an iPhone 6 ([bug 193449](https://bugs.webkit.org/show_bug.cgi?id=193449)). A community feed keeps 3 elements to stay under a reported limit of about 4 ([doomscroller](https://awesome.ecosyste.ms/projects/github.com%2Fharshmandan%2Fdoomscroller)) | Chromium caps media players per frame: 75 on desktop and 40 on mobile when introduced in 2021 ([Chromium review](https://groups.google.com/a/chromium.org/g/feature-media-reviews/c/ej_x3Ovqltw)). Entry-level devices may have **one** hardware decoder ([Bitmovin](https://developer.bitmovin.com/playback/docs/understanding-single-decoder-device-limitations)) |
| Cross-origin iframes | A tap in the parent page that reaches the iframe through `postMessage` may not count as a gesture inside it. Activation only reaches iframes **created before** the gesture ([summary of WebKit reports](https://bugs.webkit.org/show_bug.cgi?id=239781)) | The parent grants autoplay with `allow="autoplay"` ([Chrome](https://developer.chrome.com/blog/autoplay)) |

**Implications for the design:**

- Always call `play()` and handle the returned promise. On `NotAllowedError`, show the poster with a "tap to play" control, set `autoplayBlocked`, and **stop trying to autoplay for the rest of the session** (this is the likely Low Power Mode case).
- Set `muted`, `defaultMuted` and `playsInline` as properties through a ref before calling `play()`. Don't rely only on JSX attributes.
- A single "sound on" control: the first tap unlocks audio on the **shared** `<video>`, and later cards swap `src` on that same element.
- Respect `prefers-reduced-motion`. Offer an "Autoplay previews" setting: Always, Wi-Fi only (Android, via the Network Information API), or Never. Always show a pause control: WCAG 2.2.2 requires one for auto-playing content longer than 5 seconds.

### 4.2 YouTube IFrame Player API on mobile

**Recommended player settings:** `playsinline=1`, `mute=1`, `controls=0` or `1`, `rel=0`, `iv_load_policy=3`, `enablejsapi=1`, `origin=<app origin>`, and host `https://www.youtube-nocookie.com`. Things to know ([parameters](https://developers.google.com/youtube/player_parameters)):

- `modestbranding` is **deprecated and has no effect**; branding depends on player size and other signals.
- `showinfo` was removed.
- `rel=0` only restricts related videos to the same channel; it can't turn them off.
- `playsinline` only affects iOS.
- To loop a single video, set `playlist` to that same video ID.

**Policy constraints** (they decide the layout):

- **Size:** at least 200x200 px; at least 480x270 recommended for 16:9 ([Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality)).
- **Overlays:** "You must not display overlays, frames, or other visual elements in front of any part of a YouTube embedded player". **Our title, buttons and gradients can't cover a YouTube trailer.** The usual TikTok layout (UI drawn over the video) only works for Jellyfin-served video. For YouTube, use a 16:9 player area with our UI above and below it.
- **Visibility and count:** autoplay may start only once more than half of the player is visible, and **only one player per page or screen may autoplay**.
- **Player integrity:** we must not modify or block player features, ads, attribution or links; must not play in the background; and must not download, cache, or separate audio from video ([Developer Policies](https://developers.google.com/youtube/terms/developer-policies) III.E.1, III.I.4–9).
- **Privacy:** users must agree to a privacy policy that discloses third-party content and data collection (III.A.2). Even a self-hosted app should include a privacy notice about YouTube embeds.

**Privacy-enhanced mode** reduces cookies before playback, but it still writes a localStorage identifier (`yt-remote-device-id`), and the IFrame API script itself loads from youtube.com ([Stefan Judis](https://www.stefanjudis.com/blog/the-lie-of-youtubes-privacy-enhanced-embed-mode), [lite-youtube-embed notes](https://github.com/paulirish/lite-youtube-embed)). Treat it as **less tracking, not no tracking**. Consider a "click to load YouTube" privacy setting.

**Error 153 (since late 2025):** YouTube now requires the embedding page's referrer (error code `embedder.identity.missing.referrer`). `Referrer-Policy: no-referrer` or `same-origin` breaks embeds; use `strict-origin-when-cross-origin`, the browser default ([Simon Willison](https://til.simonwillison.net/youtube/fixing-153-embed)). This matters because self-hosters often add strict headers in their reverse proxy, so our docs need to call it out.

**Performance:** one embed costs about 540 KB to 1 MB of JavaScript. A 2022 measurement found 679 KB and 920 ms of main-thread blocking for one embed, and 1.33 MB / 2.1 s for two, so the cost grows linearly ([Smashing](https://www.smashingmagazine.com/2022/02/reducing-web-carbon-footprint-optimizing-social-media-embeds), [Lighthouse](https://developer.chrome.com/docs/lighthouse/performance/third-party-facades)). **Never create one iframe per card.**

**Shared-player pattern:**

1. Create **one** `YT.Player` when the feed mounts, before any gesture, so later activation can propagate to it.
2. Position it over the active card's 16:9 slot with CSS (`position: fixed` plus `transform`). **Don't move the iframe in the DOM, because that reloads it.** `moveBefore()` preserves state in Chromium and Firefox but not in Safari ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/moveBefore)).
3. When a card becomes active, call `loadVideoById({videoId,startSeconds})`. Queueing functions switch videos without `stopVideo` ([API reference](https://developers.google.com/youtube/iframe_api_reference)).
4. When it deactivates, call `pauseVideo()`. Keep the poster visible until the player reports `PLAYING`.
5. Handle `onAutoplayBlocked` (added in November 2023) and `onError`. Embedding-disabled or removed videos should fall back to the next trailer source.

**Risk to spike:** on iOS, calling `unMute()` through the API after a tap in our page may not count as a gesture inside the YouTube iframe ([Webflow note](https://flowout.gitbook.io/vidzflow/can-i-use-a-custom-mute-unmute-button-in-webflow), [WebKit bug 239781](https://bugs.webkit.org/show_bug.cgi?id=239781)). Fallbacks:

- show YouTube's own controls (`controls=1`) so the user taps inside the iframe for sound; or
- keep YouTube previews muted, with a "Watch trailer with sound" action that opens a larger player.

### 4.3 Trailer sources

| Source | Fit for the autoplay feed | Legal / terms | Cost | Notes |
|---|---|---|---|---|
| **Jellyfin local trailers** | **Best.** Same-origin `<video>`, full control of the UI, crop-to-fill, overlays allowed | Our users' own files | Server storage; possibly a transcode for iOS if the file isn't H.264/AAC MP4 | Users can fill them with tools like Trailarr. That happens outside our app and is the user's choice. |
| **YouTube RemoteTrailers** (iframe) | Good but constrained: one player, no overlays, 16:9, blocked by Low Power Mode | Allowed within YouTube's terms | 0.5–1 MB of JS, paid once with a shared player | Links go dead; embedding can be disabled |
| **Clip of the actual media** from Jellyfin | Good: same-origin and full control. Risk of spoilers; start 10–20% in, muted | Ours | **Transcoding CPU on the Jellyfin server** unless the file can be direct-played. Stop the encode when the card is left. | Use a low bitrate. Prefer direct stream plus a `#t=` start offset when codecs allow. Details in the Jellyfin doc. |
| **TMDB videos** (`/movie/{id}/videos`) | Same as YouTube, since it returns YouTube keys ([TMDB reference](https://developer.themoviedb.org/reference/movie-videos)). Useful when Jellyfin has no RemoteTrailers | Free for non-commercial use with attribution ("This product uses the TMDB API but is not endorsed or certified by TMDB"); commercial use needs an agreement ([TMDB FAQ](https://developer.themoviedb.org/docs/faq)) | API key kept on the server | – |
| **Extracting YouTube streams** (yt-dlp, youtubei.js 18.3.0, @distube/ytdl-core 5.2.3) | Would give the best UX | **Prohibited:** YouTube Developer Policies III.E.1 (no download, cache or store), III.I.7 (no separating audio or video), III.E.6 (no scraping). Possible anti-circumvention liability. **Breaks often:** PO tokens are now bound to each video, some clients only get SABR streams, and yt-dlp has needed a JS runtime since 2025.11.12 ([yt-dlp PO token guide](https://github.com/yt-dlp/yt-dlp/wiki/PO-Token-Guide), [OSnews](https://www.osnews.com/story/143423/yt-dlp-will-soon-require-a-full-js-runtime-to-overcome-youtubes-js-challenges/)) | – | **Do not build this into the product.** |
| **Still backdrop** with a slow pan and zoom | Always works, including Low Power Mode and data saving | Ours | Trivial | **Mandatory fallback** |

### 4.4 Playing Jellyfin HLS in browsers

- **iOS Safari:** native HLS (`video.src = master.m3u8`). iPhone doesn't expose MSE, but since **iOS 17.1** it has **ManagedMediaSource**, and hls.js 1.5+ uses it automatically ([hls.js](https://github.com/video-dev/hls.js/), [Safari 17.1](https://webkit.org/blog/14735/)). Caveats with ManagedMediaSource:
  - AirPlay requires either `disableRemotePlayback = true` or an alternate HLS source;
  - the browser can evict buffered ranges under memory pressure ([practical notes](https://dev.to/masonwritescode/playing-hls-through-managed-media-source-on-iphone-with-hlsjs-3cn8));
  - Safari 27.2 fixed a stall when seeking into an unbuffered range ([Safari 27.2 notes](https://developer.apple.com/documentation/safari-release-notes/safari-27_2-release-notes.md)).

  Native HLS keeps AirPlay, the native fullscreen player, and better battery life.
- **Engine selection:**
  1. If the browser is Apple WebKit and `canPlayType('application/vnd.apple.mpegurl')` succeeds, use **native**. The hls.js README describes this "native first, but only where ManagedMediaSource exists" variant.
  2. Otherwise, if `Hls.isSupported()`, use **hls.js**.
  3. Otherwise, play a progressive MP4 direct stream.
- **Full playback on iPhone:** element fullscreen is still **not supported on iPhone**; only a video's native fullscreen via `webkitEnterFullscreen` works ([WebKit bug 206854](https://www2.webkit.org/show_bug.cgi?id=206854)). Our custom controls disappear in fullscreen. In a home-screen app, an in-page "theatre" view already fills the screen. PiP works in Safari but **not in home-screen apps** ([bug 303885](https://bugs.webkit.org/show_bug.cgi?id=303885)).
- **Short looping HLS on iOS:** an old bug made playback stutter at the start of the third loop ([Mux, 2021](https://mux.com/blog/mobile-safari-hls-bug-with-short-form-looping-videos); current status unverified). Don't loop previews; advance or stop instead.
- Jellyfin-side details (device profile, direct play vs transcode, TS vs fMP4 segments, HEVC) belong to the Jellyfin API doc.

| Player library | Version | Maintenance | Size (gz) | Fit |
|---|---|---|---|---|
| **hls.js** | 1.7.5 (2026-12-08) | Very active | **190 KB full / 120 KB light** (measured) | Default outside Apple. The light build drops subtitles and alternate audio, so use the full build for in-app playback, loaded only on the player route |
| Shaka Player | 5.3.8 (2026-12-11) | Active (Google) | **~298 KB** (measured, compiled build) | DASH, HLS and DRM; overkill for us |
| Video.js v10 (`@videojs/react`) | 10.9.0 | Stable since 2026-10-01; funded by Mux, built with Plyr, Vidstack and Media Chrome engineers ([Mux](https://www.mux.com/blog/video-js-v10-is-ready-for-your-mux-videos)) | About 18–25 KB for the UI (beta numbers) plus hls.js; the new SPF engine is smaller but CMAF-oriented and new ([Forasoft](https://www.forasoft.com/learn/video-streaming/articles-streaming/video-js-v10-spf)) | Consider if we want ready-made accessible controls |
| Vidstack 1.15.7 / Media Chrome 4.19.5 | – | Their teams now work on Video.js v10 | – | Avoid for new work |

**Recommendation:** hls.js plus our own controls in `packages/ui`, behind a `PlaybackEngine` interface (`native | hls | youtube`) in `packages/player`.

### 4.5 Building a vertical, full-screen (TikTok-style) feed

**Layout**

```css
.feed { position: fixed; inset: 0; overflow-y: auto; overscroll-behavior: contain;
        scroll-snap-type: y mandatory; }
.card { height: 100%; scroll-snap-align: start; scroll-snap-stop: always;
        padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom); }
/* <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"> */
```

- The document itself doesn't scroll, only the fixed container does, so Safari's toolbars stay put and the height stays stable.
- `dvh` values update in throttled steps while toolbars move ([web.dev](https://web.dev/blog/viewport-units)), so don't size snapped items with `dvh`. Use `svh` (or `100%` inside the fixed container). Viewport units have been supported since Safari 15.4 and Chrome 108.
- A home-screen app has no browser toolbars at all.

**Rendering only nearby cards:** render the active card plus or minus 2. Manual windowing is enough for full-height items; TanStack Virtual 3.15 is optional.

**Choosing the active card:**

- One IntersectionObserver on the scroll container with thresholds `[0, 0.5, 0.75]`.
- The card with the highest ratio of at least 0.75 becomes active once scrolling settles. Use `scrollend` (all engines since Safari 26.2, per [InfoQ](https://www.infoq.com/news/2026/04/safari-scrollend-support)) with a 150 ms debounce as fallback.
- YouTube needs more than 50% visibility anyway.

**Player pool:**

- 1 shared `<video>` for Jellyfin sources (unlocked by the first gesture).
- Optionally, 1 hidden preloader for the next local trailer on Android.
- 1 shared YouTube iframe.
- Cards render only posters and backdrops: Jellyfin image URLs with a width parameter and `srcset`.

**Preloading:**

- Preload **one item ahead in the scroll direction and nothing behind**. Prefetch posters for the next 3 and metadata through Query.
- iOS largely ignores `preload`, so Android benefits most from preloading.
- Industry experience: aggressive preloading caused memory growth, while playing one video at a time and preloading one ahead **halved peak memory** ([Expo/Tendbble](https://expo.dev/blog/shipping-a-performance-first-video-feed-how-tendbble-built-a-real-time-social-app-with-expo), [Meta / Media3](https://developer.android.com/blog/posts/instagram-and-facebook-deliver-instant-playback-and-boost-user-engagement-with-media3-preload-manager)).
- For hls.js previews, set a small `maxBufferLength` (about 10 s).

**Teardown and memory:**

- When a card is left: `pause()`, `removeAttribute('src')`, then `load()` to release the decoder.
- Call `hls.destroy()`.
- Tell Jellyfin to stop preview transcodes (see the Jellyfin doc).
- Use `stopVideo` on YouTube only rarely, as its docs advise.
- Pause on `visibilitychange` and `pagehide`.

**Failure states:** each card degrades in this order: local trailer, YouTube, clip, backdrop. This happens automatically on errors, `NotAllowedError`, or when the user chooses "data saver".

---

## 5. PWA

| | iOS / iPadOS 26–27 | Android Chrome |
|---|---|---|
| Install | Share, then Add to Home Screen. **Since iOS 26, home-screen sites open as web apps by default**, even without a manifest. No install prompt or `beforeinstallprompt`. Other browsers can install since 16.4 ([firt.dev, updated 2026-10-13](https://firt.dev/notes/pwa-ios/)) | Install prompt and `beforeinstallprompt`. Needs HTTPS and a manifest |
| Manifest | Supported: `name`, `short_name`, `icons`, `display` (`fullscreen` falls back to `standalone`, `minimal-ui` to `browser`), `start_url`, `id`, `scope`, `theme_color`. **Ignored:** `orientation`, `background_color`, `shortcuts`, maskable icons | Full support, including `orientation`, `shortcuts` and maskable icons |
| Storage | Separate from Safari. Login cookies are copied over since 17.2. Has its own days-of-use counter for the 7-day cap. Same quota as the browser ([WebKit storage policy](https://webkit.org/?p=14403)) | Standard |
| Media in standalone mode | Same autoplay rules, so Low Power Mode still blocks. **No PiP.** No element fullscreen on iPhone. Media Session since 15. Wake Lock in standalone since 18.4 | Media Session, PiP, fullscreen, and `screen.orientation.lock()` in fullscreen. **Installed sites may autoplay with sound** ([Chrome](https://developer.chrome.com/blog/autoplay)) |
| Push | Web Push for installed apps since 16.4 | Yes |

**Quirk to test:** on iOS 26.0 and 26.1, video and audio got stuck after reopening a home-screen app. It was **fixed in iOS 26.2** ([bug 300990](https://bugs.webkit.org/show_bug.cgi?id=300990)). Our real-device tests should cover relaunching the app.

**Service worker caching:**

- Precache the app shell (hashed assets).
- Jellyfin images, served same-origin through `/jf/...Images...` with the tag parameter so the URLs are effectively immutable: **CacheFirst** with an expiry (for example 500 entries or 30 days).
- API responses: no caching or NetworkFirst; TanStack Query handles in-memory caching.
- **Never cache video, HLS or YouTube.** Runtime caching of streamed media doesn't work because the browser only fetches partial (206) responses ([Workbox](https://developer.chrome.com/docs/workbox/serving-cached-audio-and-video)).
- Show an offline "Can't reach your server" page.
- Call `navigator.storage.persist()` in standalone mode.
- Show a reload prompt when a new service worker is waiting.

**Tooling options:**

- `vite-plugin-pwa` 2.0.0 in `injectManifest` mode. Note that Workbox 7.4.1 was last released in May 2026.
- Serwist 9.6.0, an active Workbox fork.
- A hand-written service worker of about 100 lines, using Vite's `build.manifest`.

Choose whichever has the smallest tree that passes the security scan.

**Media Session (full playback only):**

- Set `metadata`: title, series and episode, artwork from Jellyfin.
- Register action handlers for play, pause, seek back and forward, `seekto`, and next/previous episode, plus `setPositionState`. Wrap `setActionHandler` in try/catch ([web.dev](https://web.dev/articles/media-session)).
- Don't register it for muted previews, so they don't take over the lock screen.

---

## 6. Self-host packaging

### 6.1 One image, one process

The Node 26 + Hono process serves:

- `/` → the SPA. Hashed assets get `Cache-Control: immutable`; `index.html` and `sw.js` get `no-cache`.
- `/api/*` → the BFF.
- `/jf/*` → the allow-listed Jellyfin proxy.
- `/healthz` → the health check.

```dockerfile
# syntax=docker/dockerfile:1
# Build once on the build machine's native arch: the output is pure JS (no native addons thanks to node:sqlite)
FROM --platform=$BUILDPLATFORM node:26-slim AS build
WORKDIR /src
RUN npm i -g pnpm@12            # Corepack is no longer bundled from Node 25 on
COPY . .
RUN pnpm install --frozen-lockfile && pnpm -r build \
 && pnpm deploy --filter @wtw/server --prod /out/server \
 && cp -r apps/web/dist /out/server/public

FROM node:26-slim               # resolves per target arch (amd64/arm64)
ENV NODE_ENV=production PORT=8080 CONFIG_DIR=/config
WORKDIR /app
COPY --from=build --chown=node:node /out/server ./
USER node
VOLUME ["/config"]
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "dist/main.js"]
```

**Notes:**

- Build and push with `docker buildx build --platform linux/amd64,linux/arm64 --push` ([Docker docs](https://docs.docker.com/build/building/multi-platform/)). Because only the final stage depends on the target arch, there's no slow QEMU compilation.
- If we ever add a native addon (for example better-sqlite3), the install step has to run per target. GitHub's `ubuntu-24.04-arm` runners are free for public repos and generally available since August 2025 ([GitHub](https://github.blog/changelog/2025-08-07-arm64-hosted-runners-for-public-repositories-are-now-generally-available/)).
- Corepack is no longer bundled starting with Node 25 ([Node docs](https://nodejs.org/download/release/v25.8.0/docs/api/corepack.html)), which is why the Dockerfile installs pnpm with npm.
- Sign images and attach an SBOM, as Seerr does.

### 6.2 Configuration through environment variables

| Variable | Example | Purpose |
|---|---|---|
| `JELLYFIN_URL` | `http://jellyfin:8096` | Jellyfin address as seen from the server |
| `PUBLIC_URL` or `BASE_PATH` | `https://media.example.com/wtw` or `/wtw` | Public origin and sub-path |
| `PORT` | `8080` | Listen port |
| `TRUST_PROXY` | `true` or a CIDR | Honour `X-Forwarded-*` headers |
| `SESSION_SECRET` | (generated and stored in `/config` if unset) | Cookie signing |
| `TMDB_API_KEY` | – | Optional extra trailers |
| `MEDIA_MODE` | `proxy` or `direct` | Section 3.1 |
| `LOG_LEVEL`, `TZ` | `info`, `Europe/Paris` | Operations |

Parse everything with one Valibot schema at startup and fail fast with clear errors. Expose only safe values to the browser.

### 6.3 Hosting under a sub-path (for example `/wtw/`) with one image

The base path is normally baked into a Vite build, which doesn't work for a single image. A robust pattern:

1. Build with `base: './'`, which Vite documents for when the base path isn't known in advance ([Vite build guide](https://vite.dev/guide/build.html)).
2. The server rewrites `index.html` at startup to add `<base href="${BASE_PATH}/">` and `window.__WTW_CONFIG__`. Without `<base>`, relative asset URLs break on deep links such as `/wtw/title/123`. `X-Forwarded-Prefix` alone isn't reliable ([discussion](https://github.com/coder/mux/pull/3184)).
3. The router's `basepath` comes from `document.baseURI`. The service worker is registered with `scope: BASE_PATH + '/'`. Cookies use `Path=BASE_PATH`.
4. Test both root and sub-path hosting in CI. **Seerr does not support sub-paths** ("Base URLs cannot be configured in Seerr… only subdomain configurations are supported", per the [Seerr docs](http://docs.seerr.dev/extending-seerr/reverse-proxy/)), so supporting them would set us apart.

### 6.4 Reverse proxy and HTTPS

**Headers we document and set by default:**

- `Referrer-Policy: strict-origin-when-cross-origin` (YouTube Error 153).
- CSP: `frame-src https://www.youtube-nocookie.com https://www.youtube.com`, `script-src 'self' https://www.youtube.com`, `img-src 'self' data: https://i.ytimg.com`.
- `Permissions-Policy: autoplay=(self "https://www.youtube-nocookie.com")`.
- WebSocket pass-through, if we later relay Jellyfin's websocket.
- No response buffering on `/jf/*`, so streams flow.

**Why HTTPS matters:**

- **Secure contexts only:** service workers, Web Crypto, Screen Wake Lock, Web Share, Clipboard, Push, Notifications, Storage persistence and EME ([MDN](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts/features_restricted_to_secure_contexts)), plus `crypto.randomUUID()`. Install prompts on Android also need HTTPS.
- **Plain HTTP on the LAN still works** for the core feed, but with no offline support, no Android install, and no `crypto.subtle`. So don't use Web Crypto in core code paths.
- **Easy HTTPS for home users:** Caddy or Traefik with a Let's Encrypt DNS challenge, Tailscale Serve or `tailscale cert` (`*.ts.net`), or Cloudflare Tunnel. Ship example configs.

### 6.5 How Seerr (formerly Jellyseerr and Overseerr) packages itself

Jellyseerr and Overseerr merged into **Seerr**, released 2026-02-10 ([release post](https://docs.seerr.dev/blog/seerr-release/)). Its packaging ([Docker docs](https://docs.seerr.dev/getting-started/docker/)):

- Image `ghcr.io/seerr-team/seerr`, mirrored at `seerr/seerr` on Docker Hub. Tags: `latest`, `vX.Y.Z`, `vX`, `vX.Y`, `develop`.
- **Signed images with an SBOM**; runs as the non-root `node` user (UID 1000).
- `--init`, `no-new-privileges`, `cap-drop ALL`.
- Config volume at `/app/config`, with SQLite by default and optional PostgreSQL.
- Environment variables `TZ`, `PORT` and `LOG_LEVEL`.
- Health check with `wget` against a public settings endpoint.
- Warns about SQLite on SMB and Windows mounts.
- Its predecessor's Docker Hub tags were published for amd64 and arm64 ([Docker Hub](https://hub.docker.com/r/fallenbagel/jellyseerr/tags)).
- **No base-URL support.**

**What we should copy:** GHCR plus Docker Hub, signed images with an SBOM, non-root UID 1000, the init process, a health check, `/config` as the single volume, and the SQLite-on-network-share warning. **Where we should go further:** first-class sub-path support and documented security headers.

---

## Open questions / risks

### Decisions for the product owner

1. **Styling:** accept styled-components 6.7 with the guardrails in section 1.5 (recommended), or start directly on a zero-runtime library (Linaria or `@yak/react`) with an almost identical API?
2. **YouTube UX trade-off:** accept that YouTube trailers are letterboxed 16:9, have nothing drawn over them, and stay muted on iOS until a tap inside the player? Or prioritise **local trailers**, and recommend that users fill them with their own tools?
3. **Previews from the actual media:** enable them by default? They add transcoding load on the Jellyfin server and a spoiler risk. Proposal: opt-in per server, only when direct play is possible, starting 10–20% in.
4. **Media path:** proxy all media through the BFF (recommended default), or also support a "direct" mode that exposes the token in URLs?
5. **HTTPS stance:** "HTTPS recommended, LAN HTTP degraded" (no PWA or offline) vs "HTTPS required"?
6. **Sub-path hosting:** commit to supporting it? It costs CI time, but Seerr doesn't offer it.
7. **Router:** confirm TanStack Router over React Router 8.
8. **Runtime:** confirm Node 26 LTS. Bun stays a possible later swap.
9. **Privacy:** add a "click to load YouTube" mode and an in-app privacy notice, as the YouTube API terms (III.A.2) require?
10. **Device budget:** at least one current iPhone and one mid-range Android phone for testing are a must.

### Risks

- **iOS Low Power Mode** turns the feed into still images for many iPhone users. The "trailers that spark interest" promise has to survive without motion: design for the poster state first.
- **YouTube policy and behaviour changes** (Error 153 is a recent example). A TikTok-style UI has to stay compliant: no overlays, one autoplaying player, more than 50% visible.
- **Unmuting the YouTube iframe on iOS** from our own button is uncertain. Spike it in week 1 on a real device.
- **Decoder and memory limits** on low-end Android and older iPhones. Enforce the player pool (1 video, 1 iframe, 1 optional preloader) and the teardown discipline.
- **styled-components has one maintainer.** Mitigated by the token, CSS-variable and confinement rules.
- **Freshness risks:** Hono 5 is 6 days old, TypeScript 7 has no JS API yet (7.1 is at RC), and `node:sqlite` is a release candidate. Each has a fallback: Hono 4.13, the TS 6 alias, better-sqlite3.
- **Jellyfin transcoding load** from previews and HLS, and leftover encodes if teardown fails. Verify the stop-encoding API in the Jellyfin doc.
- **iOS home-screen regressions** (the 26.0/26.1 relaunch bug, no PiP). Keep the app fully usable in Safari, not only as an installed PWA.
- **Supply chain:** the org requires a security scan of every package listed here. Use pnpm `allowBuilds`, `strictDepBuilds`, `minimumReleaseAge` and `trustPolicy` to reduce exposure. The heaviest trees to review are Storybook, workbox-build (if chosen), Fastify plugins (if chosen) and `@yak/react` (it pulls in `@swc/core`).
- **Legal:** the product must not include YouTube stream extraction. If users run third-party trailer downloaders, that happens outside our app.
