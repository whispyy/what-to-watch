# Jellyfin API integration reference (what-to-watch)

Researched 2026-12-14. Facts were checked against the server source at tag `v12.4`, the published OpenAPI specs, the jellyfin-web `master` branch, and the TypeScript SDK at `v1.0.2`, unless a section says otherwise. Server source links point to `https://github.com/jellyfin/jellyfin/blob/v12.4/...`.

> **Note on ticks:** Jellyfin times are .NET ticks. **1 tick = 100 ns, so 10,000 ticks = 1 ms and 10,000,000 ticks = 1 s.** Some OpenAPI parameter descriptions say "1 tick = 10000 ms". That is wrong.

---

## Recommendations for what-to-watch

1. **Target Jellyfin 12.x and treat 10.11.x as the floor.** The current stable release is **12.4** (2026-10-26). Use only the routes that 10.9 and later expose (`/Items?userId=`, `/UserPlayedItems/{id}`, `/UserViews`, ...). Authenticate only with `Authorization: MediaBrowser ...`. Use the `ApiKey` query parameter only where a header is impossible: media URLs, `<img>` for trickplay, and WebSockets. Never use `api_key`, `X-Emby-Token`, `X-Emby-Authorization` or `/emby/*`, because 12.0 disables them by default.
2. **Auth model: the backend for frontend (BFF) holds one Jellyfin *user access token* per user per browser.** It gets the token from `POST /Users/AuthenticateByName`, or from Quick Connect as a secondary option, and stores it server-side behind an httpOnly session cookie. Use a stable random `DeviceId` per *(browser install × user)*. Revoke the token on logout with `POST /Sessions/Logout`. Rate-limit our own login form: by default, Jellyfin **disables a user account after 3 failed attempts**. Add the BFF to Jellyfin's **Known Proxies** and forward `X-Forwarded-For`. Without that, Jellyfin sees every user as the BFF's LAN IP, which bypasses the "allow remote connections" policy and the remote bitrate limits.
3. **Do not use an admin API key unless the product owner (PO) explicitly accepts it.** API keys carry full administrator rights. One is only needed for background jobs such as pre-generating teaser clips while no user is online.
4. **Sync strategy:**
   - Run a per-user full sync of `Movie` and `Series` with a minimal `fields=` list, `enableTotalRecordCount=false`, and always explicit `recursive=true` plus `includeItemTypes`.
   - Do incremental metadata sync with `minDateLastSaved` and the WebSocket `LibraryChanged` message.
   - For watched state, use one WebSocket per user listening for `UserDataChanged`, plus a periodic lightweight re-pull. `minDateLastSavedForUser` does not track user data (see §2.6).
5. **Teasers: use the cheapest source that works.**
   1. Local trailer.
   2. YouTube `RemoteTrailers`, via the YouTube IFrame API (muted, `playsinline`).
   3. A clip from the item itself. The robust option is a **pre-generated 20–30 s, 720p H.264/AAC MP4 cached by our backend**: ffmpeg reads Jellyfin's static stream over HTTP with range seeking. Until a clip exists, fall back to an on-demand HLS teaser from `PlaybackInfo` with a low bitrate cap.
   4. Backdrop with a Ken Burns effect, or a trickplay flipbook.

   **Never call `/Sessions/Playing*` for teasers.** Doing so would create resume points and "played" marks.
6. **Recommender:** build our own model from the synced metadata and history. Use `/Items/{id}/Similar` (movies only) and `/Movies/Recommendations` only as candidate generators or a cold-start fallback. Ignore `/Items/Suggestions`, which returns random items.
7. **Playback:**
   - **v1:** deep-link to Jellyfin web at `…/web/#/details?id={itemId}&serverId={serverId}`. On iOS, offer `swiftfin://{serverId}/{userId}/item/{itemId}` when Swiftfin is installed.
   - **v2 (in-app):** call `POST /Items/{id}/PlaybackInfo` with our own `DeviceProfile`. Use direct play when possible, otherwise the returned `TranscodingUrl` (HLS: native in Safari, hls.js elsewhere). Report progress every 10 s and on pause, seek and stop. **Proxy media through the BFF**, because `TranscodingUrl` embeds the user's token.
8. **Client library:** write a thin hand-written `fetch` client in the BFF (about 25 endpoints), with types generated from the OpenAPI spec. `@jellyfin/sdk` 1.0.x is mature enough, but it only covers 12.x, needs axios, and ships no usable browser device profile. If we adopt it, it must pass the org security scan first (§10).

**Decisions needed from the product owner:** see "Open questions / risks" at the end. The main ones:
- Whether media goes through the BFF or the browser loads it directly with a token in the URL.
- Whether an admin API key is allowed.
- The spoiler policy for clips taken from the middle of a film.
- Whether YouTube embeds are acceptable.
- The minimum Jellyfin version.
- Whether to support password login, Quick Connect, or both.

---

## 0. Versions and API changes (10.9 → 10.10 → 10.11 → 12.x)

### 0.1 Current versions (as of 2026-12-14)

| Component | Latest stable | Date | Source |
|---|---|---|---|
| Jellyfin server / web | **12.4** (12.0 shipped 2026-09-08; 12.1–12.4 are bugfix releases) | 2026-10-26 | [releases](https://github.com/jellyfin/jellyfin/releases), [web releases](https://github.com/jellyfin/jellyfin-web/releases) |
| Previous line | 10.11.11 | 2026-06-06 | same |
| OpenAPI (stable) | `x-jellyfin-version: 12.4.0`, 294 paths | 2026-10-26 | [api.jellyfin.org/openapi](https://api.jellyfin.org/openapi/) (versioned archive under `/openapi/stable/`) |
| `@jellyfin/sdk` | **1.0.2** (1.0.x is for 12.x; 0.13.0 is for 10.11) | 2026-10-23 | [SDK releases](https://github.com/jellyfin/jellyfin-sdk-typescript/releases), npm |

**Versioning change:** Jellyfin dropped the "10." prefix, so what would have been 10.12.0 is 12.0, and the server reports `12.0.0`. To upgrade to 12.0, a server must already run 10.10.7 or any 10.11.x release. ([12.0 release post](https://jellyfin.org/posts/jellyfin-release-12.0/)) Parse versions numerically. Do not assume the version starts with `10.`.

### 0.2 Route renames and removals relevant to us

These were computed by diffing the published specs for 10.8.13, 10.9.11, 10.10.7, 10.11.11, 12.4 and the unstable build ([spec archive](https://api.jellyfin.org/openapi/stable/)).

| Old route (≤10.8) | Current route (10.9+) | Notes |
|---|---|---|
| `GET /Users/{userId}/Items` | `GET /Items?userId=` | `userId` is optional with a user token; it defaults to the caller |
| `GET /Users/{userId}/Items/{itemId}` | `GET /Items/{itemId}?userId=` | |
| `GET /Users/{userId}/Items/Resume` | `GET /UserItems/Resume` | |
| `GET /Users/{userId}/Items/Latest` | `GET /Items/Latest` | |
| `GET /Users/{userId}/Views` | `GET /UserViews` | |
| `GET /Users/{userId}/Items/{itemId}/LocalTrailers` | `GET /Items/{itemId}/LocalTrailers` | also `/SpecialFeatures`, `/Intros` |
| `GET /Users/{userId}/Suggestions` | `GET /Items/Suggestions` | |
| `POST/DELETE /Users/{userId}/PlayedItems/{itemId}` | `POST/DELETE /UserPlayedItems/{itemId}` | |
| `POST/DELETE /Users/{userId}/FavoriteItems/{itemId}` | `POST/DELETE /UserFavoriteItems/{itemId}` | |
| `POST/DELETE /Users/{userId}/Items/{itemId}/Rating` | `POST/DELETE /UserItems/{itemId}/Rating` | |
| (new in 10.9) | `GET/POST /UserItems/{itemId}/UserData` | read or patch a single item's user data |
| `POST /Users/{userId}/PlayingItems/{itemId}[/Progress]` | `/PlayingItems/{itemId}...` in 10.9; **deprecated in 10.11, hidden in 12.0** | use `/Sessions/Playing`, `/Progress`, `/Stopped` instead |
| `GET /QuickConnect/Initiate` | `POST /QuickConnect/Initiate` (10.9) | legacy GET **removed in 12.0** |
| `POST /Users/{userId}/Authenticate` | removed in 10.9 | use `POST /Users/AuthenticateByName` |

Other changes by version:
- **10.9** added native trickplay (`/Videos/{id}/Trickplay/{width}/{index}.jpg`, `tiles.m3u8`), moved DLNA to a plugin, and removed server-side device profiles. Clients must send a `DeviceProfile`.
- **10.10** added `GET /MediaSegments/{itemId}` (intro, outro, recap, preview and commercial markers, populated by plugins) and `GET /Playlists/{id}`.
- **10.11** rewrote the database with EF Core, added the Backup API, and added the `EnableLegacyAuthorization` option, which defaulted to `true` ([PR #13306](https://github.com/jellyfin/jellyfin/pull/13306)).
- **12.0** ([release notes](https://github.com/jellyfin/jellyfin/releases/tag/v12.0)):
  - Legacy authorization is disabled by default, and a migration turns it off on existing installs too ([PR #15559](https://github.com/jellyfin/jellyfin/pull/15559)). Only `Authorization: MediaBrowser …` and the `ApiKey` query parameter work. `api_key`, `X-Emby-Token`, `X-MediaBrowser-Token`, `X-Emby-Authorization` and the `Emby` scheme are rejected unless an admin re-enables legacy authorization in `system.xml`. ([AuthorizationContext.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Security/AuthorizationContext.cs))
  - The `/emby/*` and `/mediabrowser/*` route prefixes are removed.
  - **The HLS controllers are hidden from the OpenAPI spec**: `master.m3u8`, `main.m3u8`, `hls1/...` and `DELETE /Videos/ActiveEncodings`. They are still served. Get HLS URLs only from `PlaybackInfo.MediaSources[].TranscodingUrl`.
  - `GetItems` behavior changed: `recursive` is applied automatically when filters are requested together with `includeItemTypes`, so "the same query can return a different result set than it did on 10.11". **Always pass `recursive` explicitly.**
  - New obsolete endpoints: `GET /Trailers` (use `GetItems` with `includeItemTypes=Trailer`) and the music artist and genre endpoints. Removed: `GET /Items/{id}/CriticReviews`. Added: `GET /Items/{itemId}/Collections`.
  - Pluggable similarity and recommendation providers, configured per library (§5).
  - Image endpoints no longer upscale beyond the source resolution.
  - **API policy:** "if an endpoint is not listed in the OpenAPI specification it should not be used", obsolete items should not be used, and deprecations normally last one major cycle before removal ([12.0 post](https://jellyfin.org/posts/jellyfin-release-12.0/)).
- **Legacy `/Users/{userId}/...` routes still exist in 12.4**, marked `[Obsolete]` and hidden from the spec (e.g. `GetItemsByUserIdLegacy` in [ItemsController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/ItemsController.cs)). Under the policy above they can disappear in any major release, so don't use them.
- **Unstable branch (next major):**
  - The trickplay route becomes `/Videos/{id}/TrickPlay/...`. Only the case changes, and ASP.NET routing ignores case.
  - `GET/POST /System/Configuration/{key}` is replaced by typed endpoints.
  - `/GetUtcTime` is deprecated in favor of `/System/Time`.
  - None of these touch our core endpoints.

---

## 1. Authentication

### 1.1 The `Authorization` header

```
Authorization: MediaBrowser Client="what-to-watch", Device="iPhone%20Safari", DeviceId="wtw-6f1c…", Version="0.1.0", Token="<access token>"
```

- The scheme must be `MediaBrowser`. `Emby` is legacy only. Parameters are comma-separated `key="value"` pairs. Keys are case-sensitive. Values should be URL-encoded, and the server URL-decodes them (`GetParts`). ([AuthorizationContext.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Security/AuthorizationContext.cs), [auth gist by a Jellyfin maintainer](https://gist.github.com/nielsvanvelzen/ea047d9028f676185832e51ffaf12a6f))
- **`Client`, `Device`, `DeviceId` and `Version` are mandatory on login.** `AuthenticateNewSessionInternal` throws if any of them is empty ([SessionManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Session/SessionManager.cs)). Send them on every request, even before login, and add `Token` once authenticated.
- The SDK builds exactly this string, `encodeURIComponent`-ing each value and always including `Token=""` ([authentication.ts](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/src/utils/authentication.ts)).
- When a header is impossible (`<video src>`, `<img>`, WebSocket), use the query parameter **`ApiKey=<token>`**. It is accepted on every version from 10.8 to 12.x. ASP.NET query keys are case-insensitive, so `apikey` also works, but `api_key` (with an underscore) is legacy. Don't send both a header and a query token.
- If the request carries a token but omits `Device`, `Version` or `DeviceId`, the server fills them in from the token's device record. If they differ, it **updates** the stored device name and version. ([AuthorizationContext.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Security/AuthorizationContext.cs))

### 1.2 Username and password: `POST /Users/AuthenticateByName`

```http
POST /Users/AuthenticateByName
Authorization: MediaBrowser Client="what-to-watch", Device="…", DeviceId="…", Version="0.1.0"
Content-Type: application/json

{ "Username": "alice", "Pw": "secret" }
```

The response is an `AuthenticationResult` with `{ User: UserDto, SessionInfo, AccessToken, ServerId }`. Keep `AccessToken`, `User.Id` and `ServerId`; the last one is needed for deep links.

Supporting endpoints:
- `GET /Users/Public` (anonymous): users not hidden from the login screen, for a "who's watching" picker.
- `GET /System/Info/Public` (anonymous): `{ServerName, Version, Id, ...}`.
- `GET /Users/Me`: validates a stored token, and returns 401 if it has been revoked.

**Gotchas** (from [UserManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Users/UserManager.cs) and [UserController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/UserController.cs)):
- **Account lockout:** failed logins increment `InvalidLoginAttemptCount`. When it reaches `LoginAttemptsBeforeLockout`, **the user is disabled** until an admin re-enables them. The default is 3; the policy sends `0` to mean 3, and `-1` means unlimited. Our login form is a brute-force amplifier unless we rate-limit it ourselves.
- **Remote IP:** the IP passed for login checks is `HttpContext.GetNormalizedRemoteIP()`. Behind the BFF, that is the BFF's IP unless the BFF is listed in Jellyfin's **Known Proxies** and sends `X-Forwarded-For` ([reverse proxy docs](https://jellyfin.org/docs/general/post-install/networking/reverse-proxy/)). Otherwise:
  - a user without the "Allow remote connections" permission could log in from the internet through our app, because the check `!EnableRemoteAccess && !IsInLocalNetwork(ip)` sees a LAN address;
  - `RemoteClientBitrateLimit` never applies;
  - login-failure logs all show the BFF's IP.
- `MaxActiveSessions` per user is enforced at login.

### 1.3 Quick Connect (code-based login)

The flow below is from [QuickConnectController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/QuickConnectController.cs), [QuickConnectManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/QuickConnect/QuickConnectManager.cs) and the [docs](https://jellyfin.org/docs/general/server/quick-connect/).

1. `GET /QuickConnect/Enabled` returns `true` or `false`. Quick Connect is enabled by default (`QuickConnectAvailable = true`).
2. `POST /QuickConnect/Initiate` is anonymous, but **must carry the `MediaBrowser` header with `DeviceId`**. The token issued later is bound to that DeviceId. It returns `{ Secret, Code, DeviceId, ... }`, where `Code` has 6 digits.
3. The user enters `Code` in an already signed-in client, under Settings → Quick Connect. That client calls `POST /QuickConnect/Authorize?code=…`. Clients that can authorize: Web, Android, iOS, Swiftfin iOS, Media Player, WebOS, Xbox.
4. Poll `GET /QuickConnect/Connect?secret=…` (anonymous) every 2–5 s until `Authenticated: true`. Requests expire after **10 minutes**.
5. `POST /Users/AuthenticateWithQuickConnect` with `{ "Secret": "…" }` returns an `AuthenticationResult`.

**Fit:** Quick Connect is useful when typing a password on a phone is annoying and the user already has Jellyfin open on another device. It cannot be the *only* method, because it needs a second, already-logged-in client. Offer it alongside password login. The BFF can drive the whole flow server-side.

### 1.4 Access tokens vs admin API keys

| | User access token | API key (Dashboard → API Keys, `POST /Auth/Keys`) |
|---|---|---|
| Obtained by | `AuthenticateByName` or Quick Connect | an admin creates it |
| Identity | one user plus one device record | no user; the `DeviceId` defaults to the server's SystemId |
| Role | user, or admin if the user is an admin | **Administrator** ([CustomAuthenticationHandler.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Auth/CustomAuthenticationHandler.cs)) |
| Per-user data | own data only; passing another `userId` returns 403 ([RequestHelpers.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Helpers/RequestHelpers.cs)) | any user, by passing `userId=` |
| Playback reporting | yes; progress is attributed to the user | no user session, so it is not usable for progress |
| Expiry | **never**; valid until logout or revocation | never; valid until revoked |

### 1.5 DeviceId rules and gotchas

- **One token per (user, DeviceId).** Logging in again with the same DeviceId and the same user **logs out (revokes) that user's previous tokens on that device** (`GetAuthorizationToken` → `Logout(existing)`). Two users on the same DeviceId get separate tokens. The maintainer guidance is still to use a unique ID per device *and* user ([gist](https://gist.github.com/nielsvanvelzen/ea047d9028f676185832e51ffaf12a6f)).
- **Transcode cleanup is keyed by DeviceId.** `KillTranscodingJobs(deviceId, playSessionId)` kills **every job for that DeviceId** when `playSessionId` is empty ([TranscodeManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.MediaEncoding/Transcoding/TranscodeManager.cs)). A single shared BFF DeviceId would let one household member's stop or seek kill another member's stream. Always pass `PlaySessionId`, and never share DeviceIds.
- Sessions in the dashboard are keyed by `(Client, DeviceId, UserId)`.
- **Recommendation:** `DeviceId = "wtw-" + uuidv4()`, generated per browser install and per user, stored with the BFF session. Set `Device` to something readable, such as "Safari on iPhone (what-to-watch)", so admins can identify and revoke it.

### 1.6 Logout and revocation

- `POST /Sessions/Logout` revokes the token that made the request (`Logout(User.GetToken())`) ([SessionController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/SessionController.cs)).
- An admin can revoke a token at Dashboard → Devices (`DELETE /Devices?id=`). Version 12.1 fixed revocation so it actually logs out existing sessions ([12.1 notes](https://github.com/jellyfin/jellyfin/releases/tag/v12.1)).
- The BFF must treat **any 401 from Jellyfin as "session revoked"**: clear the stored token and send the user back to login.

### 1.7 Which model fits our BFF

**The user's access token belongs in the BFF's server-side session store.** The browser only holds an httpOnly, Secure, SameSite=Lax session cookie.

Why:
- Per-user data scoping and playback attribution work natively.
- The token never reaches JavaScript.
- Revocation is per device.
- No admin secret is needed for the core features.

Encrypt tokens at rest, because they never expire. An admin API key is optional and only for background jobs such as clip pre-generation or a global metadata sync with no user online. That is a decision for the product owner (see the risks section).

---

## 2. Library reads

### 2.1 A user's libraries

`GET /UserViews` (`userId` is optional) returns `QueryResult<BaseItemDto>` of `CollectionFolder` items. Each has `CollectionType` (`movies`, `tvshows`, `boxsets`, `homevideos`, `mixed`, …). Use their `Id` as `parentId` to scope queries. `GET /Library/MediaFolders` needs elevation; avoid it.

### 2.2 Main query: `GET /Items`

Typical request for a full movie sync page:

```
GET /Items?includeItemTypes=Movie&recursive=true
  &fields=Genres,Tags,Studios,People,ProviderIds,Overview,Taglines,OriginalTitle,DateCreated,RemoteTrailers,LocalTrailerCount,Etag
  &enableUserData=true&enableImages=true&imageTypeLimit=1&enableImageTypes=Primary,Backdrop,Logo,Thumb
  &sortBy=DateCreated,SortName&sortOrder=Ascending&startIndex=0&limit=500&enableTotalRecordCount=false
```

The full parameter list is in [ItemsController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/ItemsController.cs) and the spec. Parameters we care about:

- **Scope:** `parentId`, `recursive`, `includeItemTypes` (`Movie`, `Series`, `Season`, `Episode`, `BoxSet`, `Trailer`, …), `excludeItemTypes`, `ids` (comma-separated), `excludeItemIds`, `collapseBoxSetItems`, and `isMissing=false` / `locationTypes` to hide virtual episodes.
- **User-data filters:**
  - `isPlayed=true|false`, `isFavorite`
  - `filters=` with `IsPlayed`, `IsUnplayed`, `IsResumable`, `IsFavorite`, `Likes`, `Dislikes`, `IsFavoriteOrLikes`, `IsFolder` or `IsNotFolder`
  - user-data sorts: `DatePlayed`, `PlayCount`, `IsPlayed`, `IsUnplayed`, `SeriesDatePlayed`
- **Content filters:** `genres` and `tags` (pipe-delimited), `genreIds`, `studioIds`, `personIds`, `personTypes`, `years`, `officialRatings`, `minCommunityRating`, `minCriticRating`, `minPremiereDate`/`maxPremiereDate`, `hasOverview`, `hasTmdbId`/`hasImdbId`, `is4K`, `isHd`.
  - New in 12.0: `audioLanguages` and `subtitleLanguages`.
  - `hasTrailer` counts **local trailers only** in 12.x (§3.1).
- **Change tracking:** `minDateLastSaved` (see §2.6). `minDateLastSavedForUser` exists but is misleading (§2.6).
- **Paging:** `startIndex`, `limit`, `enableTotalRecordCount` (defaults to true; turn it off for speed).
- **Payload shaping:**
  - `fields` takes the `ItemFields` enum.
  - `enableUserData` and `enableImages` both default to `true`.
  - `imageTypeLimit` defaults to unlimited. Set it to 1.
  - `enableImageTypes` limits which image types are returned.
- **Sorting** (`ItemSortBy`): `SortName`, `Name`, `DateCreated`, `PremiereDate`, `ProductionYear`, `CommunityRating`, `CriticRating`, `Runtime`, `Random`, `DatePlayed`, `PlayCount`, `DateLastContentAdded`, `SeriesDatePlayed`, `IndexNumber`, `ParentIndexNumber`, …
  - 12.0 changed name sorting to use `SortName`/`CleanName`, so ordering may differ from 10.11.
- **Search:** `searchTerm`. In 12.x it goes through pluggable search providers.

**Fields.** These are always returned without asking: `Name`, `Id`, `ServerId`, `Type`, `RunTimeTicks`, `ProductionYear`, `PremiereDate`, `CommunityRating`, `CriticRating`, `OfficialRating`, `ImageTags`, `BackdropImageTags`, `ImageBlurHashes`, `UserData`, `IsFolder`, `SeriesId`, `SeasonId`, `IndexNumber`, `ParentIndexNumber`.

These require `fields=` ([DtoService.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Dto/DtoService.cs)): `Genres`, `Tags`, `Studios`, `People` (heavy), `ProviderIds`, `Overview`, `Taglines`, `OriginalTitle`, `DateCreated`, `RemoteTrailers`, `LocalTrailerCount`, `Chapters`, `Trickplay`, `MediaSources`, `MediaStreams` (heavy), `Etag`, `SpecialFeatureCount`, `ExternalUrls`, `Path`.

`DateLastSaved` is in the enum but **is not exposed** in `BaseItemDto`. `Etag` is `hash(DateLastSaved)`, so use it as a metadata version ([BaseItem.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Controller/Entities/BaseItem.cs)).

**Access control:** results already respect the user's library access, parental rating limits, blocked tags and unrated-item blocks. Syncing with the user's own token gives each user the correct visible set for free.

### 2.3 UserData (`UserItemDataDto`)

`Played`, `PlayCount`, `PlaybackPositionTicks`, `PlayedPercentage`, `IsFavorite`, `Likes` (nullable bool), `Rating` (nullable double), `LastPlayedDate`, `UnplayedItemCount` (folders and series), `Key`, `ItemId`.

To read or patch a single item: `GET /UserItems/{id}/UserData`, and `POST /UserItems/{id}/UserData` with a partial `UpdateUserItemDataDto`.

Resume semantics come from [UserDataManager.UpdatePlayState](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/UserDataManager.cs) with the defaults in [ServerConfiguration.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Configuration/ServerConfiguration.cs). All three are admin-configurable.

| Position reported | Effect |
|---|---|
| Below `MinResumePct` (5 %) | position reset to 0; not resumable |
| Above `MaxResumePct` (90 %), or within 1 s of the end | **marked played**, position reset |
| Item shorter than `MinResumeDurationSeconds` (300 s) | marked played instead of saving a resume point |
| Item with no runtime | marked played |

### 2.4 Resume, Next Up and Latest

- `GET /UserItems/Resume?mediaTypes=Video&includeItemTypes=Movie,Episode&fields=…&limit=…` returns in-progress items (`PlaybackPositionTicks > 0`). With `excludeActiveSessions=true`, it hides items currently playing elsewhere.
- `GET /Shows/NextUp?fields=…&limit=…&nextUpDateCutoff=…&enableResumable=true&enableRewatching=false` returns the next episode per series after the last watched one. `seriesId=` limits it to one show. Next Up queries got faster in 12.0.
- `GET /Items/Latest?parentId={libraryId}&includeItemTypes=…&isPlayed=false&groupItems=true&limit=20` returns recently added items. It returns a plain array, not a `QueryResult`.
- `GET /Shows/{seriesId}/Episodes?seasonId=…&fields=…&isMissing=false` and `GET /Shows/{seriesId}/Seasons`.

### 2.5 Series and episode watched state

- A Series' `UserData.Played` is true when all its leaf episodes are played. `UnplayedItemCount` and `PlayedPercentage` are aggregates.
- `IsResumable` on a Series or Season means some episode is in progress, **or** the show is partially watched (it has both played and unplayed episodes) ([TranslateQuery](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Item/BaseItemRepository.TranslateQuery.cs)).
- **"Unwatched series" for the feed:** `includeItemTypes=Series&isPlayed=false` returns series with at least one unplayed episode, which includes partially watched ones. Use `UnplayedItemCount` and `PlayedPercentage` to tell "never started" (`PlayedPercentage` null or 0 and no played episodes) from "in progress".
- `POST /UserPlayedItems/{seriesOrSeasonId}` marks **every non-virtual child episode** played, recursively ([Folder.MarkPlayed](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Controller/Entities/Folder.cs)).
- Alternate versions: in 12.x, completing one version marks every version played and clears their resume points (`PropagatePlayedState`). Episodes can have multiple versions since 12.0.

### 2.6 Efficient full sync vs incremental

- **Full sync:** page through `/Items` per type (`Movie`, `Series`; fetch `Episode` lazily per series, or only for the series in the feed) with `limit` around 200–500, a stable sort (`DateCreated,SortName`) and `enableTotalRecordCount=false`. Leave out `People`, `MediaSources` and `MediaStreams`, or fetch `People` in a second, slower pass, since it is what makes payloads heavy. A household library of a few thousand items syncs in seconds.
- **Incremental metadata:** `minDateLastSaved=<last sync time, ISO>` returns items whose metadata row was saved since then. Compare `Etag` values to skip unchanged items.
- **Deletions do not show up** in date-based queries. Use the WebSocket `LibraryChanged` message (`ItemsRemoved`) or a periodic ID-only diff (`fields=` empty, `enableImages=false`, `enableUserData=false`).
- **Trap: `minDateLastSavedForUser` is implemented exactly like `minDateLastSaved`.** Both filter on the item's `DateLastSaved` ([TranslateQuery](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Item/BaseItemRepository.TranslateQuery.cs)). **No query filters on "user data changed since T".** For watched state:
  1. A per-user WebSocket listening for `UserDataChanged` (§7.4).
  2. A periodic cheap re-pull of `Id` plus `UserData` for all items (`enableImages=false`, no fields), every few minutes or when the app is opened.
  3. Optionally, `sortBy=DatePlayed&sortOrder=Descending&limit=50` catches recent plays. Unmarking an item does not change `LastPlayedDate`, which is why the full re-pull is needed.

---

## 3. Trailers and "a part of the movie" teasers

### 3.1 Local trailers

- These are files named `*-trailer.ext`, `trailer.ext`, or placed in a `trailers/` subfolder ([movies docs](https://jellyfin.org/docs/general/server/media/movies/)).
- They are separate `Trailer` items owned by the movie. `LocalTrailerCount` (with `fields=LocalTrailerCount`) says how many exist. `GET /Items/{itemId}/LocalTrailers` returns their `BaseItemDto[]`. Play them like any item (PlaybackInfo, or a direct stream by trailer ID).
- In 12.x, `hasTrailer=true` matches **only items with local trailer extras** ([TranslateQuery](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server.Implementations/Item/BaseItemRepository.TranslateQuery.cs)).
- **How common:** rare by default. Jellyfin does not download trailers. Users who want them run external tools:
  - [Trailarr](https://nandyalu.github.io/trailarr) downloads trailers for Radarr and Sonarr libraries via yt-dlp.
  - Trailers4Jellyfin.
  - Theme videos (`backdrops/` folder) are another short-clip source, available via `GET /Items/{id}/ThemeVideos?inheritFromParent=true`.
- Plugins such as [Cinema Mode](https://github.com/CherryFloors/jellyfin-plugin-cinemamode) only *play* local trailers before a film. Community UI plugins such as [Media Bar Enhanced](https://github.com/CodeDevMLH/jellyfin-plugin-media-bar-enhanced) also exist. None of these are needed by us.

### 3.2 Remote trailers

- `RemoteTrailers: MediaUrl[] {Url, Name}` (with `fields=RemoteTrailers`) is filled by the built-in **TMDb provider** for movies and series. It keeps only TMDb videos with `site == YouTube` and type `Trailer` or `Teaser`, stores them as `https://www.youtube.com/watch?v={key}`, and sorts trailers first ([TmdbMovieProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Providers/Plugins/Tmdb/Movies/TmdbMovieProvider.cs), [TmdbUtils.IsTrailerType](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Providers/Plugins/Tmdb/TmdbUtils.cs)). Episodes have none.
- **How common:** present for most TMDb-matched mainstream movies and series. Coverage is thinner for obscure or non-English titles, and some links rot (videos removed, embedding disabled, region-locked). Measure it on the real library during the spike.
- jellyfin-web plays them with the YouTube IFrame API (`https://www.youtube.com/iframe_api`, `playerVars: {controls: 0, playsinline: 1}`) ([youtubePlayer plugin](https://github.com/jellyfin/jellyfin-web/blob/master/src/plugins/youtubePlayer/plugin.js)). We should do the same:
  - Embed with `mute=1&playsinline=1`, call `mute()` and `playVideo()` in `onReady`, and use `youtube-nocookie.com` for privacy.
  - Handle `onError` codes 101 and 150 (embedding not allowed) by falling back to the next source.
  - Keep only one iframe alive at a time.
  - Respect YouTube's embed terms: don't hide branding or overlay the player.

### 3.3 Showing a part of the movie: options

| Option | How | Server cost | iOS Safari | Verdict |
|---|---|---|---|---|
| **A. Direct play with a media fragment** | `<video muted playsinline autoplay src="/Videos/{id}/stream.{container}?Static=true&mediaSourceId=…&ApiKey=…#t=1200,1230">` | none, just byte-range reads | works only for containers and codecs the browser decodes: **MP4/MOV with H.264 (or HEVC on Apple)**. **No MKV in Safari.** | Fine when the file is MP4/H.264. Full-bitrate bytes are heavy over mobile data; 4K remuxes reach tens of Mbps. |
| **B. On-demand HLS teaser** | `POST /Items/{id}/PlaybackInfo` with our `DeviceProfile`, `StartTimeTicks` and `MaxStreamingBitrate` around 2–3 Mbps; play `TranscodingUrl` and seek to the offset; stop after N s | **Remux (cheap)** if codecs are compatible and only the container changes; **full transcode** otherwise (CPU/GPU, 1–3 s startup). Jobs are killed about **60 s after the last request**, or immediately via the hidden `DELETE /Videos/ActiveEncodings?deviceId&playSessionId` ([TranscodeManager.PingTimer](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.MediaEncoding/Transcoding/TranscodeManager.cs), [HlsSegmentController](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/HlsSegmentController.cs)) | native HLS works everywhere | Universal fallback, but scrolling a feed can start many ffmpeg processes. A NAS without hardware acceleration will struggle. |
| **C. Pre-generated clip cache (backend)** | Our backend runs `ffmpeg -ss <offset> -i "<jellyfin static stream URL>" -t 25 -vf scale=-2:720 -c:v libx264 -preset veryfast -crf 26 -c:a aac -movflags +faststart clip.mp4`. ffmpeg range-seeks over HTTP, so no file-system access is needed. Serve the result as a static file with range support. | one short encode per item, about 5–15 s of CPU, plus about 3–6 MB of disk; zero load at view time | plain MP4 H.264 plays everywhere; instant start; easy poster frame | **Recommended primary "movie clip" source.** Generate clips lazily for the top-N recommendations per user. |
| D. Chapter images | `/Items/{id}/Images/Chapter/{index}?tag={Chapters[i].ImageTag}` | none, if chapter image extraction is enabled for the library | yes | Stills only. Good slideshow fallback. |
| E. Trickplay flipbook | `fields=Trickplay` gives `{mediaSourceId: {width: {Width, Height, TileWidth, TileHeight, ThumbnailCount, Interval, Bandwidth}}}`. Tiles at `/Videos/{id}/Trickplay/{width}/{index}.jpg?MediaSourceId=…` need **auth**. Defaults: 320 px wide, a 10×10 grid per sheet, one thumbnail every 10 s ([TrickplayOptions](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Configuration/TrickplayOptions.cs)). | none | yes | Low-res (320 px) and silent. Fallback only; trickplay extraction is configured per library and may be off. |

**Recommendation.** Fall back in this order:

1. local trailer;
2. YouTube remote trailer;
3. cached clip (C);
4. on-demand HLS (B) while the clip isn't ready yet;
5. backdrop with Ken Burns, or chapter images.

Use A instead of B when the source is already MP4/H.264 and the client is on LAN or Wi-Fi.

Rules for picking the window:
- **Spoilers:** prefer the early part of the film, around 8–25 % of the runtime, after any intro. Avoid the last third.
- Align to `Chapters[].StartPositionTicks` (`fields=Chapters`) for natural scene starts.
- If a segment plugin is installed, skip `Intro`, `Recap`, `Preview` and `Outro` ranges using `GET /MediaSegments/{itemId}`. No segment provider ships with the server; plugins fill them.

**Critical:** a teaser must **never** call `/Sessions/Playing`, `/Progress` or `/Stopped` with an `ItemId`. A reported position past 5 % creates a resume point (Continue Watching), and past 90 % it marks the item played (§2.3). Plain stream and HLS requests do not touch user data; only the `/Sessions/Playing*` reports do.

---

## 4. Images

- **URLs:**
  - `GET /Items/{itemId}/Images/{type}` and `/Items/{itemId}/Images/{type}/{index}`, where `type` is `Primary`, `Backdrop`, `Logo`, `Thumb`, `Banner`, `Art`, `Chapter`, …
  - Backdrops are indexed: `BackdropImageTags[i]` maps to `/Images/Backdrop/{i}`.
  - Episodes and seasons fall back to parent images via `SeriesPrimaryImageTag`, `ParentBackdropItemId` with `ParentBackdropImageTags`, `ParentLogoItemId` with `ParentLogoImageTag`, and `ParentThumbItemId` with `ParentThumbImageTag`.
- **Sizing:** `fillWidth`/`fillHeight` (a box to fill, aspect preserved), `maxWidth`/`maxHeight`, `width`/`height`, and `quality` (0–100, defaults to 90). jellyfin-web uses `fillWidth/fillHeight = ceil(css px × devicePixelRatio)` and `quality=96` ([cardbuilder url.ts](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/cardbuilder/utils/url.ts)). 12.0 never upscales beyond the source.
- **Format:** negotiated from the `Accept` header. WebP is served when accepted, otherwise JPG or PNG, with `Vary: Accept`. `format=` forces one.
- **Caching:** pass `tag={ImageTags[type]}`. The response then gets `Cache-Control: public, max-age=31536000, immutable` and an `ETag`, with 304 support ([ImageController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/ImageController.cs)). Tags change whenever the image changes, so tagged URLs are safe to cache forever, in a CDN, a service worker or a BFF disk cache.
- **BlurHash:** `ImageBlurHashes[type][tag]` is in every item DTO when images are enabled. Decode it client-side for placeholders.
- **Auth:** item image GETs are **anonymous** (no `[Authorize]`). Anyone who knows an item ID can fetch them ([issue #5415](https://github.com/jellyfin/jellyfin/issues/5415)). The browser can load them straight from Jellyfin when it is reachable; otherwise proxy and cache them through the BFF.

---

## 5. Built-in recommendation endpoints

12.x replaced the old logic with pluggable providers ([SimilarItemsManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SimilarItemsManager.cs)):
- Local providers are always on.
- Remote providers come from plugins, must be enabled and ordered per library (`TypeOptions.SimilarItemProviderOrder`), and are cached.

### 5.1 `GET /Items/{itemId}/Similar?limit=&fields=`

Aliases: `/Movies/{id}/Similar` and `/Shows/{id}/Similar`.

- **Movies (and Trailers)** use the "Local Genre/Tag" provider ([MovieSimilarItemsProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/MovieSimilarItemsProvider.cs)):
  - Candidates are scored by summed overlap weights: **Genre 10, Tag 5, Studio 5, Director 50, Actor or GuestStar 15**, per shared value.
  - Results are filtered to the user's accessible items with **`IsPlayed = false`**, so only unwatched items come back.
  - Results are de-duplicated by `PresentationUniqueKey` (alternate versions), and the default limit is 50.
  - Because `EnableExternalContentInSuggestions` defaults to true, results can include `Trailer` and `LiveTvProgram` items. **Filter by `Type`.**
- **Series:** not scored. It returns **random series that share the genres or tags**, with no played filter ([SeriesSimilarItemsProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SeriesSimilarItemsProvider.cs)).
- **Episodes:** always empty.

### 5.2 `GET /Movies/Recommendations?categoryLimit=5&itemLimit=8&parentId=&fields=`

Implemented in `GetMovieRecommendationsAsync` in [SimilarItemsManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SimilarItemsManager.cs).

- **Seeds:** up to 7 recently played movies and 10 random favorite or liked movies.
- **Categories:** `SimilarToRecentlyPlayed`, `SimilarToLikedItem`, `HasDirectorFromRecentlyPlayed`, `HasActorFromRecentlyPlayed`. They are interleaved round-robin, and the "similar" categories get double weight.
- **Response:** `RecommendationDto[] {BaselineItemName, CategoryId, RecommendationType, Items}`. This is ready-made "Because you watched X" rows.
- There is no TV equivalent.

### 5.3 `GET /Items/Suggestions`

`OrderBy Random`, recursive and non-virtual, **not personalized and not filtered by played state** ([SuggestionsController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/SuggestionsController.cs)). Useless as a recommender.

### 5.4 Good enough as a baseline?

**Only partly.** Movie Similar is a reasonable content-based kNN with sensible weights, and it already excludes watched items. Recommendations gives cheap seeded rows. What's missing:
- no collaborative signal across household members;
- no recency or popularity, and no use of `CommunityRating` or `CriticRating`;
- no runtime or mood context;
- weak TV support.

Use them as **candidate generators and a cold-start fallback**. Our recommender should score locally from the synced features (genres, tags, studios, people, provider IDs, ratings, year, runtime) plus watch history, and can re-rank server candidates.

---

## 6. Playback in a third-party web client (phase 2)

### 6.1 Flow

1. **`POST /Items/{id}/PlaybackInfo`** ([MediaInfoController](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/MediaInfoController.cs)). The query or body takes:
   - `UserId`, `StartTimeTicks`, `MaxStreamingBitrate`, `AudioStreamIndex`, `SubtitleStreamIndex`, `MediaSourceId`;
   - `EnableDirectPlay`, `EnableDirectStream`, `EnableTranscoding`, `AllowVideoStreamCopy`, `AllowAudioStreamCopy`;
   - and **`DeviceProfile`**, which has been mandatory in practice since server-side profiles were removed in 10.9.
2. The response is `PlaybackInfoResponse {MediaSources[], PlaySessionId, ErrorCode}`. Each `MediaSourceInfo` has `SupportsDirectPlay`, `SupportsDirectStream`, `SupportsTranscoding`, `TranscodingUrl`, `TranscodingSubProtocol` (`hls` or `http`), `Container`, `ETag`, `MediaStreams[]`, `DefaultAudioStreamIndex` and `DefaultSubtitleStreamIndex`.
3. Choose the URL the way jellyfin-web does ([playbackmanager.js `createStreamInfo`](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/playback/playbackmanager.js)):
   - **Direct play or direct stream:** `/Videos/{id}/stream.{container}?Static=true&mediaSourceId=…&deviceId=…&ApiKey=…&Tag={ETag}`. This is the original file with HTTP range support, and `PlayMethod` is `DirectPlay` (or `DirectStream` if only direct stream is supported).
   - **Transcode:** use `TranscodingUrl` exactly as given. For HLS it is `/videos/{id}/master.m3u8?DeviceId=…&MediaSourceId=…&VideoCodec=…&AudioCodec=…&…&PlaySessionId=…&ApiKey={token}` ([StreamInfo.ToUrl](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Dlna/StreamInfo.cs)), and `PlayMethod` is `Transcode`. **Don't build HLS URLs by hand**, since they are no longer in the spec.
4. Report playback (§7) using the same `PlaySessionId`, `MediaSourceId` and `PlayMethod`.

### 6.2 Auth on media URLs, and why to proxy

- `TranscodingUrl` **embeds the caller's token** as `ApiKey=`. HLS playlists are relative (`main.m3u8?<same query>`, `hls1/main/…`), and the query string, including `ApiKey`, is copied into every child URL ([DynamicHlsHelper.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Helpers/DynamicHlsHelper.cs)). Subtitle and trickplay playlists also append `ApiKey`.
- The progressive `/Videos/{id}/stream` endpoint and subtitle files are **unauthenticated**. The HLS controller is `[Authorize]` ([VideosController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/VideosController.cs), [DynamicHlsController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/DynamicHlsController.cs), [issue #5415](https://github.com/jellyfin/jellyfin/issues/5415)).
- **With a BFF that keeps tokens server-side, proxy media:** mount `/media/jf/*` → Jellyfin, strip `ApiKey` from URLs before handing them to the browser, and inject `Authorization: MediaBrowser … Token=` upstream.
  - Relative HLS URLs keep working through the proxy.
  - Pass `Range` headers through and stream without buffering.
  - Rewrite `ApiKey=` inside subtitle and trickplay playlists, or accept that it leaks there.
- The alternative is to let the browser hit Jellyfin directly with `ApiKey` in URLs. That is simpler and puts no bandwidth through the BFF, but it exposes a never-expiring token to the browser, its history and proxy logs. **This is a product owner decision.**

### 6.3 DeviceProfile

- The reference implementation is jellyfin-web's [browserDeviceProfile.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/scripts/browserDeviceProfile.js). It is about 1,650 lines of `canPlayType` and `MediaCapabilities` probing, plus per-browser HLS fMP4-vs-TS rules, `MinSegments: 2` on Apple, and `BreakOnNonKeyFrames`.
- jellyfin-web is **GPL-2.0**. Copying code from it into our app has licensing implications, so reimplement it instead.
- The SDK's `getBrowserDeviceProfile` is a 67-line stub that only emits subtitle profiles ([browser-profiles.ts](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/src/utils/browser-profiles.ts)).
- An illustrative starting point. Detect codecs at runtime before trusting it:

```json
{
  "MaxStreamingBitrate": 20000000,
  "DirectPlayProfiles": [
    { "Type": "Video", "Container": "mp4,m4v,mov", "VideoCodec": "h264,hevc", "AudioCodec": "aac,mp3,ac3,eac3" },
    { "Type": "Video", "Container": "webm", "VideoCodec": "vp9,av1", "AudioCodec": "opus,vorbis" }
  ],
  "TranscodingProfiles": [
    { "Type": "Video", "Container": "mp4", "Protocol": "hls", "Context": "Streaming",
      "VideoCodec": "hevc,h264", "AudioCodec": "aac,ac3,eac3", "MaxAudioChannels": "6",
      "MinSegments": 2, "BreakOnNonKeyFrames": true }
  ],
  "SubtitleProfiles": [
    { "Format": "vtt", "Method": "External" },
    { "Format": "ass", "Method": "Encode" }, { "Format": "ssa", "Method": "Encode" },
    { "Format": "pgssub", "Method": "Encode" }
  ],
  "CodecProfiles": [], "ContainerProfiles": []
}
```

The `webm` direct-play line applies to Chromium and Firefox only. Drop `hevc` unless `canPlayType('video/mp4; codecs="hvc1"')` passes.

### 6.4 Subtitles and audio tracks

- `MediaStreams[]` with `Type: Subtitle` carry `DeliveryMethod` (`External`, `Encode` (burn-in), `Embed`, `Hls`, `Drop`) and `DeliveryUrl` for external tracks, which is converted to WebVTT by the server. Load them as `<track kind="subtitles">`.
- ASS/SSA either burns in (forcing a transcode) or needs a JS renderer (jellyfin-web uses JASSUB; image subtitles use libbitsub in 12.0).
- **iPhone native fullscreen shows only native text tracks.** JS-rendered subtitles disappear there. For HLS on iOS, consider `EnableSubtitlesInManifest: true` on the transcoding profile with `Method: "Hls"` subtitle profiles.
- **Audio track switching:** browsers can't reliably switch tracks inside a direct-played file. The `audioTracks` API is Safari-only. Do what jellyfin-web does: call PlaybackInfo again with a new `AudioStreamIndex` and restart at the current position. That usually means HLS remuxing with only the chosen track.

### 6.5 What browser support implies (iOS Safari especially)

- **Containers and codecs:** Safari has no MKV, so MKV files *always* need at least an HLS remux on iOS. MP4/MOV with H.264 or HEVC (`hvc1`) direct-plays. Audio support covers AAC, MP3, AC3/EAC3 and FLAC/ALAC; DTS and TrueHD need transcoding. Expect a large share of a typical library to go through HLS on iPhone. Most of it is a cheap remux, but the server needs some hardware headroom.
- **HLS:** Safari plays HLS natively. Elsewhere use hls.js, which needs MSE, or ManagedMediaSource on **iOS 17.1+** since hls.js 1.5 ([hls.js](https://github.com/video-dev/hls.js/), [Safari 17.1 notes](https://webkit.org/blog/14735/)). On iPhone, prefer native HLS. hls.js is also a third-party library and needs a scan.
- **Autoplay (the Explore feed):**
  - iOS allows autoplay only for `muted` plus `playsinline` video ([WebKit video policies](https://webkit.org/blog/6784/new-video-policies-for-ios/)).
  - **Low Power Mode blocks autoplay entirely**: a play button appears ([WebKit bug 216887](https://bugs.webkit.org/show_bug.cgi?id=216887)). Design poster or backdrop states with tap-to-play.
  - Unmuting needs a user gesture.
  - Keep a small pool of `<video>` elements (one playing, one preloading), because iOS limits concurrent decoders and memory.
- **Mixed content:** if our app is HTTPS and Jellyfin is plain HTTP on the LAN, the browser blocks direct media and API calls. This is another reason to proxy.

---

## 7. Progress sync

### 7.1 Endpoints

All of these require a user token and are implemented in [PlaystateController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/PlaystateController.cs).

| Call | When | Body (main fields) |
|---|---|---|
| `POST /Sessions/Playing` | first frame | `PlaybackStartInfo`: `ItemId`, `MediaSourceId`, `PlaySessionId`, `PlayMethod`, `PositionTicks`, `AudioStreamIndex`, `SubtitleStreamIndex`, `CanSeek`, `IsPaused`, `IsMuted`, `PlaybackStartTimeTicks` |
| `POST /Sessions/Playing/Progress` | every 10 s, and on pause, unpause, seek, volume or track change | `PlaybackProgressInfo` (same fields, plus `EventName` in jellyfin-web) |
| `POST /Sessions/Playing/Stopped` | end, close or navigate away | `PlaybackStopInfo`: `ItemId`, `MediaSourceId`, `PlaySessionId`, `PositionTicks`, `Failed` |
| `POST /Sessions/Playing/Ping?playSessionId=` | optional keep-alive for transcodes | none |
| `POST /UserPlayedItems/{id}` (optional `datePlayed`) and `DELETE /UserPlayedItems/{id}` | manual mark played or unplayed | none |

- **Intervals:** jellyfin-web reports progress on a **10 s timer** (`setInterval(…, 10000)`) plus `timeupdate`-driven events (`pause`, `unpause`, `volumechange`, playlist changes) ([playbackmanager.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/playback/playbackmanager.js)).
- **`Stopped` with a `PlaySessionId` also kills that session's transcode jobs.** If `PositionTicks` is omitted, the server *assumes the item was fully played*: it increments `PlayCount`, sets `Played`, and resets the position. **Always send `PositionTicks`.** A negative position returns 400. ([SessionManager.OnPlaybackStopped](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Session/SessionManager.cs))
- Each progress report rewrites user data under the resume rules in §2.3. `LastPlayedDate` is updated when the position is greater than 0.
- Use `navigator.sendBeacon` or `fetch(..., {keepalive: true})` to the BFF for `Stopped` on page hide. The BFF forwards it to Jellyfin.
- Optionally call `POST /Sessions/Capabilities/Full` with `PlayableMediaTypes: ["Video"]` and `SupportsMediaControl: false`, so the dashboard shows a sensible session.

### 7.2 PlaySessionId

Take it from the `PlaybackInfo` response and send it on every report and every stream URL. It ties transcode jobs to the report and stops `KillTranscodingJobs` from falling back to "every job for this DeviceId".

### 7.3 Teasers are not playback

See §3.3: teasers must never be reported.

### 7.4 Real-time updates: WebSocket `/socket`

- **Connect:** `wss://<jellyfin>/socket?ApiKey=<token>`. The token is required ([WebSocketManager](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/HttpServer/WebSocketManager.cs)). The SDK builds the same URL ([api.ts](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/src/api.ts)). From Node you may send the `Authorization` header in the handshake instead.
- **Keep-alive:** the server sends `ForceKeepAlive` with `Data` set to N seconds. Send `{"MessageType":"KeepAlive"}` every N/2 seconds.
- **Messages for us** (`SessionMessageType`):
  - **`UserDataChanged`**: `{UserId, UserDataList: UserItemDataDto[]}`, sent to that user's sessions and debounced about 500 ms ([UserDataChangeNotifier](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/EntryPoints/UserDataChangeNotifier.cs)).
  - **`LibraryChanged`**: `{ItemsAdded, ItemsUpdated, ItemsRemoved, FoldersAddedTo, FoldersRemovedFrom, CollectionFolders}`, debounced by `LibraryUpdateDuration` (default **30 s**) ([LibraryChangedNotifier](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/EntryPoints/LibraryChangedNotifier.cs)).
  - Also `UserUpdated`, `UserDeleted`, `ServerRestarting` and `ServerShuttingDown`.
- **One socket per user token.** `UserDataChanged` goes only to that user's sessions, and an API-key socket receives none. A household needs a handful of sockets, held by the BFF.
- **Alternative:** the official [Webhook plugin](https://github.com/jellyfin/jellyfin-plugin-webhook) (v22, GPL-3.0) can POST `UserDataSaved`, `PlaybackStop`, `ItemAdded` and `ItemDeleted` to our backend from the whole server, with no per-user socket. It needs admin installation, and it is a third-party component, so it needs a scan.

---

## 8. Deep links

| Target | Link | Status |
|---|---|---|
| **Jellyfin web** (also the PWA, and the Android app, which is a WebView of jellyfin-web) | `{JELLYFIN_PUBLIC_URL}[/{BaseUrl}]/web/#/details?id={itemId}&serverId={serverId}`. For Series, Season and Episode, jellyfin-web adds `&context=tvshows` itself. | Works in 12.x. jellyfin-web still uses a **hash router** (`createHashRouter`) and builds exactly this URL ([appRouter.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/router/appRouter.js), [RootAppRouter.tsx](https://github.com/jellyfin/jellyfin-web/blob/master/src/RootAppRouter.tsx)). If the browser isn't signed in to Jellyfin web, the user lands on its login first. There is no documented "start playback" route; the user taps Play. |
| **Swiftfin (iOS)** | `swiftfin://{serverId}/{userId}/item/{itemId}` or `jellyfin://…` | Supported since **Swiftfin 1.7.0** (Nov 2026; the `jellyfin` scheme was added in Sep 2026). The app must already know that server and user; it switches user if needed ([DeepLink.swift](https://github.com/jellyfin/Swiftfin/blob/main/Shared/Services/DeepLink.swift), [Info.plist](https://github.com/jellyfin/Swiftfin/blob/main/Swiftfin/Resources/Info.plist)). The `jellyfin://` scheme may collide with other apps, so prefer `swiftfin://`. |
| Jellyfin iOS (jellyfin-expo) | registers only `org.jellyfin.expo://`, an Expo default, and has no item routing | **Not supported**: it only launches the app ([Info.plist](https://github.com/jellyfin/jellyfin-expo/blob/master/ios/Jellyfin/Info.plist)). |
| Jellyfin Android (phone) | no `VIEW`/`BROWSABLE` intent filter with a URL scheme | **Not supported** ([AndroidManifest](https://github.com/jellyfin/jellyfin-android/blob/master/app/src/main/AndroidManifest.xml)). The only option is an Android `intent://` URL that launches the package, without item navigation. |
| Jellyfin Android TV | `VIEW` on the launcher activity, driven by intent extras (home-screen channels) | Not usable from the web. |
| Findroid | launcher and download intents only | **Not supported** ([manifest](https://github.com/jarnedemeulemeester/findroid/blob/main/app/phone/src/main/AndroidManifest.xml)). |
| Streamyfin (community, iOS and Android) | scheme `streamyfin`, Expo Router (`app/(auth)/…/items/page.tsx`) | Likely `streamyfin:///items/page?id={itemId}`. **Unverified, so test it.** ([app.json](https://github.com/streamyfin/streamyfin/blob/develop/app.json)) |
| Infuse (iOS) | `infuse://x-callback-url/play?url={encoded stream URL}` | Documented ([Firecore API](https://support.firecore.com/hc/en-us/articles/215090997)). It plays a URL rather than an item, so the token sits in the URL and Infuse won't sync progress unless it is linked to the server. |

**Recommendation:** the default "Watch in Jellyfin" button opens the Jellyfin web details URL in a new tab. On iOS, add a "Open in Swiftfin" option the user can choose in settings, because a web page can't reliably detect installed apps. We need `serverId` (from `AuthenticationResult.ServerId` or `GET /System/Info/Public` → `Id`) and a configurable **public** Jellyfin URL, which may differ from the internal URL the BFF uses.

---

## 9. CORS, browser-direct vs backend proxy, reverse proxies

- **CORS:** the default `CorsHosts = ["*"]` gives `AllowAnyOrigin` plus any header and any method, **without credentials**. If an admin sets explicit hosts, Jellyfin switches to `WithOrigins(...).AllowCredentials()` ([CorsPolicyProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Server/Configuration/CorsPolicyProvider.cs)). Header-based auth works cross-origin by default, but the setting only lives in `system.xml`, not the UI. Users' own reverse proxies can override it.
- **BFF proxy (recommended)** has these advantages:
  - the token stays server-side;
  - no CORS or mixed-content problems;
  - one origin for the PWA;
  - image and clip caching;
  - DeviceId management;
  - the BFF can run the per-user WebSockets and the clip generator.

  The costs: video bytes pass through the BFF (fine at household scale with streaming pass-through), and the BFF must be a **Known Proxy** with `X-Forwarded-For` set correctly (§1.2).
- **Browser-direct** has fewer moving parts and no bandwidth through the BFF, but it needs the token in the browser, a Jellyfin URL reachable from where users are (LAN, VPN or a public reverse proxy), and HTTPS on Jellyfin if our app is HTTPS.
- **Hybrid** (a reasonable compromise): API calls always go through the BFF; images load direct from Jellyfin, since they are anonymous; media is proxied.
- **Reverse-proxy notes** ([networking docs](https://jellyfin.org/docs/general/post-install/networking/), [reverse proxy docs](https://jellyfin.org/docs/general/post-install/networking/reverse-proxy/)):
  - Respect the **Base URL** (for example `/jellyfin`) in every URL we build, including deep links. Changing it requires a server restart.
  - Proxies must allow WebSockets on `/socket`.
  - Configure **Local Networks** (CIDR) so local vs remote classification is right.
  - Jellyfin sometimes puts tokens in URLs, so scrub `ApiKey` from our own access logs.

---

## 10. `@jellyfin/sdk` (TypeScript)

**Status: not installed or cloned. It must pass the org security scan before use.**

| Fact | Detail |
|---|---|
| Version | **1.0.2** (2026-10-23). 1.0.0 shipped 2026-09-11 for Jellyfin 12.0. Compatibility: 1.0.x ↔ 12.x, 0.13/0.12 ↔ 10.11, 0.11 ↔ 10.10 ([README](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/README.md)). An `unstable` dist-tag is published several times a week. |
| Maturity | Official Jellyfin project, MPL-2.0, about 13k npm downloads a week (week of 2026-12-07). npm publishes carry provenance attestations, and the maintainers are `jellyfin-bot` and `thornbill` (npm registry metadata). jellyfin-web 12.0 migrated its WebSockets and dashboard pages to it ([12.0 notes](https://github.com/jellyfin/jellyfin/releases/tag/v12.0)). |
| How it's generated | `openapi-generator-cli` 7.20.0, generator **`typescript-axios`**, with custom templates, run against a patched copy of the server's `openapi.json` (`scripts/modify-schema.mjs`) ([openapitools.json](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/openapitools.json)). Hand-written extras cover server discovery, the `Api` class (header building), image URL helpers, a WebSocket subscription service (new in 1.0), and version utilities. |
| Dependencies | **No runtime `dependencies`; `peerDependencies: { axios: "^1.12.0" }`** ([package.json](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/package.json)). The npm package unpacks to about 4 MB in 711 files. ESM only (`"type": "module"`). The WebSocket service uses the global `WebSocket`, so it needs Node 22+ in the BFF. |
| Breaking changes in 1.0 | APIs were regrouped to match the 12.0 spec tags. `getItemsApi`, `getTvShowsApi`, `getPlaystateApi`, `getUserLibraryApi`, `getQuickConnectApi` and `getDynamicHlsApi` are gone. Their replacements are `getLibraryApi().getItems`, `getShowApi().getNextUp`, `getSessionApi().reportPlaybackProgress`, `getUserDataApi().markPlayedItem`, `getAuthenticationApi().initiateQuickConnect`, and so on ([CHANGELOG](https://github.com/jellyfin/jellyfin-sdk-typescript/blob/v1.0.2/CHANGELOG.md)). Most tutorials online still show the 0.x names, and there are no HLS helpers. |
| Gaps | `getBrowserDeviceProfile` is a stub (§6.3). Using 1.0 against a 10.11 server is unsupported; we would need 0.13 for that. |
| Security notes for the scan | axios suffered a **supply-chain compromise on 2026-03-31**: the malicious `axios@1.14.1` and `0.30.4` were published from a hijacked maintainer account and later removed ([Malwarebytes](https://www.malwarebytes.com/market-insights/news/2026/03/axios-supply-chain-attack-chops-away-at-npm-trust), [Tenable](https://tenable.com/blog/supply-chain-attack-on-axios-npm-package-scope-impact-and-remediations)). The SDK's peer range `^1.12.0` technically spans that version. If adopted, pin exact versions in the lockfile, use `npm ci --ignore-scripts`, and scan both `@jellyfin/sdk` and `axios`. |

**Worth it?** For our BFF, a **thin hand-written client is preferable.**
- We use about 25 endpoints, and every request needs custom handling the SDK doesn't help with: header building per user and device, 401 handling, proxying, `ApiKey` stripping.
- `fetch` is built into Node, which removes the axios dependency and its supply-chain surface.
- We can support 10.11 and 12.x with one codebase.
- Generate **types only** from the published spec, e.g. with `openapi-typescript` as a dev-time tool, which is also third-party and needs a scan. Alternatively, hand-write the 15 or so DTO subsets we use.

If the team prefers the SDK for its typed models and WebSocket helper, it is official and actively maintained, so it is acceptable after the scan, pinned, and limited to 12.x.

---

## Open questions / risks

1. **Token exposure vs bandwidth (product owner decision).** Proxying media through the BFF keeps tokens server-side but routes all video bytes through our backend. Letting the browser load media directly is simpler, but it exposes never-expiring tokens: `TranscodingUrl` contains `ApiKey`.
2. **Admin API key (product owner decision).** It is needed only for background clip pre-generation or sync while users are offline. It grants full admin rights, so storage and rotation would need care. Without it, clips can only be generated during a user's session, using that user's token.
3. **Clip spoilers and legality (product owner decision).** Which part of a film may be shown? We propose 8–25 % of the runtime, skipping intros, never the last third. Clips are generated from the household's own files for personal use. YouTube embeds bring Google tracking cookies (mitigated by `youtube-nocookie.com`) and YouTube terms-of-service constraints.
4. **Minimum server version (product owner decision).** Supporting 12.x only is simplest and matches SDK 1.0. Also supporting 10.11 is easy with a hand-written client (same routes, header auth works), but the 12.0 `GetItems` recursive change and the `/Similar` behavior differ between them.
5. **Login UX (product owner decision).** Password login (with lockout risk, so we must rate-limit), Quick Connect (needs a second signed-in device), or both. "Who's watching" profile pickers via `/Users/Public` reveal user names. Is that acceptable on a public URL?
6. **Server load from teasers.** On-demand HLS teasers on low-power NAS hardware without hardware acceleration can saturate the CPU as users scroll. Mitigations: clip caching, debounced start (play only after the card has been visible for 600 ms or more), one teaser at a time, a low bitrate cap, and explicit transcode stop. **Measure on the target server.**
7. **Trailer coverage is unknown.** Local trailers are probably rare, and `RemoteTrailers` coverage and link health depend on TMDb. Run a coverage script on the real library in the first spike.
8. **iOS constraints.** Low Power Mode disables autoplay. Native fullscreen hides JS subtitles. MKV always needs HLS. Concurrent `<video>` decoders are limited. Each needs explicit UX fallbacks.
9. **Use of hidden or unspecified endpoints.** HLS URLs (taken only from `TranscodingUrl`) and `DELETE /Videos/ActiveEncodings` are outside the 12.x spec. Under the 12.0 policy they could change without the usual deprecation cycle. Keep their use isolated behind one adapter.
10. **User-data sync gap.** There is no "changed since" query for user data. We depend on a WebSocket per user (or the Webhook plugin) plus periodic re-pulls. If the BFF is offline, changes are only reconciled at the next full re-pull.
11. **Network classification.** If the BFF isn't configured as a Known Proxy, all traffic looks local. That bypasses per-user remote-access restrictions and remote bitrate limits, which is a security issue for admins who rely on them. Document this in the setup guide and detect it if possible (compare the `RemoteEndPoint` in `/Sessions`).
12. **Deep links into mobile apps** exist only in Swiftfin (1.7.0+) and maybe Streamyfin. The official Jellyfin iOS and Android apps and Findroid have none, so Android users land in the browser.
13. **Licensing.** Do not copy code from jellyfin-web (GPL-2.0), for example its device profile. The SDK (MPL-2.0) has file-level copyleft only if we modify its files.
14. **Third-party scans required before use:** `@jellyfin/sdk`, `axios`, `hls.js`, any BlurHash decoder, `openapi-typescript`, and the server-side ffmpeg binary or build. Trailer tools (Trailarr) and the Webhook plugin are only *suggestions for users* and need the same scan if we ship or recommend them.

---

## Sources

Main sources, also cited inline:
- Server source `v12.4`: https://github.com/jellyfin/jellyfin/tree/v12.4. Release notes: [12.0](https://github.com/jellyfin/jellyfin/releases/tag/v12.0), [12.1](https://github.com/jellyfin/jellyfin/releases/tag/v12.1), [12.2](https://github.com/jellyfin/jellyfin/releases/tag/v12.2), [12.3](https://github.com/jellyfin/jellyfin/releases/tag/v12.3), [12.4](https://github.com/jellyfin/jellyfin/releases/tag/v12.4). PRs [#13306](https://github.com/jellyfin/jellyfin/pull/13306) and [#15559](https://github.com/jellyfin/jellyfin/pull/15559).
- OpenAPI: https://api.jellyfin.org/openapi/jellyfin-openapi-stable.json and the archive at https://api.jellyfin.org/openapi/stable/
- 12.0 announcement: https://jellyfin.org/posts/jellyfin-release-12.0/
- Auth guidance: https://gist.github.com/nielsvanvelzen/ea047d9028f676185832e51ffaf12a6f
- Docs: [Quick Connect](https://jellyfin.org/docs/general/server/quick-connect/), [Networking](https://jellyfin.org/docs/general/post-install/networking/), [Reverse proxy](https://jellyfin.org/docs/general/post-install/networking/reverse-proxy/), [Movies / extras](https://jellyfin.org/docs/general/server/media/movies/)
- jellyfin-web `master`: [playbackmanager.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/playback/playbackmanager.js), [browserDeviceProfile.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/scripts/browserDeviceProfile.js), [appRouter.js](https://github.com/jellyfin/jellyfin-web/blob/master/src/components/router/appRouter.js)
- SDK `v1.0.2`: https://github.com/jellyfin/jellyfin-sdk-typescript/tree/v1.0.2 and npm `@jellyfin/sdk`
- Security background: [issue #5415](https://github.com/jellyfin/jellyfin/issues/5415), axios compromise ([Malwarebytes](https://www.malwarebytes.com/market-insights/news/2026/03/axios-supply-chain-attack-chops-away-at-npm-trust))
- Browsers: [WebKit video policies](https://webkit.org/blog/6784/new-video-policies-for-ios/), [WebKit bug 216887](https://bugs.webkit.org/show_bug.cgi?id=216887), [Safari 17.1 / MMS](https://webkit.org/blog/14735/), [hls.js](https://github.com/video-dev/hls.js/)
- Mobile apps: [Swiftfin DeepLink.swift](https://github.com/jellyfin/Swiftfin/blob/main/Shared/Services/DeepLink.swift), [jellyfin-expo](https://github.com/jellyfin/jellyfin-expo), [jellyfin-android](https://github.com/jellyfin/jellyfin-android), [Findroid](https://github.com/jarnedemeulemeester/findroid), [Streamyfin](https://github.com/streamyfin/streamyfin), [Infuse API](https://support.firecore.com/hc/en-us/articles/215090997)
- Trailer tooling: [Trailarr](https://nandyalu.github.io/trailarr), [Cinema Mode plugin](https://github.com/CherryFloors/jellyfin-plugin-cinemamode), [Webhook plugin](https://github.com/jellyfin/jellyfin-plugin-webhook)
