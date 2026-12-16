import type { LibraryItem } from '../library/types.ts'
import { isCandidate } from './interactions.ts'
import { recommend } from './recommend.ts'

/**
 * Movie night (D60): one list for several household members. Each member's own recommender ranks the titles, then
 * the group score mixes the average with the least happy member ("least misery"), so one person's favourite can't
 * win if another would hate it. Titles someone already saw are allowed but pushed down; anyone's "not interested"
 * removes a title.
 */

export interface GroupMember {
  userId: string
  name: string
  /** The library as this member sees it (their own watch state). */
  items: readonly LibraryItem[]
  dismissed: readonly string[]
  liked?: readonly string[]
}

export interface GroupPick {
  itemId: string
  score: number
  /** Per member: how high the title ranks for them (0 → 1), or null when they already watched it. */
  members: Array<{ userId: string; match: number | null }>
}

export const GROUP_TUNING = {
  mean: 0.6,
  leastMisery: 0.4,
  seenPenalty: 0.15,
  seenNeutral: 0.5,
} as const

export function recommendForGroup(
  members: readonly GroupMember[],
  options: { now?: number; limit?: number } = {},
): GroupPick[] {
  if (members.length === 0) return []
  const now = options.now ?? Date.now()
  const limit = options.limit ?? 30

  const perMember = members.map((member) => {
    const { ranking } = recommend({
      items: member.items,
      dismissed: member.dismissed,
      liked: member.liked,
      userId: member.userId,
      now,
    })
    const last = Math.max(1, ranking.length - 1)
    const percentile = new Map(ranking.map((id, index) => [id, 1 - index / last]))
    const byId = new Map(member.items.map((item) => [item.id, item]))
    return {
      member,
      percentile,
      byId,
      dismissed: new Set(member.dismissed),
      liked: new Set(member.liked ?? []),
    }
  })

  // Titles everyone can see in their library.
  const [first, ...rest] = perMember
  const shared = [...(first?.byId.keys() ?? [])].filter((id) => rest.every((m) => m.byId.has(id)))

  const picks: GroupPick[] = []
  for (const id of shared) {
    if (perMember.some((m) => m.dismissed.has(id))) continue
    const matches = perMember.map((m) => {
      const item = m.byId.get(id) as LibraryItem
      const seen = !isCandidate(item) || m.liked.has(id)
      return { userId: m.member.userId, match: seen ? null : (m.percentile.get(id) ?? 0) }
    })
    const seenCount = matches.filter((m) => m.match === null).length
    if (seenCount === matches.length) continue
    const values = matches.map((m) => m.match ?? GROUP_TUNING.seenNeutral)
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    const min = Math.min(...values)
    const score =
      GROUP_TUNING.mean * mean +
      GROUP_TUNING.leastMisery * min -
      GROUP_TUNING.seenPenalty * (seenCount / matches.length)
    picks.push({ itemId: id, score: Math.round(score * 1000) / 1000, members: matches })
  }
  return picks.sort((a, b) => b.score - a.score).slice(0, limit)
}
