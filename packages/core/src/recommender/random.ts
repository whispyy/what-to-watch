/** Deterministic randomness: the feed reshuffles slightly once a day, not on every refresh. */

export function hashString(value: string): number {
  let hash = 0x811c9dc5 // FNV-1a
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** mulberry32 PRNG → numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Gumbel noise, used as a small seeded jitter on ranking scores. */
export function gumbel(random: () => number, scale: number): number {
  const u = Math.min(Math.max(random(), 1e-12), 1 - 1e-12)
  return -scale * Math.log(-Math.log(u))
}
