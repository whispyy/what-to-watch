import { availableMoods, type MoodId, moodPicks, type Recommendation } from '@wtw/core'
import { useMemo, useSyncExternalStore } from 'react'
import { useRecommendations } from '../recommendations/useRecommendations.ts'

/** The selected mood, shared by For you and Browse for the visit (not persisted: moods are of the moment). */
let current: MoodId | null = null
const listeners = new Set<() => void>()

export function setMood(mood: MoodId | null): void {
  current = mood
  for (const listener of listeners) listener()
}

export function useMood(): MoodId | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => current,
  )
}

/** Moods worth offering, and the picks for the selected one (null when no mood is selected). */
export function useMoodPicks(): {
  moods: MoodId[]
  mood: MoodId | null
  picks: Recommendation[] | null
} {
  const { output, itemsById } = useRecommendations()
  const mood = useMood()
  const moods = useMemo(
    () => (output ? availableMoods(output, itemsById) : []),
    [output, itemsById],
  )
  const picks = useMemo(
    () => (output && mood ? moodPicks(output, itemsById, mood) : null),
    [output, itemsById, mood],
  )
  return { moods, mood, picks }
}
