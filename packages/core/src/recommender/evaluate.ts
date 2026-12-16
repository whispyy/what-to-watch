import type { LibraryItem } from '../library/types.ts'
import { daysSince, interactionFor } from './interactions.ts'
import { qualityOf, recommend } from './recommend.ts'

/**
 * On-device replay evaluation (recommender research §7), private by construction: it runs in the browser on the
 * user's own history. For each of the user's most recent watches, rewind to the moment just before: that title
 * and everything watched later become "unwatched" again. Then check whether the recommender would have ranked
 * that title in its top K. Two baselines put the number in context: random picks and "highest rated first".
 */

export interface EvaluationResult {
  /** Watches replayed. */
  cases: number
  k: number
  /** Share of replayed watches found in the top K. */
  hitRate: number
  /** Mean reciprocal rank (1 = always first). */
  mrr: number
  /** Expected hit rate of K random picks among the same candidates. */
  randomHitRate: number
  /** Hit rate when ranking candidates by community/critic rating only. */
  qualityHitRate: number
}

export interface EvaluateOptions {
  k?: number
  /** How many recent watches to replay. */
  maxCases?: number
  /** Onboarding picks and "fans also liked" edges, as the live recommender gets them. */
  liked?: readonly string[]
  related?: ReadonlyMap<string, readonly string[]>
}

const DAY_MS = 86_400_000

function unwatched(item: LibraryItem): LibraryItem {
  return { ...item, userData: { played: false, playCount: 0, favorite: item.userData.favorite } }
}

export function evaluateRecommender(
  items: readonly LibraryItem[],
  userId: string,
  options: EvaluateOptions = {},
): EvaluationResult | null {
  const k = options.k ?? 20
  const maxCases = options.maxCases ?? 10
  const now = Date.now()

  // Most recent clear positives: completed titles with a known date.
  const watched = items
    .filter((item) => {
      if (!item.userData.lastPlayed) return false
      const { weight, state } = interactionFor(item, now, false)
      return (weight ?? 0) > 0 && state === 'completed'
    })
    .sort(
      (a, b) => Date.parse(b.userData.lastPlayed ?? '0') - Date.parse(a.userData.lastPlayed ?? '0'),
    )
    .slice(0, maxCases)
  if (watched.length === 0) return null

  let hits = 0
  let reciprocal = 0
  let randomHits = 0
  let qualityHits = 0

  for (const target of watched) {
    const watchedAt = Date.parse(target.userData.lastPlayed as string)
    // Rewind: the target and anything watched at the same time or later had not been watched yet.
    const past = items.map((item) => {
      const played = item.userData.lastPlayed ? Date.parse(item.userData.lastPlayed) : Number.NaN
      return item.id === target.id || played >= watchedAt ? unwatched(item) : item
    })
    // Titles added after the watch didn't exist yet.
    const existing = past.filter((item) => {
      const age = daysSince(item.dateAdded, watchedAt)
      return age === undefined || age > 0 || item.id === target.id
    })
    const { ranking } = recommend({
      items: existing,
      dismissed: [],
      userId,
      now: watchedAt - DAY_MS,
      liked: options.liked,
      related: options.related,
    })
    const rank = ranking.indexOf(target.id)
    if (rank >= 0) {
      if (rank < k) hits++
      reciprocal += 1 / (rank + 1)
    }
    randomHits += ranking.length > 0 ? Math.min(1, k / ranking.length) : 0
    const byQuality = existing
      .filter((item) => ranking.includes(item.id))
      .sort((a, b) => qualityOf(b) - qualityOf(a))
      .map((item) => item.id)
    if (byQuality.slice(0, k).includes(target.id)) qualityHits++
  }

  const cases = watched.length
  return {
    cases,
    k,
    hitRate: hits / cases,
    mrr: reciprocal / cases,
    randomHitRate: randomHits / cases,
    qualityHitRate: qualityHits / cases,
  }
}
