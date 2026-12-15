# Recommender research: what-to-watch

*Researched 2026-12-14. Scope: how to rank and group the **unwatched items already in a household's Jellyfin library** for 1-6 users, on a small TypeScript/Node + SQLite backend shipped as one Docker image.*

---

## TL;DR

- **Don't build a collaborative-filtering (CF) model.** With 1-6 users and a few hundred to a few thousand items, the user-item matrix is too small and too correlated (people watch together) for matrix factorization or item-item CF to learn anything. You can still get CF signal by **importing item-item edges computed on millions of users elsewhere** (TMDB recommendations, Trakt related) and keeping only the edges where both items are in the library.
- **V1 = content-based, explainable, zero external services.** Build sparse TF-IDF vectors over the metadata Jellyfin already has: genres, **tags (Jellyfin's TMDB provider already imports TMDB keywords as tags)**, directors, writers, top-billed actors, studios/networks, decade, box-set. Turn watch state into signed weights: completion, rewatches, favorites, rating and recency count positive; abandonment counts negative. Build a positive profile and a negative profile (Rocchio-style) per user and score with cosine similarity. Put that into Netflix-style rows ("Because you watched X", "More from director Y", "Recently added for you"), diversify with MMR, and give every card a reason string. At about 5k items, all of this takes milliseconds in plain TypeScript. The slow part is the sync from Jellyfin, not the maths.
- **Don't rely on Jellyfin's own `/Items/{id}/Similar`.** On 10.11 it returns *random* items that share a genre or tag. On 12.x, movies get a weighted overlap score (director 50, actor 15, genre 10, tag 5, studio 5) and an optional TMDB provider; series are still random. It works as a baseline or a weak extra signal, not as the engine.
- **V2 = external co-watch edges plus (maybe) embeddings.** TMDB `/recommendations` and Trakt `/related` for the user's seed items, intersected with the library, give the strongest "people who liked X liked Y" signal. Overview embeddings (bge-small or multilingual-e5-small locally, or an Ollama endpoint if the household has one) add "vibe" similarity and power semantic search. **Ship them only if the offline replay eval shows a gain on real households.** Expect a modest gain, mostly for items with few tags.
- **V3 = "mood" queries through a local LLM** (Ollama, structured JSON output). The LLM turns free text into filters plus a query embedding. It never invents titles: it only ranks IDs we give it.
- **Licensing needs a decision before V2 and V3.** TMDB's API terms ban use "in connection with … a machine learning (ML) or artificial intelligence (AI) based Application" and cap caching at 6 months. Trakt's 2026 policy explicitly allows in-app recommendations from its related titles. MovieLens is research or non-commercial only.

---

## 0. Assumptions

- The backend talks to Jellyfin **as the logged-in user** (their access token). Library permissions and parental controls then apply automatically, because Jellyfin filters results per user.
- Current Jellyfin stable is **12.x** (v12.4, Oct 2026; v12.0 came out 2026-09-08, per `gh api repos/jellyfin/jellyfin/releases`). Some households will still run 10.11.
- Metadata may not be in English. Many households set the library metadata language to their own, which affects the choice of embedding model.

---

## 1. The data reality

### 1.1 What Jellyfin gives us, and what it doesn't

Per user and item, `UserItemDataDto` has `Played`, `PlayCount`, `PlaybackPositionTicks`, `PlayedPercentage`, `IsFavorite`, `Likes` (a rarely used thumbs up/down), `Rating`, `LastPlayedDate` and, for folders, `UnplayedItemCount` ([source](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Dto/UserItemDataDto.cs)). For a Series, Jellyfin computes `PlayedPercentage = playedEpisodes / totalEpisodes × 100` ([Folder.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Controller/Entities/Folder.cs)).

Gaps that shape the design:

1. **There is no event log.** We get only `LastPlayedDate` and a counter, not every play. Episodes give a rough timeline (each has its own `LastPlayedDate`). **Mitigation:** snapshot user data on every sync and store our own history. The [Playback Reporting plugin](https://github.com/jellyfin/jellyfin-plugin-playbackreporting) is an optional richer source.
2. **History disappears when media is deleted.** Jellyfin "only returns watch history for media currently on the server" ([NextUp README](https://github.com/20BBrown14/NextUp)). Our own signal table must outlive deleted items, keyed by provider IDs, so a re-download keeps its history.
3. **"Mark as played" is noise.** `MarkPlayed` forces `PlayCount ≥ 1` and sets `LastPlayedDate` to now when it is empty ([BaseItem.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Controller/Entities/BaseItem.cs)). A bulk "mark all played" therefore produces dozens of items with near-identical timestamps. Detect these clusters (for example ≥ 10 items within 60 s) and down-weight them.
4. **Implicit feedback only.** Almost nobody sets `Rating` or `Likes`. Favorites are sparse but strong.
5. **Ratings come without vote counts.** `CommunityRating` (usually TMDB or IMDb) has no vote count, so it can't be Bayesian-shrunk without an external call.
6. **People watch together.** On a couch, one account records the session for everyone.
7. **Some households share one account**, so that account's history mixes several people's tastes.

### 1.2 Why collaborative filtering inside one household is mostly useless

- **Not enough rows.** Item-item CF estimates sim(i, j) from users who interacted with both. With ≤ 6 users, every co-occurrence count is 0-6, so cosine or Jaccard estimates are near-binary and very high variance. Matrix factorization with ~6 rows has nothing to factorize. The implicit-feedback ALS family ([Hu, Koren, Volinsky 2008](http://yifanhu.net/PUB/cf.pdf)) needs many users per item to separate taste from noise.
- **Co-occurrence reflects shared sessions, not taste.** Two people who watched the same 40 films probably watched them *together*. CF would conclude they have identical tastes and recommend A's solo horror binge to B.
- **No overlap with candidates.** Candidates are by definition unwatched by the target user and often by everyone. CF can't score an item nobody in the household has touched, and that is most of the library.
- **Shared accounts break the single-vector user model** ([Verstrepen & Goethals, "Top-N recommendation for shared accounts", RecSys 2015](https://dl.acm.org/doi/10.1145/2792838.2800170)). This matters for content-based profiles too; see §2.4.

### 1.3 When household-level signal *is* useful

- **Social proof as an explainable boost or row.** "Alice finished this and favorited it" is a legitimate, high-precision reason. It needs a privacy opt-in.
- **Cold start for a new member.** Seed the new profile from the household aggregate until they have their own history.
- **Imported CF.** TMDB recommendations, Trakt related or MovieLens item-item similarities are CF computed on millions of users. We use them as item-item edges restricted to owned items (§4). This is how CF gets into a one-household app.

### 1.4 What the data rules in and out

| Approach | Verdict |
|---|---|
| Matrix factorization, ALS, BPR, neural CF trained on the household | **Out.** Too little data. |
| Item-item CF trained on the household | **Out** as a ranker. Possibly a tiny "household favorites" boost. |
| Content-based (metadata TF-IDF + cosine) | **In.** The V1 core. |
| Imported item-item edges (TMDB, Trakt, MovieLens) | **In** (V2), restricted to owned items. |
| Text embeddings of overviews | **In** as a secondary similarity channel and for search (V2). |
| Learned ranker (GBDT or MLP on clicks) | **Out** for V1/V2. Too few impressions per household. Keep hand-tuned weights and validate offline. |
| Bandits for exploration | Light-touch only (ε-slots, seeded jitter). There's too little traffic for anything heavier to converge. |

---

## 2. Content-based core (V1)

### 2.1 Features (all from one Jellyfin `/Items` call)

| Block | Source field | Notes |
|---|---|---|
| `genre` | `Genres` | ~20-30 values. Low IDF, but useful for calibration. |
| `tag` | `Tags` | **Includes TMDB keywords.** Jellyfin's TMDB movie and series providers call `AddTag(keyword)` unless the admin enabled "Exclude tags/keywords" ([TmdbMovieProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Providers/Plugins/Tmdb/Movies/TmdbMovieProvider.cs), [plugin config](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Providers/Plugins/Tmdb/Configuration/config.html)). This is the richest free signal. |
| `director`, `writer` | `People[Type=Director/Writer]` | Rare, so high IDF and strong signal. |
| `actor` | `People[Type=Actor/GuestStar]`, first ~6 by billing | Term frequency (tf) = `1/sqrt(1 + billingIndex)` so leads count more. |
| `studio` | `Studios` | For series this is the network (HBO, BBC). |
| `decade` | `ProductionYear` | Coarse era preference. |
| `rating` | `OfficialRating` bucket (kids, teen, adult) | Weak signal. It also keeps kids' films away from adult profiles. |
| `collection` | box-set membership | "Next in the saga" signal. |

**Pruning:** drop any feature that appears in only one item (df = 1), because it can't make two items similar. Cap actors to the top ~6 per item. This typically leaves a few thousand active features and 30-60 non-zeros per item.

### 2.2 Item vectors: TF-IDF with block weights

For item *i* and feature *f* in block *b*:

```
idf(f)      = ln((N + 1) / (df(f) + 1)) + 1          # smoothed IDF
x_i[f]      = tf_i(f) · idf(f)                        # tf is 1, except actors (billing)
x_i^b       = x_i restricted to block b, L2-normalized
v_i         = normalize( concat_b( ω_b · x_i^b ) )    # final unit vector
sim(i, j)   = v_i · v_j                                # cosine
```

Normalizing each block before weighting stops a 40-actor cast from swamping the two genres. Suggested starting block weights ω:

| genre | tag | director | writer | actor | studio | decade | rating | collection |
|---|---|---|---|---|---|---|---|---|
| 1.0 | 1.2 | 0.9 | 0.5 | 0.7 | 0.4 | 0.3 | 0.2 | 1.0 |

**Sanity reference:** Jellyfin 12's own movie similarity adds raw points per shared value: director 50, actor 15, genre 10, tag 5, studio 5 ([MovieSimilarItemsProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/MovieSimilarItemsProvider.cs)). Those are unnormalized counts, so directors are weighted up by hand. In our scheme IDF does that automatically and ω stays moderate. The design notes of the [localrecs plugin](https://raw.githubusercontent.com/rdpharr/jellyfin-plugin-localrecs/main/DESIGN.md) use the same layout (genres | actors | directors | tags | decades | ratings, TF-IDF, top-500 cap on actors and tags), which confirms the approach is practical.

### 2.3 From watch state to signed interaction weights

`w_ui = base_ui × modifiers × recency(t)`. These are opinionated starting values to tune with the offline eval (§7).

**Movies**

| State | Condition | base |
|---|---|---|
| Completed | `Played` or progress ≥ 85% | **+1.0** |
| Rewatched | `PlayCount ≥ 2` | +1.0 + 0.3 × min(PlayCount − 1, 3), so at most +1.9 |
| In progress | progress 10-85%, last played < 21 days ago | +0.3 (shown in Continue Watching, never as a candidate) |
| Ambiguous stop | progress 70-85%, > 21 days | 0 (credits, fell asleep) |
| **Abandoned** | progress 10-70%, > 21 days | **−0.5** |
| Sampled and bailed | progress < 10% but > 3 min, > 21 days | −0.2 |
| Accidental | < 3 min | ignore |
| Bulk-marked | timestamp cluster detected | +0.5, recency treated as one year old |

**Series** (*e* = episodes played, *T* = episodes available, *f* = e/T)

| State | Condition | base |
|---|---|---|
| Finished | f ≥ 0.9 | **+1.5** (hours invested) |
| Engaged, active | e ≥ 3 or f ≥ 0.3, last episode < 60 days ago | +1.0 (also feeds Next Up) |
| Engaged, stalled | same, > 90 days | +0.6 (liked it enough for 3+ episodes) |
| **Pilot dropped** | e ≤ 2 and f < 0.3, > 30 days | **−0.4** |

**Modifiers**

- `IsFavorite`: × 2.0. If base ≤ 0, set base = 1.0 first; a favorite overrides abandonment.
- `Rating` (0-10) if set: r ≥ 7 gives × (1 + (r − 7)/6); r < 4 replaces base with −0.7.
- `Likes = false`, or "not interested" in our app: −0.7 (goes to the negative profile).
- "Seen it elsewhere, liked it" from our app: +0.8.

**Recency**

```
recency(age_days) = 0.25 + 0.75 · 2^(−age_days / 180)   # 6-month half-life, floor 0.25
favorites: recency floored at 0.6                        # favorites are timeless
```

The localrecs plugin uses a 365-day half-life plus a 2× favorites boost ([DESIGN.md](https://raw.githubusercontent.com/rdpharr/jellyfin-plugin-localrecs/main/DESIGN.md)). 180 days reacts faster to taste drift, and the floor keeps old favorites relevant.

### 2.4 User profiles

**Positive and negative (Rocchio).** Classic relevance feedback, `q = α·q0 + β·mean(relevant) − γ·mean(non-relevant)`, uses roughly α = 1, β = 0.75, γ = 0.15 ([Manning et al., IR book §9.1.1](https://nlp.stanford.edu/IR-book/html/htmledition/the-rocchio-algorithm-for-relevance-feedback-1.html)). Our negatives are mostly deliberate (abandonment, dismissals), so give them more weight:

```
P_u = normalize( Σ_{w>0} w_ui · v_i )
N_u = normalize( Σ_{w<0} |w_ui| · v_i )
content(u, c) = P_u · v_c − γ · (N_u · v_c)      with γ = 0.35
```

Keep N_u separate rather than subtracting it inside P_u. That avoids one dismissed comedy deleting the "comedy" dimension, and it lets the UI explain "less like X".

**Multiple centroids (V1.5).** The average of "kids' animation" and "slasher horror" is a meaningless point. When a profile is broad (shared account, or eclectic taste), cluster the positive items into k = min(4, ⌊n/8⌋) groups (k-medoids on cosine) and score `max_k P_u,k · v_c`. Each cluster then becomes a natural row. This is the idea behind multi-embedding user models such as Pinterest's [PinnerSage](https://arxiv.org/abs/2007.03634), and it directly addresses the shared-account problem. "Because you watched X" rows already give much of this benefit in V1.

### 2.5 Item-to-item scores for "Because you watched X"

`bywx(seed, c) = sim(seed, c) × (0.8 + 0.2 · quality(c))`. Show the row only if ≥ 5 candidates have sim ≥ 0.15.

---

## 3. Text and semantic embeddings

### 3.1 Candidate models (ONNX sizes from the Hugging Face file listings)

| Model | Params | Dim | Max tokens | ONNX int8 / fp32 | Languages | License | Notes |
|---|---|---|---|---|---|---|---|
| [all-MiniLM-L6-v2](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2) (Xenova ONNX) | 22.7M | 384 | 256 (trained at 128) | **23 MB** / 90 MB | English | Apache-2.0 | Smallest, fastest, oldest. |
| [bge-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) | ~33M | 384 | 512 | **34 MB** / 133 MB | English | MIT | Better quality for about 1.5× the cost. |
| [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) | ~118M (large vocab) | 384 | 512 | 118 MB / 470 MB | ~100 | MIT | **Pick this if metadata isn't English.** Needs a `passage:` prefix. |
| [nomic-embed-text-v1.5](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5) | 137M | 768 (Matryoshka down to 64) | 8192 | 137 MB / 547 MB | mostly English | Apache-2.0 | Needs task prefixes. Overkill for ~80-word overviews. |
| [EmbeddingGemma-300m](https://huggingface.co/google/embeddinggemma-300m) | ~300M | 768 (Matryoshka down to 128) | 2048 | q4 ~197 MB | 100+ | Gemma terms (gated) | Best multilingual quality, heaviest, licence click-through. |

### 3.2 Runtime options in Node

1. **`@huggingface/transformers` (transformers.js) 4.3.2**, released 2026-10-27, Apache-2.0 ([releases](https://github.com/huggingface/transformers.js/releases), [v4 blog](https://huggingface.co/blog/transformersjs-v4)). `pipeline('feature-extraction', model, {dtype:'q8'})`, then mean-pool and normalize. Its npm dependencies are `onnxruntime-node`, `onnxruntime-web`, `sharp`, `@huggingface/tokenizers` and `@huggingface/jinja`. **`onnxruntime-node` is 307 MB unpacked and runs a `postinstall` script that downloads binaries** (npm registry metadata). That is a material hit on image size and on supply-chain review.
2. **`onnxruntime-node` plus a tokenizer, directly.** Fewer layers, same native binary.
3. **An Ollama endpoint (optional, configured by the household).** `POST /api/embed` takes an array `input` and returns L2-normalized vectors ([docs](https://docs.ollama.com/capabilities/embeddings), [API](https://docs.ollama.com/api/embed)). Models include `all-minilm`, `nomic-embed-text`, `embeddinggemma` and `qwen3-embedding`. **No npm dependency at all**: plain `fetch`. It's the best choice for households that already run Ollama, and it keeps the image small.

**Recommendation:** make embeddings a pluggable `Embedder` interface. The default is "off". "Ollama" needs only a URL. "Bundled" is an opt-in image variant that includes ONNX, so the default image stays slim.

### 3.3 CPU cost: rough estimates, measure in a spike

No clean, reproducible Node ONNX CPU benchmark exists for these models. The [sbert efficiency page](https://sbert.net/docs/sentence_transformer/usage/efficiency.html) gives relative backend speedups only as charts, and a vendor listing claims ~250 short sentences/s for MiniLM on a 4-vCPU `m5.xlarge`. A typical overview (with tagline and genres prepended) is ~100-150 tokens. Order of magnitude for **5,000 overviews**:

| Model | Desktop / mini-PC (8 threads) | Low-end NAS (4-core N100 / ARM) |
|---|---|---|
| MiniLM-L6 int8 | ~0.5-2 min | ~3-8 min |
| bge-small / e5-small int8 | ~1-4 min | ~6-15 min |
| nomic / EmbeddingGemma | ~5-15 min | 30+ min |

This is a **one-off** cost. After that only new or changed items are embedded (a handful per day). Run it in a `worker_thread` at low priority and cache by `(item_id, model, text_hash)`.

### 3.4 Storage and search

5,000 × 384 float32 = **7.7 MB**. Store it as a `BLOB` column (`Buffer` ↔ `Float32Array`) and brute-force. One profile-to-all scan is ~2M multiply-adds, about **1-3 ms in plain JS**. Top-50 neighbours for 5 seeds takes the same. **No vector database or approximate index is needed at this scale.** [sqlite-vec](https://github.com/asg017/sqlite-vec) (Apache-2.0, npm 0.1.9, last commit May 2026, still pre-1.0 "alpha" tags) would work, but it adds a native extension for no gain under ~100k vectors. Revisit only if libraries grow by 10×.

### 3.5 Does it beat metadata features?

Honest answer: **probably not on its own, but it helps as a second channel.** The reasoning:

- TMDB keywords (already in `Tags`) are human-curated themes ("time travel", "heist", "based on novel"). They overlap heavily with what an overview embedding captures, and they're cleaner.
- Overviews are short, marketing-flavoured and plot-premise-heavy ("a retired hitman…"). Embeddings capture premise and tone, which helps **items with few or no tags** (older or obscure titles, home-made metadata, anime with sparse TMDB data).
- Genre-based evaluations show raw text embeddings are noisy for genre structure ("Genre Spectrum" in [Beyond Labels, arXiv 2309.08787](https://arxiv.org/abs/2309.08787)).
- Embeddings are **indispensable for free-text search and mood queries (V3)**, where metadata can't follow "cozy", "bleak" or "mind-bending".

**Plan:** blend `0.7·content_tfidf + 0.3·content_embed`, and only if the replay eval (§7) improves HR@10 on real households.

---

## 4. External knowledge to fight sparsity

### 4.1 Jellyfin `/Items/{id}/Similar`: how it actually scores (read from source)

| Version | Movies | Series |
|---|---|---|
| **10.10** | One SQL score: +10 per shared genre, tag or studio value, +10 per shared person, +10 if the year is within 10, +5 more if within 5, up to +10 for parental-rating proximity ([SqliteItemRepository.cs @ v10.10.7](https://github.com/jellyfin/jellyfin/blob/v10.10.7/Emby.Server.Implementations/Data/SqliteItemRepository.cs)) | same |
| **10.11** | **Random** items that share any genre or tag: `OrderBy = Random` ([LibraryController.cs @ v10.11.0](https://github.com/jellyfin/jellyfin/blob/v10.11.0/Jellyfin.Api/Controllers/LibraryController.cs)) | **Random** |
| **12.x** | Pluggable providers. The local "Genre/Tag" provider scores director 50, actor or guest star 15, genre 10, tag 5, studio 5 and filters to unplayed. An optional remote **TMDB** provider (enabled per library by the admin) calls TMDB *recommendations* and resolves them to local items by provider ID, with a cache configurable from 0 to 365 days. Results are merged by provider order and position ([SimilarItemsManager.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SimilarItemsManager.cs), [MovieSimilarItemsProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/MovieSimilarItemsProvider.cs), [TmdbMovieSimilarProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Providers/Plugins/Tmdb/Movies/TmdbMovieSimilarProvider.cs)) | **Still random** among genre or tag matches ([SeriesSimilarItemsProvider.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SeriesSimilarItemsProvider.cs)) |

**Takeaways:**
- **Compute similarity ourselves.** Jellyfin's endpoint is random on 10.11, random for series on every version, and unweighted (no IDF) for movies on 12.x.
- On 12.x with the TMDB provider enabled, `/Similar` for a movie is a **free, key-less source of TMDB co-watch edges already restricted to the library**. Use it as a weak "external" signal if `/System/Info/Public` reports version ≥ 12. We can't tell whether the admin enabled the TMDB provider without admin rights.
- `GET /Movies/Recommendations` (Jellyfin's "Suggestions" tab) round-robins "similar to one of the last 7 played", "similar to liked", "has director from recent" and "has actor from recent" ([SimilarItemsManager.GetMovieRecommendationsAsync](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SimilarItemsManager.cs), [RecommendationType.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Dto/RecommendationType.cs)). It's a good **baseline to beat** in evaluation and a good template for row types.

### 4.2 TMDB

- **Endpoints:** `/movie/{id}/recommendations` and `/tv/{id}/recommendations` have an empty algorithm description in the docs ([ref](https://developer.themoviedb.org/reference/movie-recommendations)). In practice they behave like co-engagement and are what Jellyfin 12 uses. `/movie/{id}/similar` is "based on genres and keywords", and the docs warn results aren't always strong matches ([ref](https://developer.themoviedb.org/reference/movie-similar)); we already approximate it locally from tags. `/movie/{id}/keywords` ([ref](https://developer.themoviedb.org/reference/movie-keywords)) is redundant if Jellyfin imported tags. Pages hold 20 results.
- **Rate limits:** the old 40 requests per 10 s limit was removed in 2019. The current ceiling is "somewhere in the 40 requests per second range" and may change, so honor HTTP 429 ([rate limiting](https://developer.themoviedb.org/docs/rate-limiting)).
- **Terms** ([API terms, updated 2023-10-20](https://www.themoviedb.org/api-terms-of-use)):
  - The free licence is non-commercial.
  - The TMDB logo and an "uses TMDB but is not endorsed…" notice are mandatory.
  - **Caching is capped at 6 months.**
  - **Prohibited:** "Use the TMDB APIs or TMDB Content in connection with, including for training, a machine learning (ML) or artificial intelligence (AI) based Application."
  - Commercial examples include an LLM or chatbot "interactive query-response system" and revenue from "recommend[ing] content".
  - The licence is non-transferable, so each install should probably **bring its own API key**.
  - TF-IDF cosine over TMDB-sourced tags is arguably classic information retrieval, not "ML/AI", but **embedding TMDB overviews and feeding them to an LLM (V2/V3) is squarely in the grey zone.** Note that Jellyfin's overviews, genres and tags are themselves usually TMDB content. *(Not legal advice; see Open questions.)*

### 4.3 Trakt

- `GET /movies/{id}/related` and `/shows/{id}/related` return related titles. VIP users can pass `personalized=true` to re-order them ([API contract](https://github.com/trakt/trakt-api/blob/master/projects/api/src/contracts/movies/index.ts)).
- **Rate limits** ([updated 2026-10-13](https://github.com/trakt/trakt-api/blob/master/projects/developer/src/lib/guides/rate-limiting.md)): unauthenticated GET 500 per 5 min per client ID + public IP, authenticated GET 500 per 5 min per user. Honor `Retry-After`.
- **Policy** ([API use policy, updated 2026-10-20](https://github.com/trakt/trakt-api/blob/master/projects/developer/src/lib/guides/api-use-policy.md)):
  - Explicitly: "You may use related titles and other permitted API results to support recommendations within your app, including personalized recommendations…"
  - Standard access is free, including commercial use. No fixed cache limit, but no catalog mirroring.
  - Requires the attribution "[App] uses Trakt but is not endorsed or certified by Trakt".
  - Registering an app needs a verified GitHub account. **Apps unused for 30 days are deleted.**
  - "Giving other services access to Trakt through your app's credentials" is not permitted, while "using your own credentials for an otherwise permitted personal or self-hosted tool is allowed".
- **Conclusion:** Trakt is the most permissive source for co-watch edges. OAuth also enables **cold-start import of a user's Trakt history**.

### 4.4 MovieLens-derived item-item similarities

- `ml-latest` (generated 2023-07-20): 86,537 movies, 33.8M ratings, `links.csv` mapping to TMDB and IMDb IDs, plus the **tag genome** (1,128 tags with relevance scores per movie) ([README](https://files.grouplens.org/datasets/movielens/ml-latest-README.html)).
- The genome is the best public "mood" feature set for movies.
- **But:** the licence covers "research purposes" and bans commercial use without permission ([GroupLens](https://grouplens.org/datasets/movielens/), [UMN licensing](https://license.umn.edu/product/movielens-database)). The data is **movies only** and frozen at mid-2023. Shipping it means an offline pipeline and tens of MB in the image.
- **Verdict:** skip it. TMDB or Trakt edges give the same CF signal, cover TV and new releases, and have clearer terms for this use.

### 4.5 Pattern: use external data only to score owned items

Yes, this works, and it's exactly what Jellyfin 12 does (`HasAnyProviderIds`, then resolve to local items):

```
for each seed s in (user's top positive items ∪ newly added items):
    refs = TMDB recommendations(s.tmdbId)      # 1-2 pages, cached ≤ 6 months
           ∪ Trakt related(s.tmdbId)           # cached
    for (rank r, ref) in refs:
        if ref.tmdbId ∈ library:
            edge(s → item) += 1 / (1 + r/10)   # rank-decayed
external(u, c) = Σ_s w_us · edge(s → c)        # then percentile-normalize
```

**Cost:** call only for seeds (positives, favorites and new arrivals), so a few hundred requests the first time, then a trickle. Throttle to 2-4 requests/s. Expect to resolve maybe 5-20% of references to owned items. That's sparse but very high precision, and it explains well: "Fans of *Arrival* also liked this".

### 4.6 Licensing summary

| Source | Key or account | Terms fit for an in-app recommender | Cache | Coverage |
|---|---|---|---|---|
| Jellyfin metadata | none | the household's own server (content is mostly TMDB-sourced) | n/a | everything owned |
| Jellyfin 12 `/Similar` (TMDB provider) | none for us | Jellyfin's key and setup | Jellyfin-side, 0-365 days | movies and series |
| TMDB | per-install key | OK for non-commercial use, **ML/AI clause** | ≤ 6 months | movies and TV |
| Trakt | per-install client ID (verified GitHub) | **explicitly allowed** | proportionate | movies and TV |
| MovieLens | none | research and non-commercial only | n/a | movies, ≤ 2023 |

---

## 5. Ranking and UX layer

### 5.1 Feed structure (rows)

| # | Row | Source | Notes |
|---|---|---|---|
| 1 | Continue watching | `/UserItems/Resume` | Not a recommendation; always first. |
| 2 | Next up | `/Shows/NextUp` | Series in progress. |
| 3 | **Top picks for you** | blended score + MMR | Includes ε exploration slots. |
| 4 | **Because you watched X** (×2-3) | item-to-item from top seeds | Seeds are recent completions or favorites, at most 1 per taste cluster. |
| 5 | Continue the saga | box-set order | "Watched part 1, part 2 is unwatched": very high precision. |
| 6 | New episodes of shows you finished | series with `UnplayedItemCount > 0` and history | |
| 7 | **More from director Y** / **Starring Z** | person affinity | Directors: Σw ≥ 1.5 over ≥ 2 watched. Actors: ≥ 3 watched. Needs ≥ 3 unwatched items. |
| 8 | Recently added for you | `DateCreated` < 30 days, ranked by content score | |
| 9 | [Tag or genre] you like ("Heist movies") | top profile features with enough items | |
| 10 | Hidden gems | high community rating, low household plays, mid-high content score | |
| 11 | Something different | high quality, low-to-mid similarity, not in N_u | Exploration. |
| 12 | Short on time | runtime ≤ 100 min (or user-chosen), ranked by score | "Runtime fit" chip. |
| 13 | Popular in your household | other members' positives | **Opt-in**, privacy. |

Assembly: pin rows 1-3, then interleave the rest by row strength (mean of each row's top-5 scores), with a daily seeded shuffle among similar strengths. Keep rows with ≥ 5 items. **De-duplicate:** an item appears in at most 2 rows and only once among the first 6 cards across the page.

### 5.2 Blending ("Top picks")

Percentile-normalize each signal within the candidate pool so weights mean something:

```
score(u,c) = 0.60·pct(content)        # P_u·v − γ·N_u·v (plus 0.3 embed channel in V2)
           + 0.15·quality             # CommunityRating/10, averaged with CriticRating/100 if present; 0.5 if missing
           + 0.10·fresh               # exp(−daysSinceAdded / 21)
           + 0.10·pct(external)       # V2: TMDB/Trakt/Jellyfin-12 edges; in V1 fold this into content
           + 0.05·household           # opt-in
           − fatigue                  # 0.04 × min(impressionsWithoutAction, 5)
           + jitter                   # Gumbel noise, scale 0.03, seeded by (user, date)
```

The seeded jitter makes the feed feel fresh day to day without random reshuffles on every refresh.

### 5.3 Diversity

- **MMR** ([Carbonell & Goldstein 1998](https://www.cs.cmu.edu/~jgc/publication/The_Use_MMR_Diversity_Based_LTMIR_1998.pdf)): repeatedly pick `argmax λ·rel(c) − (1−λ)·max_{s∈S} sim(c,s)`, with λ = 0.7 for Top picks and 0.85 inside "Because you watched" rows (they're meant to be focused). Run it on the top ~200 to fill 20 slots, which is trivial cost.
- **Calibration** ([Steck 2018, "Calibrated recommendations"](https://dl.acm.org/doi/10.1145/3240323.3240372)): if someone's history is 70% comedy and 30% horror, the top 20 shouldn't be 100% comedy. A cheap version: cap any single genre at max(40%, 1.5 × its history share) in Top picks.
- **Mix types:** at most ~60% of one type (movie or series) in Top picks, unless the user only watches one type.

### 5.4 Exploration vs exploitation

With one household there's too little traffic for bandits to converge. Keep it simple:
- **ε-slots:** positions 4 and 9 of Top picks are filled from candidates with high quality, content percentile 40-70% and no negative-profile hit.
- The **"Something different"** row.
- **Seeded daily jitter** (above).
- Log exploration clicks separately. If a user engages with exploration slots, their profile grows naturally, so no special learning is needed.

### 5.5 Explainability (reason strings)

Explanations come almost for free with linear content scores. For candidate c, `contrib_f = P_u[f] · v_c[f]`. Take the top 1-2 features and name the 1-2 watched items that carry each feature (highest w_ui).

| Top contributor | Template |
|---|---|
| seed item (BYW row) | "Because you watched *Arrival*" |
| director | "Directed by Denis Villeneuve, like *Arrival* and *Sicario*" |
| actor | "With Florence Pugh, like *Midsommar*" |
| tag | "Heist, like *Inside Man*" |
| collection | "Next in the *Dune* saga" |
| external edge (V2) | "Fans of *Arrival* also liked this" (with TMDB or Trakt attribution) |
| freshness | "New in your library" |
| exploration | "Something different, highly rated" |

Never show a raw score. Allow a "Why this?" tap that shows up to 3 contributors.

### 5.6 Series vs movies

- **Unit:** a Series is one recommendable item, using series-level metadata (studio = network). Watch history comes from episodes, aggregated per series (§2.3).
- **Candidates:** series with **zero episodes played** go to discovery rows. Partially watched series belong to Next Up or Continue Watching, never to "picks".
- **Scale:** series carry more tags and cast than movies, so cosine distributions differ. Percentile-normalize within each type before mixing.
- **Runtime fit:** use episode runtime for series, and offer an "I have ~45 min" chip.

### 5.7 Cold start

| Positive items n | Strategy |
|---|---|
| 0 | **Onboarding:** "Pick 3+ you enjoyed" from a grid of ~36 owned titles, chosen by MMR over popularity × quality so they span genres, plus search. Optionally "never show me" genres. Picks count as +1.0 at today's date. If skipped, fall back to household aggregate (opt-in) + quality + recently added. |
| any | **Favorites count immediately** (+2.0). Optional V2: import Trakt history via OAuth. |
| 1-4 | Ramp `α = n/5`: `score = α·personal + (1−α)·(quality + fresh + household)`. |
| ≥ 5 | Fully personalized. |

### 5.8 Negative feedback

| UI action | Stored as | Effect |
|---|---|---|
| "Not interested" | `feedback(kind='not_interested')` | Excluded permanently. Added to N_u with weight 1.0. |
| "Not now" / swipe away | `feedback(kind='snooze', until=+30d)` | Hidden for 30 days. No profile change. |
| "Seen it" (+ liked or disliked) | `feedback(kind='seen', sentiment)` | Excluded; ±0.8 to the profile. Optionally write back to Jellyfin with "mark played". |
| "Hide this series" | `feedback(kind='hide_series')` | Excluded. N_u weight 1.0. |
| Ignored impressions | `impressions` aggregate | Fatigue penalty (§5.2), reset after 60 days. |

Cap negative influence: N_u uses at most the 50 most recent negatives, and γ stays at or below 0.5. Optionally mirror dislikes to Jellyfin via `Likes=false` (`/UserItems/{id}/Rating?likes=false`) so they survive a reinstall. Other Jellyfin clients ignore this field.

---

## 6. Prior art

| Project | What it does | Recommender approach | Lessons for us |
|---|---|---|---|
| **Jellyfin "Suggestions" tab** (`/Movies/Recommendations`) | Rows inside Jellyfin | Round-robin of similar-to-recent, similar-to-liked, director-from-recent, actor-from-recent ([source](https://github.com/jellyfin/jellyfin/blob/v12.4/Emby.Server.Implementations/Library/SimilarItems/SimilarItemsManager.cs)) | Good row taxonomy. Weak scoring. Use as an eval baseline. |
| **[Home Screen Sections](https://github.com/IAmParadox27/jellyfin-plugin-home-sections)** (★571, GPL-3.0, active) | Netflix-style home rows in Jellyfin | "Because You Watched" picks one of the last 15 played movies and calls Jellyfin's similar engine, 16 items | Shows demand for BYW rows. Inherits Jellyfin's weak similarity. |
| **[jellyfin-plugin-localrecs](https://github.com/rdpharr/jellyfin-plugin-localrecs)** (★62, GPL-3.0, beta) | Per-user virtual libraries | TF-IDF over genres, actors, directors, tags, decades, ratings. Cosine. 365-day decay. 2× favorites. Only fully played items count ([DESIGN.md](https://raw.githubusercontent.com/rdpharr/jellyfin-plugin-localrecs/main/DESIGN.md)) | **Closest to our V1.** Targets < 2 min for 2k items. Their "lessons learned" (symlinks, .strm breakage, duplicate Next Up) show why a **separate app beats hacking Jellyfin libraries**. We should also use abandonment and partial-series signals, which they ignore. |
| **[jellyfin-helper](https://github.com/JellyPlugins/jellyfin-helper)** (★73, active) | Plugin with recommendations | "heuristic + learned + neural MLP, 41 features", global priors for cold start | Heavier ML than the data supports, but it confirms cold-start priors matter. |
| **[SuggestArr](https://github.com/giuseppe99barchetta/SuggestArr)** (★1.4k, MIT, active) | Requests *new* content in Seerr | TMDB similar or recommendations for recently watched; optional LLM provider; Trakt enrichment | It's about acquisition, not ranking owned items. It does show per-user seeds from recent history work. |
| **Recommendarr** (LLM-based) | LLM suggestions from Sonarr/Radarr and Plex/Jellyfin/Trakt history ([HN](https://hn.svelte.dev/item/43230790), [Docker Hub](https://hub.docker.com/r/tannermiddleton/recommendarr)) | Prompt an OpenAI-compatible LLM with the library and history | The original GitHub repos now return 404. LLMs hallucinate titles and need constraining to known IDs. |
| **[NextUp](https://github.com/20BBrown14/NextUp)** (Python) | Virtual recommendation libraries + Seerr | TMDB recommendations per watched item; 90/10 weighting toward most-watched genres | Documents the "history disappears with deleted media" problem, which it solves with [WatchState](https://github.com/arabcoders/watchstate). |
| **[jellynext](https://github.com/luall0/jellynext)** (★165) | Per-user virtual libraries | Trakt recommendations | Trakt is a viable source. |
| **[Immaculaterr](https://github.com/ohmzi/Immaculaterr)** (TS/Nest/Prisma/SQLite, Plex) | Collections per viewer | TMDB candidates, multi-factor rank (similarity, quality, novelty, popularity), "wildcard lanes" interleaved ([ARCHITECTURE.md](https://github.com/ohmzi/Immaculaterr/blob/HEAD/doc/ARCHITECTURE.md)) | Similar stack. Interleaving exploration lanes validates §5.4. |
| **[findarr](https://github.com/Lillifee/findarr)** (TS, MIT) | Swipe discovery | Like/dislike once, never re-show; taste from genres and keywords | Never re-show dismissed items. A swipe UX gives fast cold-start signal. |
| **[Seerr](https://github.com/seerr-team/seerr)** (Overseerr and Jellyseerr merged, ★13.5k) | Request manager discover page | Admin-configurable TMDB sliders (trending, popular, genre, keyword, studio, network) ([discover.ts](https://github.com/seerr-team/seerr/blob/develop/server/constants/discover.ts)); not personalized | Configurable rows are popular. Keyword and genre rows are cheap wins. |
| **[Kometa](https://github.com/Kometa-Team/Kometa)** (Plex) | Builds collections from lists | TMDB recommendation and similar builders, external lists | Not personalized per user. |

**The gap we fill:** almost every tool optimizes for *acquiring* new content (TMDB, Trakt or an LLM feeding Seerr or Radarr). Ranking **what you already own** is handled only by Jellyfin's weak built-in similarity or by fragile virtual-library plugins. A standalone mobile feed with good content-based ranking and explanations is a real niche.

---

## 7. Evaluation for a tiny dataset

### 7.1 Offline

- **Prequential replay (main metric).** Sort a user's positive watch events by time. For each event *k* after the first 5, build the profile from events before *k* only, rank the library minus items already watched before *k*, and record the rank of item *k*. Report **HR@10, HR@20, MRR** and the median rank percentile. Every watch becomes a test case, so even a 60-item history gives ~55 data points. This generalizes leave-one-out HR@K (used e.g. in [NCF, He et al. 2017](https://arxiv.org/abs/1708.05031)) to a time-respecting replay.
- **Leave-last-out** as a quick smoke test: hide the last 1-3 completions.
- **Baselines to beat:** random, quality-only, recently-added, Jellyfin `/Movies/Recommendations` and `/Similar` from the last watched item.
- **Ablations:** each block weight set to 0, with and without negatives, with and without embeddings, with and without external edges. This is how weights get tuned, by grid search on the household's own data.
- **Beyond accuracy:** catalog coverage (share of the library that appears in anyone's top 20), intra-list diversity (mean pairwise 1 − sim in the top 20), and repetition across days.
- **Caveat:** the user chose the hidden item from this library, so replay rewards "what they'd pick anyway". It's still the best signal available. Ship it as `npm run eval` plus a hidden `/debug/recs` page with per-card score breakdowns.

### 7.2 Online

Log every impression with (row, position) and every action:

| Signal | Meaning | Strength |
|---|---|---|
| Card tap → details | Interest | weak |
| Trailer start | Interest | weak-medium |
| **Trailer watch-through ≥ 75%** | Engaged interest | medium |
| Trailer abandoned < 10 s | Mild negative | weak |
| **Play within 24 h of impression** | Conversion | strong |
| **Completion ≥ 85% of a recommended item** | Recommendation success | strongest |
| Dismiss / not interested | Negative | strong |
| Session start → first play time | Feed usefulness | aggregate |

With 1-6 users, A/B tests aren't statistically meaningful. To compare two rankers, use **team-draft interleaving** within a single row ([Radlinski, Kurup, Joachims, CIKM 2008](https://www.cs.cornell.edu/people/tj/publications/radlinski_etal_08b.pdf)): merge both rankings alternately, credit clicks to the ranker that contributed the item, and accumulate over weeks. A per-row conversion dashboard is enough for V1.

---

## 8. Implementation sketch (TypeScript)

### 8.1 Pipeline

```
Jellyfin ──(sync: full on first run, then incremental)──► SQLite mirror
   │  /Items?Recursive&IncludeItemTypes=Movie,Series&Fields=Genres,Tags,People,Studios,
   │       Overview,Taglines,ProviderIds,RemoteTrailers,DateCreated,OfficialRating,
   │       CommunityRating,CriticRating,RunTimeTicks,ProductionYear&EnableUserData=true
   │  incremental: minDateLastSaved (items), minDateLastSavedForUser (user data)
   │  push: WebSocket messages UserDataChanged / LibraryChanged, or the Webhook plugin
   ▼
features + idf  →  item vectors (sparse)  →  [V2] embeddings (worker thread)
   ▼
per-user signals (w_ui)  →  P_u / N_u (/ clusters)
   ▼
candidate scoring  →  rows  →  MMR / dedupe  →  reasons  →  recs_cache (JSON per user)
   ▼
GET /api/feed  (reads the cache; recomputes if stale)
```

The incremental parameters `minDateLastSaved` and `minDateLastSavedForUser` exist on `/Items` ([ItemsController.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/Jellyfin.Api/Controllers/ItemsController.cs)). Jellyfin's session WebSocket emits `UserDataChanged` and `LibraryChanged` ([SessionMessageType.cs](https://github.com/jellyfin/jellyfin/blob/v12.4/MediaBrowser.Model/Session/SessionMessageType.cs)). The [Webhook plugin](https://github.com/jellyfin/jellyfin-plugin-webhook) is an alternative if the admin installs it.

### 8.2 SQLite schema

```sql
CREATE TABLE items (
  id TEXT PRIMARY KEY,               -- Jellyfin item id
  type TEXT NOT NULL,                -- 'Movie' | 'Series'
  name TEXT NOT NULL, year INT, runtime_min REAL,
  community_rating REAL, critic_rating REAL, official_rating TEXT,
  date_added TEXT, overview TEXT, tagline TEXT,
  tmdb_id TEXT, imdb_id TEXT, tvdb_id TEXT,
  presentation_key TEXT,             -- dedupe multi-version items
  collection_ids TEXT,               -- JSON array of box-set ids
  trailer_url TEXT,
  episode_count INT,                 -- series only
  deleted_at TEXT,                   -- soft-delete: keep history when media disappears
  updated_at TEXT NOT NULL
);
CREATE INDEX items_tmdb ON items(tmdb_id);

CREATE TABLE features (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,                -- genre|tag|director|writer|actor|studio|decade|rating|collection
  value TEXT NOT NULL,
  df INT NOT NULL DEFAULT 0, idf REAL,
  UNIQUE(kind, value)
);
CREATE TABLE item_features (
  item_id TEXT NOT NULL REFERENCES items(id),
  feature_id INT NOT NULL REFERENCES features(id),
  tf REAL NOT NULL DEFAULT 1,
  PRIMARY KEY (item_id, feature_id)
) WITHOUT ROWID;

CREATE TABLE item_embeddings (       -- V2
  item_id TEXT NOT NULL, model TEXT NOT NULL, text_hash TEXT NOT NULL,
  dim INT NOT NULL, vec BLOB NOT NULL,         -- Float32Array bytes, L2-normalized
  PRIMARY KEY (item_id, model)
) WITHOUT ROWID;

CREATE TABLE item_edges (            -- external and precomputed neighbours
  src_id TEXT NOT NULL, dst_id TEXT NOT NULL,
  source TEXT NOT NULL,              -- 'tmdb'|'trakt'|'jellyfin'|'content'|'embed'
  score REAL NOT NULL, rank INT,
  fetched_at TEXT NOT NULL, expires_at TEXT,   -- TMDB: ≤ 6 months
  PRIMARY KEY (src_id, dst_id, source)
) WITHOUT ROWID;

CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT, onboarded_at TEXT,
  household_opt_in INT NOT NULL DEFAULT 0,
  last_user_sync TEXT
);

CREATE TABLE user_item_state (       -- mirror of Jellyfin UserData plus our snapshots
  user_id TEXT NOT NULL, item_id TEXT NOT NULL,
  played INT, play_count INT, position_ticks INT, played_pct REAL,
  is_favorite INT, likes INT, rating REAL, last_played_at TEXT,
  episodes_played INT,               -- series aggregate
  bulk_marked INT NOT NULL DEFAULT 0,
  first_seen_played_at TEXT,         -- our own history: when we first saw played=1
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
) WITHOUT ROWID;

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL, item_id TEXT NOT NULL,
  kind TEXT NOT NULL,                -- not_interested|snooze|seen|hide_series|onboarding_like
  sentiment INT,                     -- -1/0/+1 for 'seen'
  until TEXT,                        -- snooze expiry
  created_at TEXT NOT NULL
);
CREATE INDEX feedback_user ON feedback(user_id, item_id);

CREATE TABLE impressions (
  id INTEGER PRIMARY KEY,
  user_id TEXT NOT NULL, item_id TEXT NOT NULL,
  row_key TEXT NOT NULL, position INT NOT NULL, ranker TEXT,  -- for interleaving
  shown_at TEXT NOT NULL,
  action TEXT,                       -- tap|trailer_start|trailer_75|play|dismiss
  action_at TEXT, trailer_ms INT
);
CREATE INDEX impressions_user ON impressions(user_id, shown_at);

CREATE TABLE recs_cache (
  user_id TEXT PRIMARY KEY, generated_at TEXT NOT NULL,
  inputs_hash TEXT NOT NULL,         -- invalidates when signals or library change
  payload TEXT NOT NULL              -- JSON rows with item ids and reason strings
);
```

### 8.3 Core code

```ts
type Kind = 'genre'|'tag'|'director'|'writer'|'actor'|'studio'|'decade'|'rating'|'collection';
const OMEGA: Record<Kind, number> = { genre: 1.0, tag: 1.2, director: 0.9, writer: 0.5,
  actor: 0.7, studio: 0.4, decade: 0.3, rating: 0.2, collection: 1.0 };
interface SparseVec { idx: Int32Array; val: Float32Array }   // sorted by idx, unit norm

const idf = (df: number, n: number) => Math.log((n + 1) / (df + 1)) + 1;

function itemVector(feats: { fid: number; kind: Kind; tf: number }[], idfs: Float32Array): SparseVec {
  const blocks = new Map<Kind, { fid: number; w: number }[]>();
  for (const f of feats) {
    const arr = blocks.get(f.kind) ?? []; arr.push({ fid: f.fid, w: f.tf * idfs[f.fid] });
    blocks.set(f.kind, arr);
  }
  const out: { fid: number; w: number }[] = [];
  for (const [kind, arr] of blocks) {
    const n = Math.sqrt(arr.reduce((s, a) => s + a.w * a.w, 0)) || 1;
    for (const a of arr) out.push({ fid: a.fid, w: (OMEGA[kind] * a.w) / n });
  }
  const g = Math.sqrt(out.reduce((s, o) => s + o.w * o.w, 0)) || 1;
  out.sort((a, b) => a.fid - b.fid);
  return { idx: Int32Array.from(out, o => o.fid), val: Float32Array.from(out, o => o.w / g) };
}

const recency = (ageDays: number, fav: boolean) =>
  Math.max(fav ? 0.6 : 0, 0.25 + 0.75 * 2 ** (-ageDays / 180));

function movieWeight(s: UserItemState, now: number): number {
  const ageDays = s.lastPlayedAt ? (now - s.lastPlayedAt) / 86_400_000 : 365;
  const pct = s.played ? 100 : (s.playedPct ?? 0);
  let base = 0;
  if (pct >= 85) base = 1 + 0.3 * Math.min(Math.max(s.playCount - 1, 0), 3);
  else if (pct >= 10 && ageDays < 21) base = 0.3;
  else if (pct >= 70) base = 0;
  else if (pct >= 10) base = -0.5;
  else if (s.positionMin > 3 && ageDays >= 21) base = -0.2;
  if (s.bulkMarked && base > 0) base = 0.5;
  if (s.isFavorite) base = Math.max(base, 1) * 2;
  if (s.rating != null) { if (s.rating < 4) base = -0.7; else if (s.rating >= 7) base *= 1 + (s.rating - 7) / 6; }
  if (s.likes === false) base = -0.7;
  return base * recency(s.bulkMarked ? 365 : ageDays, s.isFavorite);
}

function profiles(signals: { v: SparseVec; w: number }[], nFeat: number) {
  const pos = new Float32Array(nFeat), neg = new Float32Array(nFeat);
  for (const { v, w } of signals) {
    const t = w > 0 ? pos : neg, a = Math.abs(w);
    for (let k = 0; k < v.idx.length; k++) t[v.idx[k]] += a * v.val[k];
  }
  return { pos: normalize(pos), neg: normalize(neg) };
}

const dotDense = (p: Float32Array, v: SparseVec) => {
  let s = 0; for (let k = 0; k < v.idx.length; k++) s += p[v.idx[k]] * v.val[k]; return s;
};
const GAMMA = 0.35;
const content = (P: { pos: Float32Array; neg: Float32Array }, v: SparseVec) =>
  dotDense(P.pos, v) - GAMMA * dotDense(P.neg, v);

function mmr<T extends { rel: number; v: SparseVec }>(c: T[], k: number, lambda = 0.7): T[] {
  const picked: T[] = [], pool = [...c];            // rel must be in [0,1]
  const maxSim = new Float32Array(pool.length);      // incremental: O(k·n)
  while (picked.length < k && pool.length) {
    let bi = 0, best = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const s = lambda * pool[i].rel - (1 - lambda) * maxSim[i];
      if (s > best) { best = s; bi = i; }
    }
    const [chosen] = pool.splice(bi, 1); maxSim.copyWithin(bi, bi + 1); picked.push(chosen);
    for (let i = 0; i < pool.length; i++) maxSim[i] = Math.max(maxSim[i], sparseDot(pool[i].v, chosen.v));
  }
  return picked;
}

function reason(P: Float32Array, v: SparseVec, meta: FeatureMeta, carriers: (fid: number) => string[]): string {
  let bestF = -1, best = 0;
  for (let k = 0; k < v.idx.length; k++) { const c = P[v.idx[k]] * v.val[k]; if (c > best) { best = c; bestF = v.idx[k]; } }
  if (bestF < 0) return 'Highly rated in your library';
  const f = meta[bestF], like = carriers(bestF).slice(0, 2).map(t => `*${t}*`).join(' and ');
  switch (f.kind) {
    case 'director': return `Directed by ${f.value}, like ${like}`;
    case 'actor':    return `With ${f.value}, like ${like}`;
    case 'collection': return `Next in the ${f.value} saga`;
    default:         return `${f.value}, like ${like}`;
  }
}
```

### 8.4 When to compute

| Trigger | Work | Cost at about 5k items |
|---|---|---|
| First run | Full item sync (paged, 500 per page), features, IDF, vectors | Seconds to a minute, bound by Jellyfin I/O (`People` is the heavy field) |
| Library change (WebSocket or poll every 15 min) | Upsert changed items. Recompute IDF and all vectors if > 2% of items changed, else only the changed vectors | < 1 s |
| User data change | Upsert state, recompute w_ui and P_u/N_u, invalidate `recs_cache` | ms |
| Feed request | Serve cache; if stale (> 6 h, or inputs changed), regenerate | ~10-50 ms per user |
| Nightly | Bulk-mark detection, snooze expiry, edge cache refresh (TMDB ≤ 6 months), embeddings for new items (V2) | background |

### 8.5 Complexity at ~5k items

- Sparse vectors: ~50 non-zeros per item, so ~250k (item, feature) rows. SQLite handles that trivially.
- Profile build: Σ over ≤ 2k watched items × 50 = 100k multiply-adds, **< 1 ms**.
- Scoring all candidates: 5k × 50 lookups into a dense Float32Array profile, **~1-3 ms**.
- "Because you watched": 5 seeds × 5k sparse dots, **~5 ms**. No need to precompute all pairs. If you want an `item_edges` 'content' cache, the 12.5M pairs take seconds via an inverted index, nightly.
- MMR: 20 picks × 200 candidates, **< 1 ms**.
- Embeddings (V2): 5k × 384 brute force, **~1-3 ms** per query vector; 7.7 MB of RAM.
- **The whole feed for one user is well under 100 ms.** Precompute only to keep the UI instant.

### 8.6 Candidate libraries

**Org policy: none of these has been installed or cloned. Every one needs a security scan before use.** Data is from the npm registry and GitHub API, 2026-12-14.

| Need | Candidate | Version / status | Dependencies and footprint | Notes |
|---|---|---|---|---|
| SQLite | **`node:sqlite`** (built-in) | Stability "1.2 Release candidate" since Node 25.7, so usable on Node 26 LTS ([docs](https://nodejs.org/api/sqlite.html)) | **zero** | Preferred: no native npm addon. Extension loading is off by default. *(Part of the Node runtime; scan per policy if it applies to runtimes.)* |
| SQLite (fallback) | `better-sqlite3` | 13.2.0, 2026-11-14, MIT, active | 1 dep (`node-addon-api`), native addon, 27.8 MB unpacked | Mature, synchronous, fast. **Needs scan.** |
| TF-IDF, cosine, MMR | **hand-rolled** (~200 lines) | n/a | none | Recommended. `natural` (8.2.6) pulls 14 deps including `pg`, `redis`, `mongoose`, so avoid it. `wink-nlp` (2.4.0, 0 deps) isn't needed. |
| Vector math | hand-rolled `Float32Array` | n/a | none | `ml-distance` and `ml-matrix` are unnecessary. |
| Embeddings (bundled) | `@huggingface/transformers` | 4.3.2, 2026-10-27, Apache-2.0, very active | `onnxruntime-node` (**307 MB unpacked, `postinstall` downloads binaries**, deps `adm-zip`, `global-agent`), `onnxruntime-web`, `sharp`, tokenizers, jinja | Heaviest supply-chain surface in the plan. **Needs scan**, plus a review of the postinstall script and the network fetch of model files (pin model revisions and hashes; pre-bake models into the image). |
| Embeddings (lighter) | `onnxruntime-node` + tokenizer | 1.31.1, 2026-10-26 | same native binary | **Needs scan.** |
| Embeddings (alt.) | `fastembed` | 3.0.0, 2026-09-24 | `onnxruntime-node`, `@anush008/tokenizers`, `@huggingface/hub`, `progress` | **Needs scan.** |
| Embeddings / LLM via Ollama | plain `fetch` (or the `ollama` npm package 0.6.4, 1 dep) | Ollama itself is very active ([repo](https://github.com/ollama/ollama)) | none if using `fetch` | Recommended for V2 and V3. Ollama runs out of process, provided by the user. |
| Vector index | `sqlite-vec` | npm 0.1.9 (2026-03), repo last pushed 2026-05, pre-1.0 | platform-specific optional binary packages | **Not needed** at this scale. **Needs scan** if adopted. |
| ANN | `hnswlib-node` / `usearch` | hnswlib-node 3.0.0 is **stale** (2024-03); usearch 2.26.5 is active (native, `node-gyp-build`) | native | **Not needed.** |

---

## 9. Phased recommendation

### V1: simple, explainable, zero external services

1. Sync from Jellyfin into the SQLite mirror. Use our own history snapshots so signals survive deletions, and detect bulk-marked items.
2. Build TF-IDF block vectors (genres, tags/keywords, director, writer, top actors, studio, decade, rating, box-set) with the ω weights above.
3. Compute signed interaction weights (completion, rewatch, favorite, rating, abandonment, pilot-drop, recency) and derive P_u and N_u.
4. Build the rows: Continue watching, Next up, Top picks, Because you watched X (×2-3), Continue the saga, New episodes, More from director / Starring, Recently added for you, Tag rows, Hidden gems, Something different, Short on time.
5. Rank with the blend (content, quality, freshness, fatigue, seeded jitter), then MMR and the page-level dedupe rule.
6. Add a reason string on every card and "Why this?".
7. Collect feedback (not interested, snooze, seen, hide series) and an impressions log.
8. Onboarding picker for cold start; favorites count immediately.
9. `npm run eval` (prequential replay versus the Jellyfin baselines) and a `/debug/recs` page.
10. The only dependency is SQLite (prefer `node:sqlite`). No API keys.

### V2: more signal (each part gated by eval)

1. **External co-watch edges.** Priority order: (a) Jellyfin 12 `/Similar` for seed movies, which needs no key; (b) Trakt `/related` with a user-supplied client ID, the most permissive terms; (c) TMDB `/recommendations` with a user-supplied key, ≤ 6-month cache, attribution. Use them only for seeds, intersect with the library, and add an `external` term (0.10) plus "Fans of X also liked" reasons.
2. **Embeddings channel.** `Embedder` interface with Ollama first (no image bloat), and an optional "bundled" image variant with bge-small (English) or multilingual-e5-small (non-English). Embed `title. tagline. genres. overview`, blend at 0.3 with TF-IDF, and add a semantic search box. **Resolve the TMDB ML/AI question first.**
3. Multi-centroid profiles for broad tastes and shared accounts, plus genre calibration.
4. Optional Trakt OAuth history import for cold start.
5. Team-draft interleaving to compare ranker variants.

### V3 (optional): LLM-assisted "mood" queries

- Free text such as "something light and funny, under 100 min, not animated" goes to a local LLM via Ollama with a **JSON-schema structured output** ([structured outputs](https://docs.ollama.com/capabilities/structured-outputs)): `{genres_in, genres_out, tags_in, max_runtime, era, tone, similar_to_titles}`.
- That becomes hard filters, plus a query embedding of the text, plus the user profile. Hybrid retrieval over **owned items only**. The LLM may then re-rank the top 30 candidates **by ID** and write one-line pitches.
- **Guardrails:** the model only sees candidate IDs and titles, its output is validated against the ID set, and the app falls back to the non-LLM ranking on timeout.
- Small local models (3-8B) are enough for parsing and need ≥ 8 GB RAM, so keep this opt-in.
- Same TMDB ML/AI licensing caveat as V2 embeddings.

---

## Open questions (decisions for the product owner)

1. **TMDB terms vs ML/AI features.** TMDB bans use "in connection with … an ML or AI based Application", and its commercial examples cover LLM "query-response systems". Jellyfin's overviews and tags are mostly TMDB content. Do we (a) accept the risk for a free, self-hosted, non-commercial tool, (b) limit embeddings and LLM to non-TMDB text, (c) ask TMDB, or (d) skip V2 embeddings and V3? (Not legal advice; worth a quick legal read.)
2. **API keys:** require each install to bring its own TMDB key and Trakt client ID (the clean licence posture; note Trakt deletes apps unused for 30 days), or try to ship project-level credentials?
3. **Non-English metadata support:** if yes, the default embedding model is multilingual-e5-small (118 MB) instead of MiniLM or bge-small (23-34 MB).
4. **Image size vs features:** bundle ONNX embeddings (+~300 MB `onnxruntime-node` plus the model) in the default image, ship a separate `-ml` tag, or support Ollama only?
5. **Household privacy:** may one member's watches influence or appear in another's feed ("Popular in your household", cold-start from the household)? Default off?
6. **Write-back to Jellyfin:** should "Seen it" mark the item played in Jellyfin, and should dislikes set `Likes=false`? Or keep everything inside the app?
7. **Shared accounts:** is "one Jellyfin login used by several people" a target scenario? If so, multi-centroid profiles move from V2 to V1.
8. **Minimum Jellyfin version:** 10.11 or 12.x? This only changes whether `/Similar` is worth calling.
9. **Runtime:** target Node 26 LTS with `node:sqlite` (zero native npm deps), or Node 24 with `better-sqlite3`?
10. **Exploration appetite:** how much of Top picks may be exploratory? Proposed 2 of 20 slots plus one "Something different" row.
11. **Ranking of rows:** fixed editorial order or fully score-driven? Proposed: first three pinned, the rest score-driven.
