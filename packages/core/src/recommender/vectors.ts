import type { LibraryItem } from '../library/types.ts'

/**
 * Item feature vectors: TF-IDF per block, each block L2-normalised then weighted, final unit vector
 * (docs/research/recommender.md §2.1-2.2). Cosine similarity is then a plain dot product.
 */

/** Unit-length sparse vector: feature indices sorted ascending, with matching values. */
export interface SparseVector {
  readonly idx: Int32Array
  readonly val: Float64Array
}

/** Dense vector over the whole feature space (user profiles). */
export type DenseVector = Float64Array

export type FeatureBlock =
  | 'genre'
  | 'tag'
  | 'director'
  | 'writer'
  | 'actor'
  | 'studio'
  | 'decade'
  | 'rating'

export interface FeatureInfo {
  block: FeatureBlock
  /** Human label (genre/tag/studio name, person name, "1990s"). */
  label: string
  /** Person id for director/writer/actor features. */
  personId?: string
}

export interface FeatureSpace {
  vectors: Map<string, SparseVector>
  /** Feature metadata by index. */
  features: FeatureInfo[]
  size: number
}

export const BLOCK_WEIGHTS: Record<FeatureBlock, number> = {
  genre: 1.0,
  tag: 1.2,
  director: 0.9,
  writer: 0.5,
  actor: 0.7,
  studio: 0.4,
  decade: 0.3,
  rating: 0.2,
}

interface RawFeature {
  key: string
  tf: number
  info: FeatureInfo
}

function rawFeatures(item: LibraryItem): RawFeature[] {
  const out: RawFeature[] = []
  for (const genre of item.genres) {
    out.push({ key: `genre:${genre.toLowerCase()}`, tf: 1, info: { block: 'genre', label: genre } })
  }
  for (const tag of item.tags) {
    out.push({ key: `tag:${tag.toLowerCase()}`, tf: 1, info: { block: 'tag', label: tag } })
  }
  for (const studio of item.studios) {
    out.push({
      key: `studio:${studio.toLowerCase()}`,
      tf: 1,
      info: { block: 'studio', label: studio },
    })
  }
  let billing = 0
  for (const person of item.people) {
    const info: FeatureInfo = { block: person.role, label: person.name, personId: person.id }
    // Leads count more than supporting cast: tf = 1/sqrt(1 + billing index).
    const tf = person.role === 'actor' ? 1 / Math.sqrt(1 + billing++) : 1
    out.push({ key: `${person.role}:${person.id}`, tf, info })
  }
  if (item.year) {
    const decade = Math.floor(item.year / 10) * 10
    out.push({ key: `decade:${decade}`, tf: 1, info: { block: 'decade', label: `${decade}s` } })
  }
  const bucket = ratingBucket(item.officialRating)
  if (bucket) out.push({ key: `rating:${bucket}`, tf: 1, info: { block: 'rating', label: bucket } })
  return out
}

/** Coarse audience bucket from common certification systems. */
export function ratingBucket(rating: string | undefined): 'kids' | 'teen' | 'adult' | null {
  if (!rating) return null
  const r = rating.toUpperCase().replace(/^[A-Z]{2}-(?=\d)/, '') // "FR-12" → "12", but keep "TV-MA"
  if (/^(G|TV-Y|TV-Y7|TV-G|U|PG|TV-PG|0|6|7|8|ALL|TOUS)$/.test(r)) return 'kids'
  if (/^(PG-13|TV-14|12|12A|13|14|15|13\+|14A)$/.test(r)) return 'teen'
  if (/^(R|NC-17|TV-MA|16|18|18A|R18|X)$/.test(r)) return 'adult'
  return null
}

export function buildFeatureSpace(items: readonly LibraryItem[]): FeatureSpace {
  // Pass 1: intern feature keys to integer indices and count document frequency.
  const index = new Map<string, number>()
  const features: FeatureInfo[] = []
  const df: number[] = []
  const perItem: Array<{ id: string; idx: number[]; tf: number[] }> = []
  for (const item of items) {
    const raw = rawFeatures(item)
    const idx: number[] = []
    const tf: number[] = []
    const seen = new Set<number>()
    for (const f of raw) {
      let i = index.get(f.key)
      if (i === undefined) {
        i = features.length
        index.set(f.key, i)
        features.push(f.info)
        df.push(0)
      }
      if (!seen.has(i)) {
        seen.add(i)
        df[i] = (df[i] as number) + 1
      }
      idx.push(i)
      tf.push(f.tf)
    }
    perItem.push({ id: item.id, idx, tf })
  }

  // Pass 2: TF-IDF, per-block L2 normalisation and weighting, final unit length.
  const n = items.length
  const blockNorm = new Map<FeatureBlock, number>()
  const vectors = new Map<string, SparseVector>()
  for (const { id, idx, tf } of perItem) {
    const values = new Map<number, number>()
    for (let k = 0; k < idx.length; k++) {
      const i = idx[k] as number
      const count = df[i] as number
      if (count < 2) continue // a feature only one item has cannot make two items similar
      const idf = Math.log((n + 1) / (count + 1)) + 1
      values.set(i, (values.get(i) ?? 0) + (tf[k] as number) * idf)
    }
    blockNorm.clear()
    for (const [i, value] of values) {
      const block = (features[i] as FeatureInfo).block
      blockNorm.set(block, (blockNorm.get(block) ?? 0) + value * value)
    }
    const sorted = [...values.keys()].sort((a, b) => a - b)
    const out = new Float64Array(sorted.length)
    let total = 0
    sorted.forEach((i, k) => {
      const block = (features[i] as FeatureInfo).block
      const weighted =
        (BLOCK_WEIGHTS[block] * (values.get(i) as number)) /
        Math.sqrt(blockNorm.get(block) as number)
      out[k] = weighted
      total += weighted * weighted
    })
    const norm = Math.sqrt(total)
    if (norm > 0) for (let k = 0; k < out.length; k++) out[k] = (out[k] as number) / norm
    vectors.set(id, { idx: Int32Array.from(sorted), val: out })
  }
  return { vectors, features, size: features.length }
}

export const EMPTY_VECTOR: SparseVector = { idx: new Int32Array(0), val: new Float64Array(0) }

/** Cosine similarity of two unit sparse vectors (sorted-index merge). */
export function dot(a: SparseVector, b: SparseVector): number {
  let i = 0
  let j = 0
  let sum = 0
  const ai = a.idx
  const bi = b.idx
  while (i < ai.length && j < bi.length) {
    const x = ai[i] as number
    const y = bi[j] as number
    if (x === y) {
      sum += (a.val[i] as number) * (b.val[j] as number)
      i++
      j++
    } else if (x < y) i++
    else j++
  }
  return sum
}

/** Profile · item, with the profile stored densely. */
export function dotDense(profile: DenseVector, vector: SparseVector): number {
  let sum = 0
  for (let k = 0; k < vector.idx.length; k++)
    sum += (profile[vector.idx[k] as number] as number) * (vector.val[k] as number)
  return sum
}

export function addScaledDense(target: DenseVector, source: SparseVector, scale: number): void {
  for (let k = 0; k < source.idx.length; k++) {
    const i = source.idx[k] as number
    target[i] = (target[i] as number) + scale * (source.val[k] as number)
  }
}

export function normalizeDense(vector: DenseVector): DenseVector {
  let total = 0
  for (const value of vector) total += value * value
  const norm = Math.sqrt(total)
  if (norm > 0) for (let i = 0; i < vector.length; i++) vector[i] = (vector[i] as number) / norm
  return vector
}

/** Whether the item vector contains feature `featureIndex` (binary search). */
export function hasFeature(vector: SparseVector, featureIndex: number): boolean {
  let low = 0
  let high = vector.idx.length - 1
  while (low <= high) {
    const mid = (low + high) >> 1
    const value = vector.idx[mid] as number
    if (value === featureIndex) return true
    if (value < featureIndex) low = mid + 1
    else high = mid - 1
  }
  return false
}
