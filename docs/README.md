# docs

Research and decisions for **what-to-watch**, a self-hosted, mobile-first "what should I watch?" app for Jellyfin.

Suggested reading order:

1. [`overview.md`](overview.md): the idea, architecture, screens, roadmap and risks, on one page.
2. [`decisions.md`](decisions.md): every product decision (D1–D13), technical default (D14–D28) and later decision (D29–D61, including in-app playback and Phase 4 recommendations), with the reasoning behind each.
3. [`architecture/`](architecture/): architecture decision records.
   - [`001-deployment-targets.md`](architecture/001-deployment-targets.md): one codebase, Docker and Vercel.
4. [`security/`](security/): dependency scan reports (org policy D9).
5. [`research/`](research/): the detailed research behind them, with sources:
   - [`jellyfin-api.md`](research/jellyfin-api.md): integrating with Jellyfin 10.11 / 12.x.
   - [`recommender.md`](research/recommender.md): how to recommend from one household's library.
   - [`holyarrs-ui-ux.md`](research/holyarrs-ui-ux.md): HolyArrs UI/UX teardown and our UI kit inventory.
   - [`frontend-stack-and-playback.md`](research/frontend-stack-and-playback.md): stack, styled-components status, mobile video, PWA, packaging.

Research snapshot date: 2026-12-14. Library versions and API details go stale, so re-check them before relying on them.
