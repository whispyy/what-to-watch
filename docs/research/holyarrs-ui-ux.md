# HolyArrs UI/UX teardown (reference for what-to-watch)

Date: 2026-12-14. Scope: what HolyArrs does in Explore, the title page, trailers, posters, rails, sheets, navigation, motion and theming, with a focus on phones and touch. For each part we say what to copy (the pattern) and what to do differently.

> License note (see D3 in `docs/decisions.md`): HolyArrs is AGPL-3.0. This document describes behaviour, layout and measured design values in our own words and tables. None of its code, CSS or assets go into our repo. Values below are **reference measurements**; our tokens are our own, even where they land close.

---

## TL;DR

- **Look:** a near-black canvas (`#0b0b0c`) with three grey surface steps and one saturated red accent. The light theme exists, but **anything on artwork stays dark in both themes** (hero, banners, category tiles), so the "streaming app" look holds either way. One sans font (Geist Variable) everywhere, plus a condensed all-caps face (Anton) for category wordmarks. Radii 6/10/12/16/20/24, a 4px spacing grid, 44px touch targets.
- **Signature pattern:** big rounded **hero billboard** (Ken Burns over up to 4 backdrops, then the trailer crossfades in after 1.5s in view, muted). After 6s the synopsis folds away so the video "takes over". Under the hero sit horizontal **rails** of 2:3 posters or 16:9 cards with the title logo burned in.
- **Hover-to-play:** on a mouse, resting 400 ms on a card grows it with a FLIP into a fixed 414px **preview card** (16:9 media plus an info panel). The trailer loads at once but stays hidden for 1.2s while the card settles, then fades in. It's muted, loops, has sound and expand buttons, and only one video plays at a time. Expand grows into a full-screen "theater" that resumes at the same second.
- **Trailers** are `<video muted playsinline autoplay>` fed by YouTube **direct stream URLs that the Go backend resolves**, with a server relay as fallback and the youtube-nocookie iframe as the last resort. That pipeline is fragile and ToS-grey, and we don't need it: we have Jellyfin local trailers and media streams.
- **On phones HolyArrs is mostly static:** autoplay is **off by default on phones** (narrower than 768px or no hover), there is no hover card, and a tap opens the title page. They adapt well (bottom tab bar, bottom sheets with drag-to-close, 44px targets, peeking rails, no top bar), but **the trailer experience basically disappears on mobile.**
- **Our opportunity, and my recommendation:** on phones, Explore should be a **vertical, full-screen, swipeable trailer feed** (one video, snap paging, muted by default with a persistent sound toggle, actions in the thumb zone). Keep the HolyArrs-style hero and rails as the "Browse" view, and add a **long-press preview sheet** as the touch replacement for hover.
- **MVP kit (about 20 components):** tokens/theme, AppShell + BottomTabBar + NavRail, HeroBillboard + KenBurns, TrailerPlayer + playback coordinator, Rail, PosterCard, WideCard, TrailerFeed + FeedItem, Sheet (bottom sheet), TitleHero, MetaLine/ScoreChips, CastRail, Chip, Button/IconButton/GlassButton, SegmentedControl, Skeleton, ProgressBar, EmptyState, ArtPlaceholder.

---

## 0. Sources and method

- Repo: https://github.com/HolyArrs/HolyArrs at `main` = `1a6a399c` (2026-12-14). Files were read through the GitHub API, nothing was cloned and **no HolyArrs code was run**. Paths below are relative to `app/frontend/src/` unless stated.
- Key files: `lib/core/tokens.css`, `app.css`, `lib/core/motion.ts`, `lib/core/trailer/{trailer.ts,autoplay.svelte.ts}`, `lib/ui/{Billboard,HeroMotion,GrowCard,HoverPreview,PosterCard,WideCard,Shelf,Sheet,TrailerPlayer,TitleHero,Button,IconButton,ActionButton,Chip,Badge,SegmentedControl,Skeleton,ProgressBar,CardBadges,StatusPill,EmptyState,PersonCircle,RatingsStrip}.svelte`, `lib/ui/{grow.ts,hero-quiet.ts,drag-scroll.ts,row-window.ts,lazy-art.ts,sheet-drag.ts,rove.ts}`, `lib/discover/{ExploreHero,CategoryStrip,GenreBanner,BrowseTile,PopularRail,TopServicesRow,TitlePage,TitleScores,TitleTrailers,scroll-bar.svelte}`, `routes/explore/+page.svelte`, `routes/+layout.svelte`, `routes/(frame)/{AppShell,Sidebar,TopBar,TabBar,Theater,nav}`.
- Docs: `docs/discover/explore.md`, `docs/library/trailers.md` (repo), https://docs.holyarrs.com.
- Visuals: README clips at https://raw.githubusercontent.com/HolyArrs/.github/main/profile/ (`hero-dark.webp` and `clip-explore-dark.webp`, frames extracted and viewed; `clip-home-dark.webp`, `tiles-dark.png`, `hero-light.webp`). Tour stills on https://holyarrs.com: `whats-new/updates/tour/explore-movies-top-dark-720.jpg` and `title-movie-top-dark-720.jpg`. There are no public phone screenshots. Phone behaviour comes from the code and from `app/tests/whole-app/phone*.spec.ts`.

---

## 1. Design language

### 1.1 Colour

The palette is iOS-flavoured greys with a single red accent. Status colours are Apple system hues.

| Role | Dark (default look) | Light | Notes |
|---|---|---|---|
| Page background | `#0b0b0c` | `#ffffff` | Body background |
| Surface 1 (cards, sheets, preview card) | `#161618` | `#ffffff` | |
| Surface 2 (chips, inputs, segmented track) | `#1e1e21` | `#f2f2f4` | |
| Surface 3 (hover, selected nav pill) | `#2a2a2e` | `#e9e9ec` | |
| Hairline / strong hairline | white 9% / 18% | black 8% / 16% | In dark mode, cards also get a 1px hairline ring |
| Text / muted / faint | `#f5f5f7` / `#a1a1a6` / `#7c7c80` | `#1d1d1f` / `#6e6e73` / `#8e8e93` | |
| Accent (icons, links) | `#ff453a` | `#e5352b` (text `#cf2c23`) | One red, used sparingly |
| Accent fill (primary button) | `#d42d24` (hover `#c42a21`) | same | White text on top |
| Accent soft (tint) | red 16% | red 10% | Selected tint, input focus glow |
| OK / wait / fail / info | `#30d158` / `#ffb340` / `#ff6961` / `#409cff` | `#248a3d` / `#b25000` / `#d70015` / `#0071e3` | |
| Scrim behind modals | black 60% | black 40% | |

**"On-art" colours are identical in both themes**, because art is always darkened first: text is white (90% "soft", 84% "muted"), glass fills are white 16% (28% on hover), rings are white 22%, and art scrims run from black 86% through 55% to 0%. Card ownership marks are solid circles (green `#1f9d48`, indigo `#4f46e5`, amber `#f0a020`, red `#d92d20`) with a thin dark ring.

**Art surfaces stay dark in light mode** (hero, genre banner, category tiles, preview media, theater), so the light theme only changes chrome, text pages and rails (see `hero-light.webp`). That's a cheap way to support light mode without breaking the cinematic feel.

Skeletons use surface-2 with a 3% accent tint, and the shimmer highlight is surface-2 with 8–10% accent.

### 1.2 Surfaces, glass, blur

- **Frosted chrome.** The sidebar, top bar and tab bar are translucent (surface at about 86% opacity) with a strong backdrop blur plus saturation boost (about 180% saturate, 20px blur). On desktop one shared blur layer sits behind the sidebar and top bar together, so the "L" reads as one material.
- **Over a hero the top bar becomes fully clear** (no tint, no line, no blur) and frosts back in once the hero has scrolled under it (an `over-hero` class on `<html>`, set from the hero's position).
- **Glass controls on art:** pill or round buttons filled with white at 14–16%, a white 22% border, 16–20px blur. The primary hero action is **solid white with dark text** (Netflix/Apple TV style), not red.
- **Glass pills on the page:** the search field, breadcrumbs and pinned scope tabs use surface-2 at about 70%, a 20px blur, a soft 24px drop shadow and a 0.5px text-coloured hairline.
- An optional "Glass" theme pushes the blur to 30–40px and makes sheets and menus see-through. Under `prefers-reduced-transparency` everything goes solid, and on coarse pointers fewer blurred layers are kept (performance).

### 1.3 Typography

- **Font:** Geist Variable for display, UI *and* "mono" (no monospace anywhere). Body tracking is slightly negative (−0.006em), `tabular-nums` is on globally, plus antialiased smoothing.
- **Condensed accent face:** Anton (all caps, tight) for category tile wordmarks and the day words in the "This week" rail. Wordmarks are auto-sized so the word fits the tile on one line.
- Type scale (an iOS-like named scale):

| Token | Size / line-height | Weight | Tracking | Used for |
|---|---|---|---|---|
| Large title | 34 / 1.12 | 700 | −0.022em | Page titles |
| Title 1 | 28 / 1.15 | 700 | −0.02em | |
| Title 2 | 22 / 1.2 | 700 | −0.018em | **Rail titles** |
| Title 3 | 19 / 1.25 | 600 | −0.014em | Sheet titles, empty states |
| Headline | 16 / 1.35 | 600 | | Buttons, preview card title |
| Body | 15 / 1.5 | 400 | | |
| Callout | 14 / 1.4 | 400 | | Rail subtitle, "See all" |
| Subhead | 13 / 1.35 | 500 | | Card title (bumped to 14/600) |
| Footnote | 12 / 1.3 | 500 | | Card subtitle, facts line |
| Caption | 11 / 1.25 | 600 | | Badges, tab bar labels |

- **Hero name** (when there's no logo): 800 weight, fluid 36–64px, −0.03em, `text-wrap: balance`, soft text shadow. **The title logo image is preferred everywhere** (hero, wide cards, preview card). Dark logos are detected by sampling the image and turned white.
- **Genre banner name:** 800 weight, fluid 40–92px (container-relative).
- **Category eyebrow:** 10px, 600, uppercase, 0.14em tracking, accent-tinted ("COLLECTION", "GENRE", "MOOD", "STORY", "WORLD").
- **Top 10 numbers:** huge (about 50% of the column width), 800 weight, filled with the page colour and a 3px muted stroke, so they look like outlined numerals.

### 1.4 Shape, spacing, elevation

| | Values |
|---|---|
| Radii | small 6, button 10, card 12, panel 16, modal 20, pill 999. Hero billboard 24 (16 on phones). Category tile 14. Segmented thumb 8. A global radius-scale multiplier lets themes square everything off |
| Spacing | 4px grid: 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Page gutter is fluid from 16 to 40px (3vw). Gap between Explore sections 32px (26 on phones) |
| Rail gap | 16px (12 on phones). **Wide-card rows are almost edge to edge with a 5px gap** on ≥768px |
| Layout constants | Touch target 44. Sidebar 260 expanded / 72 rail. Top bar 56. Tab bar 60 + safe area. Poster 2:3, wide 16:9 |
| Shadows (dark) | card: 1–2px plus 4–12px soft blur at about 30% black, plus hairline ring. Lift (hover): 2–4px plus 12–28px at about 40%. Modal: 24–64px at about 56%. Preview card: 18–48px at 42% plus 4–14px at 28%. Light mode uses the same shapes at roughly 6–24% |
| Focus ring | 2px page-coloured gap plus 2px accent ring, **shown only after keyboard input** (`<html data-input="keyboard">`) |

### 1.5 Z-index layers (observed)

| Layer | z |
|---|---|
| Hero lifted while its popover is open | 10 |
| Sticky scope pills | 20 |
| Search mosaic reveal | 25 |
| Shared frosted frame layer (desktop) | 29 |
| Top bar (sticky) | 30 |
| Phone tab bar | 35 |
| Tablet sidebar scrim | 39 |
| Sidebar | 40 |
| Banners (safe mode) | 50 |
| **Hover/grow preview card**, CSS tooltips | 60 |
| Popover/menu panels | 70 |
| Skip link | 100 |
| Sheets, theater (native `<dialog>`, top layer) | top layer |

### 1.6 Breakpoints

- **Phone < 768**, **tablet 768–1119** (rail always collapsed; an expanded sidebar overlays with a scrim), **desktop ≥ 1120**, **ultrawide ≥ 2100** (content capped at 1800px and centred).
- Secondary: 360 / 420 / 479 (segmented labels shrink, icons drop), 599, 899 (title-page side grid goes to one column). There's also a "short landscape" rule (`max-height: 560px` and landscape) that shrinks the hero so its buttons stay above the fold.
- Container queries are used inside cards (logo box height tracks card width) and banners.
- Behaviour switches on **capabilities, not width**: `(hover: hover) and (pointer: fine)` gates hover lift, preview cards and trailer prefetch. `pointer: coarse` raises targets to 44px. `hover: none` hides tooltips and rail arrows.

### 1.7 Motion

One set of durations and easings for the whole app, mirrored in JS:

| Token | ms | Use |
|---|---|---|
| instant | 90 | Press down |
| fast | 150 | Hover/focus colour, tooltips, **every exit** |
| base | 240 | Menus, popovers, sheets and toasts entering, switches |
| slow | 360 | Images fading in, reveals, card lift, hover zoom |
| page | 300 | Page transitions |
| glide | 420 | Bars that follow scroll (top bar hide, pinned pills) |
| hero | 900 | Photo→video crossfade, hero text folding away |

- **Easings:** ease-out `cubic-bezier(.22,1,.36,1)` for anything entering. Ease-in `(.4,0,1,1)` for leaving. Ease-in-out `(.65,0,.35,1)` for big art crossfades. Glide `(.32,.72,0,1)`. A spring done with CSS `linear()` (about 6% overshoot) for pops and press release.
- **Micro:** card lift −3px, press scale 0.97 (button) / 0.92 (round) / 0.98 (card), rise-in 8px, stagger 30ms capped at 8 items. Only `transform` and `opacity` are animated; height folds use a grid-rows 0fr→1fr trick.
- **Specific:**
  - Preview grow 220ms `(.2,.8,.2,1)`, shrink 180ms `(.4,0,.6,1)`, info panel fade 150ms after a 120ms delay.
  - Theater open 420ms, close 380ms, controls 150ms.
  - Ken Burns: 26s alternate loop scaling 1.02→1.10 with a small drift, slides crossfade over 1.6s every 9s.
  - Genre banner art drifts on a 38s loop.
  - Skeleton sweep 1.6s.
  - Page view transition: old page fades out in 150ms, new page fades in plus rises 8px over 300ms. Poster art morphs into the title hero through View Transition names.
  - Top bar hides after 80px of downward scroll and returns after 24px up.
- **Theme speed presets:** "calm" (×0.6) and "lively". **Reduced motion** (OS or in-app switch) sets every duration to 0: no Ken Burns, no grow, no autoplay, still skeletons.

---

## 2. Layout and navigation

### Desktop (≥1120)
- **Left sidebar, 260px** (folds to a 72px icon rail; the choice is remembered). Brand at top, then grouped items with small grey section labels: Home, Explore, New & Popular / *Library*: Movies, TV shows, Music / *Your stuff*: Calendar, Requests / *Manage*: Downloads, History, Status, Settings. Count badges on the right. The **selected row is a surface-3 pill that slides** between rows (spring). The footer holds the avatar, name, role and a bell.
- **Sticky 56px top bar** over the content. The centre is a **glass search pill** (44px, "Shows, movies and people", Ctrl K). Detail pages add a back/forward glass pill and a breadcrumb pill on the left ("Explore › Heart of the Beast"). The bar is clear over a hero, **hides on scroll down and returns on scroll up**.
- Explore's **scope tabs** (All · Movies · TV shows · Music, plus Genres and Filters) are a sticky segmented control under the bar. When the bar hides they slide into its space and shrink (0.9 → 0.82) as a floating glass pill.

### Tablet (768–1119)
- The sidebar is always the 72px rail. Opening it overlays the content with a scrim.

### Phone (<768)
- **No sidebar and no top bar.** A **bottom tab bar** (60px plus safe area, translucent frosted) holds Home · Explore · Library · Search · (Requests) · **More/Manage**. The last tab opens a **bottom sheet** with every other place, alerts, account, theme switch, switch user and sign out.
  - Icons 22px, labels 11px.
  - The active tab gets a **red icon, but its label keeps the text colour** (contrast on a see-through bar).
  - Tabs have count badges and an attention dot.
- Explore's scope tabs pin to the top of the screen (below the safe area) and stretch full width.
- Page padding reserves room for the tab bar, and focused elements scroll clear of it (scroll-padding).
- Search lives in its own tab, since there's no top bar.

### Navigation behaviour worth copying
- **Back restores Explore exactly:** page scroll *and* each rail's sideways offset are saved in the history entry and restored once rows load (`lib/discover/explore-return.ts`).
- **Every open sheet step pushes a history entry**, so Android/browser Back closes the sheet instead of leaving the page.
- Page changes use the View Transitions API. The shell stays put and the poster art morphs into the hero.

---

## 3. Explore page anatomy and interaction model

Reference: `routes/explore/+page.svelte`, desktop screenshot `explore-movies-top-dark-720.jpg`, README clip `hero-dark.webp`.

### 3.1 Sections, top to bottom

1. **Scope tabs** (segmented: All / Movies / TV shows / Music) + **Genres** popover (a grid of genre tiles) + **Filters** (swaps the rails for a filtered poster grid with removable chips). The choice is kept in the URL (`?type=`) and on the device.
2. **Hero billboard** (`ExploreHero` → `Billboard`): one featured title picked by the server for each person (the docs say row order changes once a day, so the pick probably does too).
   - Rounded card (r24) inset by the gutter, **height about 77% of the viewport** (min 380px; also bounded by width ÷ 2.18).
   - Background: Ken Burns slideshow of up to 4 backdrops under four stacked dark gradients (bottom-left radial, left→right, bottom→top, a light top fade).
   - Content column (about 40–60% wide, bottom-left), in order:
     - **title logo** (max height fluid 80–140px), or the big name;
     - meta line "2026 · Science Fiction · Horror · Action";
     - small glass **"why" pills** ("New season", "Picked for you");
     - 3-line synopsis;
     - actions: **More info** (glass pill) and a round **+** (add/ask).
   - Trailer: see 3.3. On phones the hero is r16 and `min(560px, 120vw)` tall, the content goes full width, and the primary button stretches to share one row with the round buttons.
3. **Favourite-genre banner** (`GenreBanner`): "Picked from your library" eyebrow pill, the genre name huge ("Your Adventure"), one line ("20 in your library so far. 7 more you could ask for."), and "See the whole genre ›". A row of 4 posters sits on the right (layout 2) or along the bottom (layout 1), over slowly drifting art with a dark veil. The whole card is one link.
4. **Category strip** (`CategoryStrip`): a rail of short (84px) dark tiles. Each has an accent eyebrow plus a giant **condensed caps wordmark** ("HOLIDAY", "DRAMA", "COZY", "SUPERHEROES") over a **greyscale still at 30% opacity**. On hover the still colourises, rises to 60% and zooms 1.08, and the tile lifts 2px. They stay dark in light mode.
5. **"Top on your services"** (`TopServicesRow`): a single-select row of service **chips** (Netflix, Prime Video, Apple TV+…; picked chip is inverted, text-on-bg). Under it, a ranked **Top 10** with outlined numerals behind each poster.
6. **"New on your services"**, a wide-card row.
7. **Personal and chart rails** (`Shelf`): Top picks for you, Because you have…, Best new releases, Because you asked for…, Popular in your household, Hidden gems, decades, people rows, Returning soon, Finish the collection. **Browse by genre** (wide cards) is inserted part way down. More rows load from a sentinel 1.5 screens before the end (infinite tail). Rows dedupe titles across the first 8 rows.

### 3.2 Rails and cards

- **Rail (`Shelf`)**:
  - Header: title (Title 2, links to a "see all" page), optional muted subtitle, "See all ›" in accent on the right, optional tools row (chips).
  - Body: a horizontal grid of fixed-width columns with `scroll-snap: x mandatory`, bleeding into the page gutters (negative margin plus scroll-padding), hidden scrollbar, `overscroll-behavior-x: contain`.
  - **Paging arrows** (44px round, surface-1 with lift shadow) fade in on rail hover only and are hidden on touch. Each page moves 90% of the rail's visible width. Mouse drag-to-scroll has inertia, touch scrolls natively.
  - Sizes: poster rows **168px** (phone **54vw**). Wide rows **max(200px, (100vw−96px)/5.16)**, about 279px at 1536px. On phones a column is 78% of the desktop width so the next card peeks.
- **PosterCard**:
  - 2:3 art, r12, card shadow. On hover: lift −3px, lift shadow, image zoom 1.03.
  - Below the art: title (14/600, one line) and subtitle (footnote; under "All" it starts with the type word, "Movie · 2024").
  - Overlays: **ownership mark** (28px solid circle top-right with a glyph or a download ring), **freshness tab** (small red tab stuck to the bottom-centre edge: "New Release", "New Season", "New Episode", "Trending", "Coming"), and a **"+" glass button** bottom-right. The "+" shows on hover on desktop and **always on touch**. Progress bar along the bottom when relevant.
- **WideCard**: 16:9 art with the **title logo laid over the bottom-left** (40% of the width, height tied to card width) on a bottom scrim, so the card reads with no caption. A poster-only title gets a blurred, darkened poster fill with the poster inset.
- **Placeholders:** a generated initials tile tinted from the picture colour while art loads or when it's missing. A same-size skeleton row stands in until a rail mounts (no layout shift).

### 3.3 Interaction model (desktop, fine pointer only)

| Step | What happens | Value |
|---|---|---|
| Cards scroll into view | After a card has been on screen for **300ms**, its title joins a **batched** trailer lookup (watch margin 300px above / 600px below the viewport). Fine pointer only | `IN_VIEW_MS = 300` |
| Pointer enters a card | Hover is ignored if the page scrolled in the last 150ms and the pointer hasn't moved since, if a dialog is open, or if the pointer is within 12px of a rail arrow. Otherwise the **trailer URL lookup starts at once**, a **hidden muted `<video>` warms up** (plays to its first frame, then pauses; at most 3 warm players, dropped after 6s), and a dwell timer starts | — |
| Dwell | Card must rest **400ms** (per-device setting: on / slow = 1000ms / off). Keyboard focus opens it straight away | `GROW_DELAY = 400` |
| Grow | The card is portalled to `<body>` as a fixed element, **414px wide**, clamped inside the rail and clear of its arrows. A FLIP animation grows it from the art's rectangle (non-16:9 art gets a centred 16:9 start box). The info panel is clipped until the grow ends, then fades and slides in. A sharper backdrop (w1280) swaps in after load | 220ms grow, panel 150ms at +120ms |
| Preview card content | **Media (16:9):** backdrop, logo bottom-left. **Panel:** a row of round 36px buttons (**+** add in solid text colour, state/arrow, bell to follow, and a **chevron-down "More info"** pushed to the right in a 2px ring). Then the title (headline). Then facts: `2026 · 1h 41m · [PG-13 boxed] · ★ 7.3`. Then mood/genre tags ("Suspenseful · Adventure · Thriller"). Then a context line ("#3 on Netflix" or the row's reason) | — |
| Trailer start | Sources resolve and play immediately, but the video **stays at opacity 0 for 1.2s** (the card settles first), then fades in. The logo shrinks to 0.8, the scrim to 50%, badges hide. **Muted, looping.** Corner controls (sound, expand) show only while the pointer is over the card | `HOLD_MS = 1200`, fade 360ms |
| Leave | 60ms grace (moving between card and tile doesn't flicker), then the card shrinks back into the tile. **Any scroll or resize closes it at once.** Esc closes. ←/→/Home/End go to the rail, Tab leaves the card to the next tile | shrink 180ms |
| Click media / title / chevron | Opens the title page (morphing art via View Transitions) | — |
| Expand | **Theater:** a full-screen `<dialog>` that grows out of the card's rectangle, resumes at the same second with the same sound, and shows the small player's last frame until its own is ready. Controls auto-hide when idle. Esc shrinks it back. **When the trailer ends, it opens the title page underneath and shrinks into that page's hero** | 420 / 380ms |
| Sound | Muted by default. The sound button unmutes; **the choice is remembered on the device** so the next trailer starts with sound if the browser allows. The real mute state is polled every 300ms (browsers can force-mute) | — |
| Concurrency | **One player at a time:** starting any player stops the previous one (hero, card, title-page trailer) | — |

**Hero trailer:** it arms only when the hero is **≥60% visible**, the page has settled and two frames have painted. It starts after **1.5s**, crossfades from the photo, and shows pause, sound and expand at the bottom-right (top-right on the title page). After **6s of playback the hero goes "quiet"**: the synopsis folds away (900ms), the logo and meta scale to 0.8, the shade lightens to 85%, and hover or focus brings the text back. It stops when the tab is hidden. On the title page it plays **once**; when it ends the photo slideshow returns. Clicking the playing hero opens the theater.

### 3.4 Trailer pipeline (for comparison with ours)
1. Trailer pick from the TMDB video list: type Trailer beats Teaser, official gets a bonus, the user's language beats English, and clips never play (`lib/core/trailer/trailer.ts`).
2. The **Go backend resolves YouTube direct URLs** on a schedule (an HLS manifest and an H.264 MP4, up to 1080p muxed or 720p picture-only). It caches the addresses until shortly before they expire and never stores video (`app/backend/internal/metadata/trailer_stream.go`). It also records a "Peak" (the most-replayed moment) for a better start point.
3. Browser order: **direct `<video muted autoplay playsinline loop preload=auto disablepictureinpicture disableremoteplayback>`**. Safari gets native HLS, others get the MP4. If that's refused or sound is needed, an **HLS relay through the server**, swapped in without a stall. Last resort: the **youtube-nocookie iframe** (autoplay, mute, no controls, playsinline, loop), scaled to cover. Each source gets **8s to start** before the next is tried. Misses are remembered per title, with a reason shown in the theater.
4. **Autoplay gate**, where every condition must allow it:
   - admin setting "Play trailers by themselves" is on;
   - not a Kid account;
   - not the minimal look;
   - device preference (auto / always / never);
   - and in "auto": no reduced motion, no Save-Data, not 2g/3g, **and not a phone (narrower than 768px, or no hover)**.

   So by default **phones never autoplay**.

**For us (D6):** Jellyfin local trailers and media clips are same-origin streams we control, so step 2 disappears. YouTube `RemoteTrailers` would need the iframe or a resolver. The iframe is heavy, carries branding and is unreliable on iOS for silent autoplay inside a feed, so I'd rank it last.

---

## 4. Title page anatomy

Reference: `lib/discover/TitlePage.svelte`, `lib/ui/TitleHero.svelte`, screenshots `title-movie-top-dark-720.jpg` and `clip-explore-dark.webp`.

1. **Hero:** the same Billboard (r24, about 77% of viewport height).
   - Ken Burns over up to 4 backdrops; the backdrop is dimmed (brightness 0.75, saturation 1.1).
   - **Logo** bottom-left, inverted to white if dark, with a size floor for very wide logos. **Tagline** in italic under it.
   - Actions, in order:
     - **primary solid-white pill** whose label changes with state ("Add to library", "In library ✓", "Request", "Requested");
     - round **⋯** menu (Hide, Choose a release…);
     - glass **Follow** pill with a bell;
     - **Trailer** play button (round, or a pill when nothing autoplays).
   - On phones the primary button stretches and shares one row with the round buttons, Apple TV style.
   - The trailer autoplays once (after 1.5s, muted) with **pause / sound / expand at the top-right**. While it plays, buttons marked "off while playing" hide.
   - Breadcrumbs move to the top bar.
2. **Tabs** (only for owned titles): "Overview" plus library tabs, as an underline tab bar.
3. **Side grid** (1.6fr / 1fr, one column below 900px):
   - **Left:** the facts line "2026 · 1 hr 41 min · [PG-13] · IMDb 7.2 · 🍅 84% Critics · 🍿 95% Audience" (brand marks for IMDb, RT, Metacritic, Letterboxd, Trakt; the separator dots are laid out so a wrapped line never starts with one). Then out-link chips (IMDb ↗, TMDB ↗; 44px on touch). Then the **story** (16/1.55, max 72ch). Then **tag chips** (quiet outlined pills: "alaska", "dog", "special forces").
   - **Right:** a credits list ("Directed by", "Starring" (3), "Genres", "Contains" (content notes), "Studio/Network"), with names linked to person pages.
4. **Trailers** row: 16:9 thumbnails (r9) with a small round glass play glyph and the video name. Clicking stops the hero trailer and opens the theater.
5. **Seasons** (shows): foldable season list with episodes.
6. **Cast & crew:** a whole-page rail of **round person photos (112px)** with name and role, plus "See all" (opens a sheet with a grid).
7. **More rows** (similar, collection, by the same people), then an **"About" band**: a full-bleed lighter strip with a row of cards (title, every score on one 0–10 scale, awards) and three columns of label/value facts. Apple TV style.
8. **"Accent from the poster"** option: the poster's dominant colour tints the buttons and links while the page is open.

---

## 5. Component inventory and our equivalents

Tiers: **MVP** = first usable release (mobile-first Explore + title page). **MVP+** = fast follow. **Later**.

### 5.1 HolyArrs components (relevant subset)

| HolyArrs | What it does | Variants / states |
|---|---|---|
| `Billboard` | Hero: art/slideshow, trailer, logo-or-name heading, meta, foldable text, actions | full / minimal (thumb card); still → playing → quiet → ended; reveal on hover; once; short landscape |
| `HeroMotion` | Ken Burns crossfade slideshow, loads the first image eagerly and the rest after 4s, sharper size by width | paused while video plays, still under reduced motion, pauses off-screen |
| `TrailerPlayer` | Plays an ordered list of sources (direct / relay / embed) with an 8s start guard | muted/sound, pausable, repeat, corner vs bottom vs top controls, replay when done, expand to theater, adopts warm video |
| `Theater` (frame) | Full-screen trailer grown from the source rectangle | chrome shown/idle, can't-play message, native fullscreen, iPhone native-player fallback |
| `GrowCard` | Hover preview grown from a card | growing, shown, leaving; trailer held → shown; owned/follow/context variants |
| `HoverPreview` | Simpler floating preview card (scale-in from anchor) | — |
| `PosterCard` | 2:3 tile with marks, freshness tab, action, progress | poster / square / round; hover lift; action hover-only (desktop) or always (touch); loading placeholder; gone-if-no-art |
| `WideCard` | 16:9 tile with logo overlay, blurred poster fill | cover / big / with progress line; grown (hidden under preview) |
| `Shelf` | Titled horizontal rail | lazy mount, chunked items, whole-page paging, arrows, skeleton, "see all" link or sheet |
| `CategoryStrip`, `GenreBanner`, `BrowseTile`, `TopServicesRow`, `PopularRail` | Explore discovery blocks | see §3 |
| `TitleHero`, `TitleScores`, `RatingsStrip`, `TitleTrailers`, `PersonCircle` | Title page parts | scores as chips / tiles / list / mono |
| `Sheet` | Modal `<dialog>` | sizes sm 400 / md 560 / lg 820 / xl 1180. Placements auto / center / bottom / top / full / drawer / side / right. **Phones: bottom sheet with grab handle, drag to close (more than 30% of height or a flick faster than 0.11 px/ms; slight rubber-band upward)**, up to 92% of the screen height, history-backed |
| `Popover` / `Menu` | Floating panel / keyboard menu | flips to the roomier side, stays 8px from edges, top layer inside dialogs, 44px rows on touch |
| `Button` | Text button | primary (red), secondary (surface-2), plain, destructive; lg 44 / md 36 / sm 32 (all 44 on touch); busy spinner |
| `IconButton` | Round icon button | plain, tinted, filled, **glass** (on art); 32/36/44; count badge; CSS tooltip after 500ms (none on touch) |
| `ActionButton` | Glass action for heroes | round (with hover label), pill, **primary (solid white)**, pressed, busy pulse |
| `Chip` | Pill toggle | off (surface-2) / **on (inverted)** / out (struck); count; removable |
| `Badge`, `StatusPill`, `ArtPill`, `CardBadges` | Small labels and marks | on surface vs on art; dot tones |
| `SegmentedControl` | Radio pill with sliding thumb | fixed / wrapping; sm/md; 40px plus invisible 44px hit area on touch; labels drop icons on narrow screens |
| `Skeleton`, `sk/*` (SkRail, SkCard, Silhouette) | Placeholders | line / block / poster / wide / circle; one viewport-fixed shimmer; fades in only after 150ms |
| `ProgressBar` | Thin bar that turns into a check at 100% | sm/md; accent/info/ok; on art |
| `EmptyState`, `LoadError`, `PageLoader` | Empty, error, delayed loader | compact |
| `ArtPlaceholder` | Initials tile tinted from the art colour | poster / wide / square / circle; loading |
| `TabBar`, `Sidebar`, `TopBar` (frame) | Navigation chrome | see §2 |

### 5.2 Proposed what-to-watch kit (React + styled-components)

Domain differences: we only show titles **in the library** (D4), so there's no Add/Request. Actions are **Play** (deep link into Jellyfin, D8), **Mark watched**, **Not interested**, **My list** (Jellyfin favourite or playlist), and per-user state (D5).

| Our component | Based on | Purpose / notes | Tier |
|---|---|---|---|
| `theme` tokens + `GlobalStyle` + `ThemeProvider` | tokens.css, app.css | Our own token names: colour (dark first), on-art set, type presets, radii, spacing, motion, z-layers, breakpoints. Reduced-motion and reduced-transparency overrides | MVP |
| `Icon` | Icon | One icon set (pick an OFL/MIT set after the security scan, D9) | MVP |
| `AppShell` | AppShell | Phone: content plus `BottomTabBar`. ≥1024: `NavRail` (72px) | MVP |
| `BottomTabBar` | TabBar | 4–5 tabs, frosted, safe area, red icon with text-coloured label | MVP |
| `NavRail` | Sidebar (collapsed) | Desktop icon rail with tooltips. A full 260px sidebar isn't needed for our 4–5 destinations | MVP |
| `TopBar` | TopBar | Desktop only: search plus back; clear over a hero; hides on scroll | MVP+ |
| `SegmentedControl` | SegmentedControl | Scope tabs (All / Movies / Series), sticky glass when pinned | MVP |
| `HeroBillboard` | Billboard | Art, logo-or-name, meta, "why" pills, synopsis fold, actions; states still / playing / quiet | MVP |
| `KenBurns` | HeroMotion | Slow zoom crossfade over Jellyfin backdrops (items often have several) | MVP |
| `TrailerPlayer` | TrailerPlayer | `<video muted playsInline loop>` over an ordered source list: local trailer → media clip (HLS or MP4 from Jellyfin) → YouTube iframe (optional). Start guard, mute/unmute, `onPlaying`/`onFail`, controls slot | MVP |
| `usePlaybackCoordinator` | `claimPlayer` | Context: one active video app-wide, remembered sound preference, pauses on `visibilitychange` | MVP |
| `useAutoplayPolicy` | `mayAutoplay` | Settings (always / Wi-Fi-ish / never), reduced motion, Save-Data, `play()` rejection (iOS Low Power Mode) → poster plus play button | MVP |
| `Rail` | Shelf | Header (title, subtitle, see all), snap scroller, peeking columns, desktop arrows, lazy mount, skeleton | MVP |
| `PosterCard` | PosterCard | 2:3, marks (unwatched count for series, "New", in-progress bar), press scale | MVP |
| `WideCard` | WideCard | 16:9 with logo overlay; "Continue watching" with progress | MVP |
| `TrailerFeed` + `FeedItem` | *(new; HolyArrs has none)* | Phone Explore: vertical snap feed (see §6.2) | MVP |
| `Sheet` | Sheet | Bottom sheet on phones (handle, drag-to-close, history-backed), centred modal on desktop | MVP |
| `TitleHero` | TitleHero | Hero variant with tagline, primary **Play**, My list, ⋯ menu, Trailer | MVP |
| `MetaLine` | facts line | "2024 · 1h 52m · [PG-13] · ★ 7.4 · 🍅 91%", separator-safe wrapping | MVP |
| `ScoreChips` / `CertBadge` | TitleScores, RatingsStrip | Jellyfin `CommunityRating`, `CriticRating`, `OfficialRating` | MVP |
| `CastRail` + `PersonAvatar` | PersonCircle | Round photos from Jellyfin People images | MVP |
| `Chip` / `ChipGroup` | Chip | Tag chips, genre filters, single-select rows | MVP |
| `Button`, `IconButton`, `GlassButton` | Button, IconButton, ActionButton | Variants as in HolyArrs; `GlassButton` with `primary` (solid white) for heroes | MVP |
| `Skeleton` (+ `SkeletonRail`) | Skeleton, SkRail | Same-size placeholders, delayed shimmer | MVP |
| `ProgressBar` | ProgressBar | Resume progress from `UserData.PlaybackPositionTicks` | MVP |
| `EmptyState`, `ErrorState` | EmptyState, LoadError | | MVP |
| `ArtPlaceholder` | ArtPlaceholder | Initials tile when an image is missing | MVP |
| `PreviewSheet` | *(new; touch version of GrowCard)* | Long-press on a card → half-height sheet with an autoplaying trailer, facts, actions | MVP+ |
| `HoverPreviewCard` | GrowCard | Desktop hover grow with trailer (400ms dwell, 1.2s hold, FLIP) | MVP+ |
| `TheaterPlayer` | Theater | Full-screen trailer that resumes at the same second; swipe down to close on phones | MVP+ |
| `Toast` | Toast | "Marked as watched · Undo", "Hidden · Undo" | MVP+ |
| `Popover` / `Menu` | Popover, Menu | Desktop only; phones use `Sheet` | MVP+ |
| `SearchField` | SearchField | Glass pill, live results | MVP+ |
| `CategoryTile` strip | CategoryStrip | Moods / genres / collections from Jellyfin genres and tags | MVP+ |
| `GenreBanner` | GenreBanner | "Your favourite genre" banner | Later |
| `RankedRail` (Top 10) | TopServicesRow | E.g. "Top rated in your library" | Later |
| `AboutBand` | TitlePage About | Detailed facts band | Later |
| Themes, glass mode, poster accent, minimal look | theme engine | Don't replicate the engine. Maybe add the poster accent and a data-saver "minimal" look later | Later |

---

## 6. Mobile and touch

### 6.1 What HolyArrs does on phones (copy all of this)
- **Hover replaced by tap:** no preview card on touch; a tap opens the title page. The "+" action is **always visible** on posters (it's hover-only on desktop). Tooltips and rail arrows are hidden (`hover: none`).
- **No autoplay on phones by default.** The hero falls back to the Ken Burns slideshow. The title page shows a **Trailer** button that opens the theater; on iPhone, where page fullscreen isn't possible, it falls back to the video element's native fullscreen.
- **Targets:** `pointer: coarse` raises buttons, icon buttons, chips, menu rows and out-link chips to 44px. Segmented controls get 40px plus an invisible 44px hit area. Rail titles get an expanded tap zone. Scope tabs **stop shrinking** when pinned on phones (scaled down they were only 29px).
- **Rails:** native touch scrolling (drag-scroll is mouse only), mandatory snap, columns at 78% width so the next card **peeks**, posters at 54vw, a tighter 12px gap.
- **Hero:** r16, `min(560px, 120vw)` tall, full-width content, primary button stretches; short-landscape rule.
- **Sheets:** most dialogs become **bottom sheets** with a 36×5 grab handle, follow the finger, close past 30% of height or on a flick, rubber-band slightly upward, cap at 92% of the screen height, and pad for the safe area. Back closes them.
- **Chrome:** no top bar; bottom tab bar with safe-area inset; a "More" sheet for everything else.
- **Performance on touch:** fewer blurred layers on coarse pointers, solid search dropdown on phones, theater hides time labels.
- **Text:** segmented labels drop icons at 360–479px; icons only below 360.
- QA: an automated phone audit at 360 and 390px checks there's no sideways scroll, the tab bar shows, tap targets are big enough, and the sheet fits (`app/tests/whole-app/phone-audit.spec.ts`).

### 6.2 Gaps, and what we should do better (opinionated)

For HolyArrs the phone is a remote control for requests. **For us the phone is the main screen and motion is the product.** So:

**1. Make the phone Explore a vertical, full-screen trailer feed ("For you").** This is the default Explore on phones; rails become a "Browse" view.
- **Layout:** one item per screen (`100dvh`), vertical snap paging with "stop always", the tab bar overlaid as frosted glass.
- **Video framing:** trailers are 16:9 on a portrait screen. Show them **full width, slightly above centre, over a blurred and darkened backdrop of the same title** (HolyArrs already uses this blurred-fill trick for posters in wide cards). Don't centre-crop: it cuts burned-in titles and faces. **Landscape rotation switches to edge-to-edge video.**
- **Overlay (bottom third, on a gradient scrim):**
  - logo or title;
  - `MetaLine`;
  - a "why" pill ("Unwatched since 2023", "Because you watched *Dune*", "Partly watched");
  - 2-line synopsis that expands on tap;
  - a source label ("Trailer" / "Clip · S1E1"), so a clip is never mistaken for the trailer.
- **Action column on the right** (thumb zone, 44px+ glass buttons): **Play** (primary, deep link), **My list**, **Not interested** (with an undo toast), **Info** (opens a details `Sheet` without leaving the feed, so its position is kept).
- **Playback rules:**
  - The active item is the one ≥60% visible, starting **about 250ms after the snap settles** (not HolyArrs' 400–1500ms: feed users expect instant).
  - **Mount at most 3 `<video>` elements** (previous, current, next). Release `src` on the others. Preload the next item's poster and video metadata.
  - Loop the clip. **No auto-advance**: the user swipes.
  - A thin progress line sits at the bottom.
  - Pause when the tab is hidden or a sheet or theater opens.
- **Sound:** muted by default with a persistent sound toggle (top-right). **Tap on the video toggles mute** (Reels model); press-and-hold pauses. Remember the unmute choice for the session, like HolyArrs.
- **Fallbacks:** if `play()` is rejected (iOS Low Power Mode, data saver), show the Ken Burns art plus a big play button. Never a black box.
- **Data:** a setting "Autoplay: Always / Only on Wi-Fi / Never". Note that iOS Safari has no Network Information API, so "Wi-Fi only" can't be detected there: default to Always on iOS and say so in settings. Respect Save-Data and reduced motion (static cards with an explicit play button).

**2. Long-press preview sheet on rails** (the touch equivalent of the hover card). Long-press about 350–400ms on any card opens a half-height `PreviewSheet` with a 16:9 autoplaying trailer, facts, tags and actions. Drag down to dismiss; a tap still opens the title page. Suppress the iOS image callout on cards.

**3. Hero on mobile should still move.** Autoplay the hero trailer on phones when it's ≥60% visible and the policy allows. HolyArrs turns this off entirely; we shouldn't.

**4. Theater gestures.** Swipe down to close the full-screen player, double-tap to seek ±10s (later), and rotate to landscape.

**5. Thumb-first actions.** Keep primary actions in the bottom half (hero actions are already bottom-left, good). Put "Not interested" and "My list" within reach in the feed, not hidden in a ⋯ menu.

**6. Lighter mobile pages.** HolyArrs builds up to 40 rows. On phones, cap Browse at about 10–12 rails and push depth into the feed and search.

**7. Clips need spoiler rules** (D6). Start clips after the intro (use Jellyfin media segments or chapters if present), within the first 10–25% of runtime. For series, use S1E1 of unwatched shows (or the next unwatched episode for in-progress ones). Clip length about 30s, looping, never from the last third.

**8. PWA polish.** Standalone display, `viewport-fit=cover`, safe areas on all four edges, theme-colour matching the background, and `playsinline` + `muted` on every autoplay video (iOS requirement).

---

## 7. Accessibility and performance tricks worth copying

### Accessibility
- **Reduced motion is total:** the OS setting *and* an in-app switch set every duration to 0. That turns off Ken Burns, growing, autoplay and view transitions, and makes skeletons still. Only the loader keeps spinning.
- `prefers-reduced-transparency` makes all glass solid. Forced-colours mode gets a real outline for focus, and marks get borders.
- **Focus rings only for keyboard users** (tracking the last input type), so taps never leave rings.
- **Rails use a roving tabindex:** one tab stop per rail, ←/→/Home/End between cards, a card scrolls into view on keyboard focus only. Keyboard focus opens the preview, Esc closes it, Tab leaves it to the next card.
- Screen readers:
  - hidden h1 on Explore;
  - rail sections labelled by their title;
  - full spoken labels on cards (type, subtitle, ownership);
  - icon buttons always have `aria-label`;
  - decorative art is `aria-hidden`;
  - each trailer video is labelled with the title;
  - the Top 10 numerals are hidden and replaced by "Number 3".
- **Contrast details:** the active tab label keeps the text colour (only the icon is red) because the bar is translucent. Placeholders reach 4.5:1. The green button colour was picked for 5.4:1 with white text.
- `dir="auto"` on titles, RTL support (mirrored slides), a skip link, 44px targets, CSS tooltips with a 500ms delay (none on touch).

### Performance
- **Lazy rails:** the first 3 mount at once. The rest mount within 1.5 screens of the viewport, or when the browser is idle after 4s. Each rail renders 12 cards and adds 12 more when scrolled within 1.5 widths of its end. Row order stays stable when data refreshes.
- **Lazy art:** images load only when their rail is within 600px. `loading="lazy"`, `decoding="async"`, `fetchpriority="high"` for the hero. Art fades in on load. A sharper size swaps in only after it has decoded.
- **Right-sized images** through an image proxy: posters 185/342/500 picked by CSS width × DPR, backdrops 780, hero w1280 or original only on wide or dense screens. The hero image is preloaded before the page renders. *(Jellyfin's `/Items/{id}/Images/{type}?maxWidth=&quality=` gives us the same thing.)*
- **Skeletons:** the same size as the final content (no layout shift); one viewport-fixed shimmer band shared by every tile; the fade-in only starts after 150ms, so fast loads show no skeleton; the page loader also waits before appearing.
- **Video budget:**
  - warm players capped at 3 (paused at their first frame, dropped after 6s);
  - **one active player app-wide**;
  - batched in-view prefetch only for cards seen for 300ms+, desktop only;
  - the hero only arms at ≥60% visible and pauses when the tab is hidden;
  - Ken Burns pauses off-screen and while video plays;
  - each source gets an 8s start guard.
- Animate transform and opacity only; `will-change` is set during an animation and cleared after; `contain: strict` on the slideshow. Fewer backdrop-filter layers on phones. View transitions are skipped on very long pages in Safari.

---

## Open questions (for the product owner)

1. **Phone Explore default:** a vertical trailer feed as the default Explore on phones, with rails as "Browse"? (My recommendation.) Or rails by default with the feed as a separate tab?
2. **Tab bar contents:** proposed **For you** (feed) · **Browse** (rails: All / Movies / Series) · **Search** · **Me** (profile switch, My list, settings). OK?
3. **YouTube remote trailers:** use the youtube-nocookie iframe as the second source (heavy, branded, unreliable silent autoplay on iOS inside a feed), or skip YouTube and go local trailer → media clip? HolyArrs' server-side YouTube resolving is fragile and ToS-grey; I suggest we don't copy it.
4. **Clip rules:** start point (after intro, 10–25% in), length (~30s), series episode choice (S1E1 vs next unwatched). Should clips ever play with sound by default?
5. **Autoplay on cellular:** default Always, Wi-Fi only (where detectable) or Never? Mute by default with a remembered unmute: OK?
6. **Feed gestures:** tap = mute toggle and hold = pause (Reels), or tap = pause (TikTok)? Double-tap = add to My list, yes or no?
7. **Primary action:** "Play" deep-links to Jellyfin web or the native app (D8). Which target on iOS/Android, and what happens if the app isn't installed?
8. **Brand:** copy HolyArrs' red (`#ff453a` / `#e5352b`) or choose our own accent, name and logo? "Very similar" must stop short of looking like HolyArrs itself.
9. **Light theme in MVP?** HolyArrs defaults to the system theme. I suggest dark-only for MVP and light later (art surfaces stay dark anyway).
10. **Desktop hover preview** (the signature HolyArrs interaction): MVP or fast follow? Mobile-first suggests fast follow.
11. **Fonts:** Geist (OFL) plus a condensed caps face like Anton (OFL) for category tiles. Both pass a security and licence check, but confirm the taste.
12. **"Why this" explanations** on hero and feed items ("Because you watched…", "Unwatched for 2 years"): wanted? They need recommendation reasons from the backend.
13. **Glass and blur intensity:** heavy blur costs frames on low-end Android. Accept a solid fallback on low-end devices?
14. **Library candidates** (e.g. an HLS player for non-Safari browsers playing Jellyfin HLS): each one needs the D9 security scan before install. Do we prefer progressive MP4 from Jellyfin first to avoid the dependency?
