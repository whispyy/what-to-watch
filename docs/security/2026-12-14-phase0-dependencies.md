# Dependency scan: Phase 0 (2026-12-14)

**Verdict: PASS.** The libraries below are approved for installation. Procedure: [`scripts/security/README.md`](../../scripts/security/README.md).

## Scope

Direct dependencies, pinned to the newest version published at least 14 days before the scan (cutoff 2026-11-30):

| Package                                      | Version                 | Use                      | Notes                                                                               |
| -------------------------------------------- | ----------------------- | ------------------------ | ----------------------------------------------------------------------------------- |
| react, react-dom                             | 19.3.1                  | UI runtime               |                                                                                     |
| styled-components                            | 6.7.0                   | UI kit styling (D1, D27) | Revived after the 2025 maintenance mode. Single maintainer, see the D27 guardrails. |
| @fontsource-variable/geist                   | 5.3.0                   | Self-hosted Geist font   | CSS and woff2 only, no JS, no dependencies, OFL-1.1                                 |
| hono                                         | 4.13.23                 | BFF (Node + Vercel)      | 5.0.0 is only 6 days old (published 2026-12-08). Revisit after the cooldown.        |
| @hono/node-server                            | 2.1.11                  | Node adapter (Docker)    | Peer: `hono ^4 \|\| ^5`                                                             |
| vite                                         | 8.4.0                   | Build and dev server     |                                                                                     |
| @vitejs/plugin-react                         | 6.3.0                   | React fast refresh       |                                                                                     |
| typescript                                   | 7.0.2                   | Type-checking only       | Native Go binary. Run-tested on macOS 11 x64 at install time.                       |
| @types/react, @types/react-dom, @types/node  | 19.3.3, 19.3.0, 22.20.7 | Types                    |                                                                                     |
| vitest                                       | 5.1.2                   | Unit tests               |                                                                                     |
| @testing-library/react, @testing-library/dom | 16.3.3, 10.4.2          | Component tests          |                                                                                     |
| jsdom                                        | 31.0.1                  | Test DOM                 |                                                                                     |
| @biomejs/biome                               | 2.6.9                   | Lint and format          | Native Rust binary                                                                  |

The resolved tree has 158 packages in the lockfile, 104 of them installed on darwin-x64 (the rest are other platforms' native binaries).

## Results

| Check                                                                                                                   | Result                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `npm audit` (GitHub advisory DB)                                                                                        | 0 vulnerabilities                                                                                                  |
| `npm audit signatures`                                                                                                  | 104/104 verified registry signatures; 46 with verified provenance attestations                                     |
| OSV.dev, all 158 package versions (incl. `MAL-` malware entries)                                                        | 0 advisories                                                                                                       |
| Versions younger than 14 days anywhere in the tree                                                                      | none                                                                                                               |
| Non-registry tarballs / git dependencies                                                                                | none                                                                                                               |
| Deprecated packages                                                                                                     | none                                                                                                               |
| Real install-time scripts                                                                                               | `fsevents@2.3.3` only (macOS file watcher). It ships a prebuilt binary, and `ignore-scripts` prevents the rebuild. |
| Obfuscation (`_0x…`), hex blobs, exfiltration endpoints (webhooks, pastebin, ngrok…)                                    | none                                                                                                               |
| Known IOCs: `plain-crypto-js` (axios, Mar 2026), Shai-Hulud (`setup_bun.js`, `bun_environment.js`, trufflehog), TeamPCP | none                                                                                                               |

### Heuristic hits reviewed, all benign

| Package                                                              | Pattern                               | What it actually is                                                           |
| -------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------- |
| vite, vitest                                                         | mentions of `.npmrc`, `.env`, `*.pem` | The dev server's **deny list** (`server.fs.deny`), which protects those files |
| vite                                                                 | big `Buffer.from(…)`                  | An embedded xxhash64 WebAssembly module                                       |
| undici                                                               | big base64                            | The embedded llhttp WebAssembly parser                                        |
| whatwg-url                                                           | `eval`                                | Feature probe: `globalObject.eval("(async function* () {})")`                 |
| rolldown                                                             | `new Function`                        | Plugin utility helper                                                         |
| jsdom                                                                | `eval`                                | Runs page scripts inside its VM (it's a browser emulator)                     |
| typescript 7                                                         | `child_process`, `net`                | Starts its native `tsc` binary; vendored vscode-jsonrpc for IPC               |
| vite, vitest, tinyexec, why-is-node-running, detect-libc             | `child_process`                       | Opening the browser, running tests, reading `ldd` for libc detection          |
| jsdom, lightningcss, lru-cache, stylis, tinyexec, undici, whatwg-url | `prepare` scripts                     | Maintainer build hooks. npm never runs `prepare` for registry installs.       |

## Residual risks and follow-ups

- **Long-unchanged leaf packages** (published 4+ years ago, 1 maintainer): css-color-keywords, camelize (styled-components deps), js-tokens, ansi-regex/ansi-styles, pretty-format, react-is@17 (test tooling), saxes, xmlchars, is-potential-custom-element-name (jsdom). They're small and stable. The risk is a future account takeover, which the 14-day cooldown and lockfile pinning mitigate.
- **Native binaries** (TypeScript 7, Biome, Rolldown, lightningcss) can't be meaningfully grepped. We rely on registry signatures and provenance, which are verified.
- Linux (Docker) binaries resolve to the same pinned versions and signatures. Re-run the scan inside the Docker build stage once Docker is available.
- **Re-scan** whenever a dependency is added or bumped. Phase 1 will add TanStack Router and Query and hls.js.

## Addendum: Phase 1 (2026-12-15)

| Package | Version | Use | Result |
|---|---|---|---|
| @tanstack/react-query (+ @tanstack/query-core) | 5.108.4 | Server-state cache in the web app | **PASS**: 0 audit findings, 3/3 signatures and attestations verified, 0 OSV advisories, no install scripts, nothing younger than 14 days, 0 heuristic hits |

Considered and **not adopted**: `@tanstack/react-router` (pulls router-core, history, store, isbot) and `react-router` 8. With 7 client-side routes, a ~100-line in-house router on the History API avoids that supply-chain surface (D37).

### Runtime third-party script: YouTube IFrame Player API (D22, D39)

There's no npm package to scan here. The browser loads `https://www.youtube.com/iframe_api` (and YouTube's widget script) when a YouTube trailer is about to play.

- **Scope:** loaded on demand, never on the sign-in screen. The player itself runs in a cross-origin `youtube-nocookie.com` iframe.
- **Exposure:** the widget script runs in our page origin. It can't read our session cookie (httpOnly), and the Jellyfin token never reaches the page in proxy mode (Docker).
- **Residual risk:** we trust Google's script, which is the standard trade-off of embedding YouTube. **Mitigated in Phase 2:** the CSP allows only these YouTube origins (D47), and a per-device privacy mode loads YouTube only after a tap (D48).

## Addendum: Phase 3 (2026-12-16)

| Package | Version | Use | Result |
|---|---|---|---|
| hls.js | 1.7.4 (2026-10-28; 1.7.5 is younger than 14 days) | HLS playback outside Apple devices, lazy-loaded by the player | **PASS**: 0 audit findings, signature and provenance attestation verified, 0 OSV advisories, no install scripts (its `prepare: husky` never runs for registry installs), no dependencies, 0 heuristic hits |

Manual review of `dist/hls.mjs`: no `eval`, `new Function`, cookie or storage access. Every URL in the bundle is a comment (spec and issue links). Network calls go only to the playlist, segment and key URLs the app hands it. Its optional inline worker uses a `blob:` URL; we turn it off (`enableWorker: false`), so the CSP keeps `worker-src 'self'`. The installed tarball's integrity hash matches the scanned one.
