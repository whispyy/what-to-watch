import type { LibraryItem } from '../library/types.ts'

/**
 * Turns Jellyfin watch state into a signed interaction weight (docs/research/recommender.md §2.3).
 * Positive = liked/engaged, negative = abandoned or dismissed, null = no signal.
 */

const DAY_MS = 86_400_000

export type WatchState =
  | 'unwatched'
  | 'in-progress' // shown in Continue watching, never recommended
  | 'completed'
  | 'abandoned'

export interface Interaction {
  weight: number | null
  state: WatchState
}

export function daysSince(iso: string | undefined, now: number): number | undefined {
  if (!iso) return undefined
  const time = Date.parse(iso)
  return Number.isNaN(time) ? undefined : Math.max(0, (now - time) / DAY_MS)
}

/** 6-month half-life with a floor, so old favourites keep counting. */
export function recency(ageDays: number, favorite: boolean): number {
  const value = 0.25 + 0.75 * 2 ** (-ageDays / 180)
  return favorite ? Math.max(0.6, value) : value
}

export function movieProgress(item: LibraryItem): number {
  const { positionMinutes, playedPercentage } = item.userData
  if (typeof playedPercentage === 'number' && playedPercentage > 0) return playedPercentage
  if (positionMinutes && item.runtimeMinutes) return (100 * positionMinutes) / item.runtimeMinutes
  return 0
}

export function interactionFor(item: LibraryItem, now: number, dismissed: boolean): Interaction {
  const user = item.userData
  const age = daysSince(user.lastPlayed, now)
  let base: number | null
  let state: WatchState

  if (item.kind === 'movie') {
    const progress = user.played ? 100 : movieProgress(item)
    const stale = age === undefined || age > 21
    if (user.played || progress >= 85) {
      state = 'completed'
      base = 1 + 0.3 * Math.min(Math.max(user.playCount - 1, 0), 3)
    } else if (progress >= 10) {
      state = stale ? (progress >= 70 ? 'completed' : 'abandoned') : 'in-progress'
      base = !stale ? 0.3 : progress >= 70 ? 0 : -0.5
    } else if ((user.positionMinutes ?? 0) > 3 && stale) {
      state = 'abandoned'
      base = -0.2
    } else {
      state = 'unwatched'
      base = null
    }
  } else {
    const fraction = user.played ? 1 : (user.playedPercentage ?? 0) / 100
    const episodes = item.episodeCount ? Math.round(item.episodeCount * fraction) : undefined
    if (fraction >= 0.9) {
      state = 'completed'
      base = 1.5
    } else if (fraction > 0) {
      const engaged = (episodes ?? 0) >= 3 || fraction >= 0.3
      if (engaged) {
        state = 'in-progress'
        base = age === undefined || age > 90 ? 0.6 : age > 60 ? 0.8 : 1.0
      } else if (age !== undefined && age <= 30) {
        state = 'in-progress'
        base = 0.3
      } else {
        state = 'abandoned' // pilot dropped
        base = -0.4
      }
    } else {
      state = 'unwatched'
      base = null
    }
  }

  // Explicit signals override or amplify the implicit ones.
  if (user.favorite) base = Math.max(base ?? 0, 0) === 0 ? 2 : (base ?? 1) * 2
  if (typeof user.rating === 'number') {
    if (user.rating >= 7) base = (base ?? 1) * (1 + (user.rating - 7) / 6)
    else if (user.rating < 4) base = -0.7
  }
  if (user.likes === false || dismissed) base = Math.min(base ?? 0, -0.7)

  if (base === null || base === 0) return { weight: base, state }
  // Bulk-marked "played" without a date: treat as a year old.
  const effectiveAge = age ?? (user.played ? 365 : 0)
  return { weight: base * recency(effectiveAge, user.favorite), state }
}

/** Recommendable = nothing meaningful watched yet. Partially watched titles go to Continue watching instead. */
export function isCandidate(item: LibraryItem): boolean {
  if (item.userData.played) return false
  if (item.kind === 'movie') return movieProgress(item) < 10
  return (item.userData.playedPercentage ?? 0) === 0
}
