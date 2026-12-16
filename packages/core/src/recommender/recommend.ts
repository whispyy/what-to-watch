import type { LibraryItem, PersonRef } from '../library/types.ts'
import { daysSince, interactionFor, isCandidate, movieProgress } from './interactions.ts'
import { gumbel, hashString, seededRandom } from './random.ts'
import {
  addScaledDense,
  buildFeatureSpace,
  type DenseVector,
  dot,
  dotDense,
  EMPTY_VECTOR,
  type FeatureSpace,
  hasFeature,
  normalizeDense,
  type SparseVector,
} from './vectors.ts'

/**
 * Recommender: content-based and explainable (D24, docs/research/recommender.md §2 and §5), plus two optional
 * signals for sparse histories (Phase 4): titles picked at onboarding (D61) and "fans also liked" edges from Trakt,
 * restricted to owned titles (D58). Pure function of its input: runs in the browser over the cached library (D32).
 */

export type Reason =
  | { kind: 'because'; title: string }
  | { kind: 'director'; name: string; title: string }
  | { kind: 'actor'; name: string; title: string }
  | { kind: 'feature'; label: string; title: string }
  | { kind: 'fresh' }
  | { kind: 'quality' }
  | { kind: 'continue' }
  /** Trakt: people who liked {title} also liked this. */
  | { kind: 'fans'; title: string }

export interface Recommendation {
  itemId: string
  score: number
  reason: Reason
}

export type Row =
  | { id: string; kind: 'continue'; items: Recommendation[] }
  | { id: string; kind: 'top'; items: Recommendation[] }
  | { id: string; kind: 'because'; title: string; items: Recommendation[] }
  | { id: string; kind: 'director'; name: string; items: Recommendation[] }
  | { id: string; kind: 'recent'; items: Recommendation[] }
  | { id: string; kind: 'short'; items: Recommendation[] }
  | { id: string; kind: 'top-rated'; items: Recommendation[] }

export interface RecommendInput {
  items: readonly LibraryItem[]
  dismissed: readonly string[]
  /** Seeds the daily jitter so each user gets a stable order for the day. */
  userId: string
  now?: number
  /** Titles the user enjoyed outside Jellyfin (onboarding picks): positive signals, never recommended. */
  liked?: readonly string[]
  /** Owned titles related to a seed title by people's co-watching (Trakt), best first. Keyed by seed id. */
  related?: ReadonlyMap<string, readonly string[]>
}

export interface RecommendOutput {
  /** "For you": ranked, diversified unwatched titles for the vertical feed. */
  feed: Recommendation[]
  rows: Row[]
  /** Number of titles with a positive signal (drives the cold-start ramp; useful for UI hints). */
  positiveCount: number
  /** Every candidate id by blended score, before diversification (used by the evaluation and moods). */
  ranking: string[]
  /** The best candidates by blended score, with reasons (moods and other views pick from it). */
  pool: Recommendation[]
}

export const TUNING = {
  negativeGamma: 0.35,
  negativePenalty: 0.3,
  topRowSize: 10,
  /** A person reason wins if its contribution is at least this share of the strongest feature's. */
  personReasonShare: 0.5,
  weights: { content: 0.6, quality: 0.15, fresh: 0.1, external: 0.15 },
  /** Onboarding pick: like a completed title watched today. */
  likedWeight: 1,
  /** "Fans of X also liked" wins the explanation when the edge score is at least this share of the best one. */
  fansReasonShare: 0.35,
  /** Seeds whose Trakt related titles are fetched. */
  relatedSeeds: 12,
  poolSize: 300,
  jitter: 0.03,
  freshHalfLifeDays: 21,
  coldStartFullAt: 5,
  mmrLambdaFeed: 0.7,
  mmrLambdaRow: 0.85,
  feedSize: 40,
  rowSize: 12,
  minRowSize: 4,
  becauseSeeds: 3,
  becauseMinSimilarity: 0.15,
  shortMaxMinutes: 100,
  recentDays: 30,
  maxRowsPerItem: 2,
} as const

interface Scored {
  item: LibraryItem
  vector: SparseVector
  content: number
  /** Normalized "fans also liked" score, 0 → 1. */
  external: number
  score: number
}

interface ProfileEntry {
  item: LibraryItem
  weight: number
}

export function recommend(input: RecommendInput): RecommendOutput {
  const now = input.now ?? Date.now()
  const dismissed = new Set(input.dismissed)
  const space = buildFeatureSpace(input.items)
  const day = new Date(now).toISOString().slice(0, 10)
  const random = seededRandom(hashString(`${input.userId}:${day}`))

  const liked = new Set(input.liked ?? [])

  // ---- profiles ------------------------------------------------------------------------------
  const positive: DenseVector = new Float64Array(space.size)
  const negative: DenseVector = new Float64Array(space.size)
  const positives: ProfileEntry[] = []
  const continueWatching: LibraryItem[] = []
  for (const item of input.items) {
    const vector = space.vectors.get(item.id)
    const { weight, state } = signalFor(item, now, dismissed, liked)
    if (state === 'in-progress' && !dismissed.has(item.id)) continueWatching.push(item)
    if (!vector || !weight) continue
    if (weight > 0) {
      addScaledDense(positive, vector, weight)
      positives.push({ item, weight })
    } else {
      addScaledDense(negative, vector, -weight)
    }
  }
  const P = normalizeDense(positive)
  const N = normalizeDense(negative)
  const personalShare = Math.min(1, positives.length / TUNING.coldStartFullAt)

  // ---- "fans also liked" (Trakt edges, owned titles only) ---------------------------------------
  // Only seeds that are positives *now* count, so the replay evaluation can't see the future.
  const external = new Map<string, number>()
  const fansOf = new Map<string, { title: string; value: number }>()
  if (input.related && input.related.size > 0) {
    const seedWeight = new Map(positives.map((p) => [p.item.id, p]))
    let maxWeight = 0
    for (const p of positives) maxWeight = Math.max(maxWeight, p.weight)
    for (const [seedId, relatedIds] of input.related) {
      const seed = seedWeight.get(seedId)
      if (!seed || maxWeight <= 0) continue
      relatedIds.forEach((id, rank) => {
        const value = seed.weight / maxWeight / (1 + rank / 4)
        external.set(id, (external.get(id) ?? 0) + value)
        if (value > (fansOf.get(id)?.value ?? 0)) fansOf.set(id, { title: seed.item.title, value })
      })
    }
  }
  let maxExternal = 0
  for (const value of external.values()) maxExternal = Math.max(maxExternal, value)

  // ---- candidates & blended score -------------------------------------------------------------
  const candidates: Scored[] = []
  for (const item of input.items) {
    if (dismissed.has(item.id) || liked.has(item.id) || !isCandidate(item)) continue
    const vector = space.vectors.get(item.id) ?? EMPTY_VECTOR
    candidates.push({
      item,
      vector,
      content: dotDense(P, vector) - TUNING.negativeGamma * dotDense(N, vector),
      external: maxExternal > 0 ? (external.get(item.id) ?? 0) / maxExternal : 0,
      score: 0,
    })
  }
  const contentPct = percentileByKind(candidates)
  for (const candidate of candidates) {
    const quality = qualityOf(candidate.item)
    const fresh = freshness(candidate.item, now)
    const personal =
      TUNING.weights.content * (contentPct.get(candidate.item.id) ?? 0) +
      TUNING.weights.quality * quality +
      TUNING.weights.fresh * fresh
    const fallback = 0.6 * quality + 0.25 * fresh
    // Percentiles keep rank but lose magnitude: penalise "looks like what you dislike" explicitly,
    // so the diversity pass cannot promote it (recommender §5.4: no negative-profile hits).
    const dislike = TUNING.negativePenalty * Math.max(0, dotDense(N, candidate.vector))
    // Co-watch edges are high precision even from one or two seeds: outside the cold-start ramp.
    candidate.score =
      personalShare * (personal - dislike) +
      (1 - personalShare) * fallback +
      TUNING.weights.external * candidate.external +
      gumbel(random, TUNING.jitter)
  }
  candidates.sort((a, b) => b.score - a.score)

  const explain = (candidate: Scored): Reason => {
    const fans = fansOf.get(candidate.item.id)
    if (fans && candidate.external >= TUNING.fansReasonShare)
      return { kind: 'fans', title: fans.title }
    return explainCandidate(candidate, P, positives, space, personalShare, now)
  }
  const toRec = (candidate: Scored, reason?: Reason): Recommendation => ({
    itemId: candidate.item.id,
    score: round(candidate.score),
    reason: reason ?? explain(candidate),
  })

  // ---- feed ---------------------------------------------------------------------------------------
  const feed = mmr(candidates.slice(0, 200), TUNING.feedSize, TUNING.mmrLambdaFeed).map((c) =>
    toRec(c),
  )

  // ---- rows ---------------------------------------------------------------------------------------
  // An item appears in at most `maxRowsPerItem` rows. Usage is committed only when a row is kept.
  const usage = new Map<string, number>()
  const take = (list: Scored[], size: number, reason?: (c: Scored) => Reason): Recommendation[] => {
    const out: Recommendation[] = []
    for (const candidate of list) {
      if (out.length >= size) break
      if ((usage.get(candidate.item.id) ?? 0) >= TUNING.maxRowsPerItem) continue
      out.push(toRec(candidate, reason?.(candidate)))
    }
    return out
  }
  const rows: Row[] = []
  const pushRow = (row: Row, minSize: number = TUNING.minRowSize) => {
    if (row.items.length < minSize) return
    for (const rec of row.items) usage.set(rec.itemId, (usage.get(rec.itemId) ?? 0) + 1)
    rows.push(row)
  }

  const continueItems = continueWatching
    .sort(
      (a, b) => Date.parse(b.userData.lastPlayed ?? '0') - Date.parse(a.userData.lastPlayed ?? '0'),
    )
    .slice(0, TUNING.rowSize)
    .map((item) => ({ itemId: item.id, score: 1, reason: { kind: 'continue' } as const }))
  if (continueItems.length > 0)
    rows.push({ id: 'continue', kind: 'continue', items: continueItems })

  pushRow({
    id: 'top',
    kind: 'top',
    items: take(
      feed.map((r) => byId(candidates, r.itemId)),
      TUNING.topRowSize,
    ),
  })

  // High-precision rows first (recommender §5.1), so they get first claim on shared titles.
  const director = topDirector(positives)
  if (director) {
    const items = take(
      candidates.filter((c) =>
        c.item.people.some((p) => p.role === 'director' && p.id === director.person.id),
      ),
      TUNING.rowSize,
      () => ({ kind: 'director', name: director.person.name, title: director.likeTitle }),
    )
    pushRow(
      { id: `director:${director.person.id}`, kind: 'director', name: director.person.name, items },
      3,
    )
  }

  for (const seed of becauseSeeds(positives, now)) {
    const seedVector = space.vectors.get(seed.id)
    if (!seedVector) continue
    // Content similarity, plus the seed's own "fans also liked" titles even when they share little metadata.
    const edgeRank = new Map((input.related?.get(seed.id) ?? []).map((id, rank) => [id, rank]))
    const related = candidates
      .map((c) => {
        const similarity = dot(seedVector, c.vector)
        const rank = edgeRank.get(c.item.id)
        const edge = rank === undefined ? 0 : 0.35 / (1 + rank / 4)
        return { ...c, similarity, score: similarity * (0.8 + 0.2 * qualityOf(c.item)) + edge }
      })
      .filter((c) => c.similarity >= TUNING.becauseMinSimilarity || edgeRank.has(c.item.id))
      .sort((a, b) => b.score - a.score)
    const items = take(mmr(related, TUNING.rowSize, TUNING.mmrLambdaRow), TUNING.rowSize, () => ({
      kind: 'because',
      title: seed.title,
    }))
    pushRow({ id: `because:${seed.id}`, kind: 'because', title: seed.title, items })
  }

  pushRow({
    id: 'recent',
    kind: 'recent',
    items: take(
      candidates.filter(
        (c) => (daysSince(c.item.dateAdded, now) ?? Number.POSITIVE_INFINITY) <= TUNING.recentDays,
      ),
      TUNING.rowSize,
      () => ({ kind: 'fresh' }),
    ),
  })

  pushRow({
    id: 'short',
    kind: 'short',
    items: take(
      candidates.filter(
        (c) =>
          c.item.kind === 'movie' &&
          (c.item.runtimeMinutes ?? Number.POSITIVE_INFINITY) <= TUNING.shortMaxMinutes,
      ),
      TUNING.rowSize,
    ),
  })

  pushRow({
    id: 'top-rated',
    kind: 'top-rated',
    items: take(
      candidates
        .filter((c) => c.item.communityRating !== undefined || c.item.criticRating !== undefined)
        .sort((a, b) => qualityOf(b.item) - qualityOf(a.item)),
      TUNING.rowSize,
      () => ({ kind: 'quality' }),
    ),
  })

  return {
    feed,
    rows,
    positiveCount: positives.length,
    ranking: candidates.map((c) => c.item.id),
    pool: candidates.slice(0, TUNING.poolSize).map((c) => toRec(c)),
  }
}

/** Watch-state signal, with onboarding picks counted as a completed title (they were seen elsewhere). */
function signalFor(
  item: LibraryItem,
  now: number,
  dismissed: ReadonlySet<string>,
  liked: ReadonlySet<string>,
): { weight: number | null; state: string } {
  const interaction = interactionFor(item, now, dismissed.has(item.id))
  if (liked.has(item.id) && !dismissed.has(item.id) && !((interaction.weight ?? 0) > 0)) {
    return { weight: TUNING.likedWeight, state: 'completed' }
  }
  return interaction
}

/**
 * The titles whose "fans also liked" lists are worth fetching: the strongest, most recent positives that carry an
 * IMDb or TMDB id. Same signal as the recommender, so the web app and the ranking agree on the seeds.
 */
export function relatedSeedIds(
  input: Pick<RecommendInput, 'items' | 'dismissed' | 'liked' | 'now'>,
  limit: number = TUNING.relatedSeeds,
): string[] {
  const now = input.now ?? Date.now()
  const dismissed = new Set(input.dismissed)
  const liked = new Set(input.liked ?? [])
  const scored: Array<{ id: string; value: number }> = []
  for (const item of input.items) {
    if (!item.providerIds.imdb && !item.providerIds.tmdb) continue
    const { weight } = signalFor(item, now, dismissed, liked)
    if (!weight || weight <= 0) continue
    const recent = liked.has(item.id)
      ? 1
      : 1 / (1 + (daysSince(item.userData.lastPlayed, now) ?? 365) / 60)
    scored.push({ id: item.id, value: weight * recent })
  }
  return scored
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map((entry) => entry.id)
}

// ---- helpers ------------------------------------------------------------------------------------

/** Below this many unwatched titles of a kind, its own percentile is meaningless (2 series → one gets 100%). */
const MIN_KIND_POOL = 10

/**
 * Percentile of the content score. Ranked within each media kind when both pools are large enough (series vectors
 * are denser than movies', recommender §5.6), otherwise across all candidates together.
 */
function percentileByKind(candidates: Scored[]): Map<string, number> {
  const out = new Map<string, number>()
  const rank = (group: Scored[]) => {
    const sorted = [...group].sort((a, b) => a.content - b.content)
    const last = sorted.length - 1
    // Ties share their average rank: titles with nothing in common with the profile (often many, all at 0)
    // must not get arbitrary, sometimes high, percentiles from their array position.
    let start = 0
    while (start < sorted.length) {
      let end = start
      while (
        end + 1 < sorted.length &&
        Math.abs((sorted[end + 1] as Scored).content - (sorted[start] as Scored).content) < 1e-9
      ) {
        end++
      }
      const percentile = last > 0 ? (start + end) / 2 / last : 0.5
      for (let i = start; i <= end; i++) out.set((sorted[i] as Scored).item.id, percentile)
      start = end + 1
    }
  }
  const movies = candidates.filter((c) => c.item.kind === 'movie')
  const series = candidates.filter((c) => c.item.kind === 'series')
  if (movies.length < MIN_KIND_POOL || series.length < MIN_KIND_POOL) {
    rank(candidates)
  } else {
    rank(movies)
    rank(series)
  }
  return out
}

export function qualityOf(item: LibraryItem): number {
  const values: number[] = []
  if (item.communityRating !== undefined) values.push(item.communityRating / 10)
  if (item.criticRating !== undefined) values.push(item.criticRating / 100)
  if (values.length === 0) return 0.5
  return Math.min(1, Math.max(0, values.reduce((a, b) => a + b, 0) / values.length))
}

function freshness(item: LibraryItem, now: number): number {
  const age = daysSince(item.dateAdded, now)
  return age === undefined ? 0 : Math.exp(-age / TUNING.freshHalfLifeDays)
}

const MMR_POOL = 200

/**
 * Maximal Marginal Relevance over the top of an already-sorted list.
 * Each candidate's max similarity to the picked set is updated incrementally (one dot per candidate per round).
 */
function mmr(list: Scored[], size: number, lambda: number): Scored[] {
  const pool = list.slice(0, MMR_POOL)
  const picked: Scored[] = []
  if (pool.length === 0) return picked
  let max = Number.NEGATIVE_INFINITY
  let min = Number.POSITIVE_INFINITY
  for (const c of pool) {
    max = Math.max(max, c.score)
    min = Math.min(min, c.score)
  }
  const relevance = pool.map((c) => (max === min ? 1 : (c.score - min) / (max - min)))
  const redundancy = new Float64Array(pool.length)
  const taken = new Uint8Array(pool.length)
  while (picked.length < Math.min(size, pool.length)) {
    let bestIndex = -1
    let bestValue = Number.NEGATIVE_INFINITY
    for (let i = 0; i < pool.length; i++) {
      if (taken[i]) continue
      const value = lambda * (relevance[i] as number) - (1 - lambda) * (redundancy[i] as number)
      if (value > bestValue) {
        bestValue = value
        bestIndex = i
      }
    }
    const choice = pool[bestIndex] as Scored
    taken[bestIndex] = 1
    picked.push(choice)
    for (let i = 0; i < pool.length; i++) {
      if (!taken[i])
        redundancy[i] = Math.max(
          redundancy[i] as number,
          dot((pool[i] as Scored).vector, choice.vector),
        )
    }
  }
  return picked
}

function explainCandidate(
  candidate: Scored,
  P: DenseVector,
  positives: ProfileEntry[],
  space: FeatureSpace,
  personalShare: number,
  now: number,
): Reason {
  if (personalShare > 0) {
    // Feature with the largest contribution to P·v (preferring a director/actor when it is close: more specific,
    // more convincing), then the most-liked watched title carrying it.
    let bestKey: number | null = null
    let bestContribution = 0
    let bestPersonKey: number | null = null
    let bestPersonContribution = 0
    const { idx, val } = candidate.vector
    for (let k = 0; k < idx.length; k++) {
      const key = idx[k] as number
      const block = space.features[key]?.block
      // Era and audience rating help the score but make poor explanations ("because you watched X" for a
      // title that only shares the decade).
      if (block === 'decade' || block === 'rating') continue
      const contribution = (P[key] as number) * (val[k] as number)
      if (contribution > bestContribution) {
        bestContribution = contribution
        bestKey = key
      }
      if ((block === 'director' || block === 'actor') && contribution > bestPersonContribution) {
        bestPersonContribution = contribution
        bestPersonKey = key
      }
    }
    if (
      bestPersonKey !== null &&
      bestPersonContribution >= TUNING.personReasonShare * bestContribution
    ) {
      bestKey = bestPersonKey
      bestContribution = bestPersonContribution
    }
    const info = bestKey !== null ? space.features[bestKey] : undefined
    if (bestKey !== null && info && bestContribution > 0.01) {
      const like = positives
        .filter((p) => hasFeature(space.vectors.get(p.item.id) ?? EMPTY_VECTOR, bestKey))
        .sort((a, b) => b.weight - a.weight)[0]?.item
      if (like) {
        if (info.block === 'director')
          return { kind: 'director', name: info.label, title: like.title }
        if (info.block === 'actor') return { kind: 'actor', name: info.label, title: like.title }
        if (info.block === 'genre' || info.block === 'tag' || info.block === 'studio')
          return { kind: 'feature', label: info.label, title: like.title }
        return { kind: 'because', title: like.title } // writer
      }
    }
  }
  return (daysSince(candidate.item.dateAdded, now) ?? Number.POSITIVE_INFINITY) <= 14
    ? { kind: 'fresh' }
    : { kind: 'quality' }
}

/** Seeds for "Because you watched": the strongest recent positives, completed titles only. */
function becauseSeeds(positives: ProfileEntry[], now: number): LibraryItem[] {
  return positives
    .filter(
      (p) =>
        p.item.userData.played ||
        (p.item.kind === 'movie' && movieProgress(p.item) >= 85) ||
        p.item.userData.favorite,
    )
    .sort((a, b) => {
      const recentA = 1 / (1 + (daysSince(a.item.userData.lastPlayed, now) ?? 365) / 30)
      const recentB = 1 / (1 + (daysSince(b.item.userData.lastPlayed, now) ?? 365) / 30)
      return b.weight * recentB - a.weight * recentA
    })
    .slice(0, TUNING.becauseSeeds)
    .map((p) => p.item)
}

/** Director with the most affinity: Σweight ≥ 1.5 over at least 2 watched titles. */
function topDirector(positives: ProfileEntry[]): { person: PersonRef; likeTitle: string } | null {
  const totals = new Map<
    string,
    { person: PersonRef; weight: number; count: number; likeTitle: string; likeWeight: number }
  >()
  for (const { item, weight } of positives) {
    for (const person of item.people) {
      if (person.role !== 'director') continue
      const entry = totals.get(person.id) ?? {
        person,
        weight: 0,
        count: 0,
        likeTitle: item.title,
        likeWeight: 0,
      }
      entry.weight += weight
      entry.count += 1
      if (weight > entry.likeWeight) {
        entry.likeWeight = weight
        entry.likeTitle = item.title
      }
      totals.set(person.id, entry)
    }
  }
  const best = [...totals.values()]
    .filter((e) => e.weight >= 1.5 && e.count >= 2)
    .sort((a, b) => b.weight - a.weight)[0]
  return best ? { person: best.person, likeTitle: best.likeTitle } : null
}

function byId(list: Scored[], id: string): Scored {
  const found = list.find((c) => c.item.id === id)
  if (!found) throw new Error(`Unknown candidate ${id}`)
  return found
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000
}
