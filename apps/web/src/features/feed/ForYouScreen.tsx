import type { LibraryItem, Recommendation } from '@wtw/core'
import {
  Button,
  EmptyState,
  Layers,
  Media,
  Metrics,
  OptionList,
  Sheet,
  Snackbar,
  Spinner,
} from '@wtw/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { readJson, writeJson } from '../../lib/storage.ts'
import { setMood, useMoodPicks } from '../moods/useMoods.ts'
import { useNotInterested, useSetLiked } from '../prefs/usePrefs.ts'
import { errorText } from '../recommendations/format.ts'
import { useRecommendations } from '../recommendations/useRecommendations.ts'
import { useSession } from '../session/SessionContext.tsx'
import { TastePicker } from '../taste/TastePicker.tsx'
import { FeedItem } from './FeedItem.tsx'

/**
 * "For you": the vertical, full-screen trailer feed (D10). Snap scrolling, one active item (the most visible),
 * only that one plays. The order is frozen for the session: refreshes only drop watched/hidden titles and append
 * new ones, so nothing reshuffles under the user's thumb.
 */
/** Where the feed was, so coming back from the player or a title page lands on the same card. */
let lastPosition: { itemId: string; index: number } | null = null

export function ForYouScreen() {
  const { t } = useI18n()
  const { session } = useSession()
  const { output, itemsById, isLoading, error, refetch, liked } = useRecommendations()
  const notInterested = useNotInterested()
  const setLiked = useSetLiked()
  const { moods, mood, picks } = useMoodPicks()
  const [moodSheet, setMoodSheet] = useState(false)
  const openMoods = useCallback(() => setMoodSheet(true), [])
  const tasteKey = `wtw.tasteSkipped.${session.user.id}`
  const [tasteSkipped, setTasteSkipped] = useState(() => readJson<boolean>(tasteKey) === true)
  const feed = useStableFeed(mood && picks ? picks : output?.feed, mood ?? 'all')
  const [activeIndex, setActiveIndex] = useState(0)
  const [hidden, setHidden] = useState<LibraryItem | null>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const restored = useRef(false)

  useEffect(() => {
    const list = listRef.current
    if (restored.current || !list || feed.length === 0) return
    restored.current = true
    if (!lastPosition) return
    // The title may have left the feed (just watched): then the card that took its place.
    const found = feed.findIndex((rec) => rec.itemId === lastPosition?.itemId)
    const index = found >= 0 ? found : Math.min(lastPosition.index, feed.length - 1)
    list.querySelector<HTMLElement>(`[data-index="${index}"]`)?.scrollIntoView?.({ block: 'start' })
    setActiveIndex(index)
  }, [feed])

  useEffect(() => {
    const itemId = feed[activeIndex]?.itemId
    if (itemId && restored.current) lastPosition = { itemId, index: activeIndex }
  }, [feed, activeIndex])

  useEffect(() => {
    const list = listRef.current
    if (!list || feed.length === 0) return // re-runs when cards are added or removed
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            setActiveIndex(Number((entry.target as HTMLElement).dataset.index))
          }
        }
      },
      { root: list, threshold: [0.6] },
    )
    for (const child of list.querySelectorAll('[data-index]')) observer.observe(child)
    return () => observer.disconnect()
  }, [feed.length])

  const handleNotInterested = useCallback(
    (item: LibraryItem) => {
      notInterested.mutate({ id: item.id, value: true })
      setHidden(item)
    },
    [notInterested],
  )

  if (isLoading) {
    return (
      <Centered>
        <Spinner label={t('feed.loadingLibrary')} />
      </Centered>
    )
  }
  if (error && !output) {
    return (
      <EmptyState
        icon="info"
        title={errorText(t, error)}
        action={
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }
  // Brand-new user: a few "titles I enjoyed" make the feed personal right away (D61).
  if (
    output &&
    output.positiveCount === 0 &&
    liked.length === 0 &&
    !tasteSkipped &&
    itemsById.size >= 8
  ) {
    return (
      <TastePage>
        <TastePicker
          items={[...itemsById.values()]}
          initial={[]}
          busy={setLiked.isPending}
          aboveTabBar
          onDone={(ids) => setLiked.mutate(ids)}
          onSkip={() => {
            writeJson(tasteKey, true)
            setTasteSkipped(true)
          }}
        />
      </TastePage>
    )
  }

  // With cards, the mood button sits in each card's top bar (D63); this floating one is for the empty screen.
  const moodControl = moods.length > 0 && (
    <MoodSlot>
      {mood ? (
        <Button
          variant="glass"
          size="sm"
          icon="close"
          aria-label={t('moods.clear', { mood: t(`moods.${mood}`) })}
          onClick={() => setMood(null)}
        >
          {t(`moods.${mood}`)}
        </Button>
      ) : (
        <Button variant="glass" size="sm" icon="sparkles" onClick={() => setMoodSheet(true)}>
          {t('moods.label')}
        </Button>
      )}
    </MoodSlot>
  )
  const moodSheetView = (
    <Sheet
      open={moodSheet}
      onClose={() => setMoodSheet(false)}
      title={t('moods.pick')}
      closeLabel={t('common.close')}
    >
      <OptionList
        label={t('moods.pick')}
        value={mood ?? 'all'}
        onChange={(value) => {
          setMood(value === 'all' ? null : (value as typeof mood))
          setMoodSheet(false)
          listRef.current?.scrollTo?.({ top: 0 })
        }}
        options={[
          { value: 'all', label: t('moods.all') },
          ...moods.map((value) => ({ value, label: t(`moods.${value}`) })),
        ]}
      />
    </Sheet>
  )

  if (feed.length === 0) {
    return (
      <Stage>
        <EmptyState
          icon="sparkles"
          title={mood ? t('moods.empty') : t('feed.emptyTitle')}
          description={mood ? undefined : t('feed.emptyDescription')}
        />
        {moodControl}
        {moodSheetView}
      </Stage>
    )
  }

  return (
    <Stage>
      {moodSheetView}
      <List ref={listRef} aria-label={t('feed.label')}>
        {feed.map((recommendation, index) => {
          const item = itemsById.get(recommendation.itemId)
          if (!item) return null
          return (
            <FeedItem
              key={recommendation.itemId}
              item={item}
              recommendation={recommendation}
              index={index}
              active={index === activeIndex}
              onNotInterested={handleNotInterested}
              onOpenMoods={moods.length > 0 ? openMoods : undefined}
            />
          )
        })}
      </List>
      <Snackbar
        message={hidden ? t('feed.hidden') : null}
        placement="top"
        actionLabel={t('common.undo')}
        onAction={() => hidden && notInterested.mutate({ id: hidden.id, value: false })}
        onDismiss={() => setHidden(null)}
      />
    </Stage>
  )
}

/**
 * Keeps the first computed order. New titles are appended; titles that drop out (watched, hidden) are skipped but
 * remembered, so "Undo" puts a hidden title back exactly where it was. Idempotent, so safe under StrictMode.
 */
function useStableFeed(next: Recommendation[] | undefined, resetKey: string): Recommendation[] {
  const orderRef = useRef<string[]>([])
  const keyRef = useRef(resetKey)
  if (keyRef.current !== resetKey) {
    // A new mood is a new list, in its own order.
    keyRef.current = resetKey
    orderRef.current = []
  }
  if (!next) return []
  const byId = new Map(next.map((rec) => [rec.itemId, rec]))
  const known = new Set(orderRef.current)
  const order = [
    ...orderRef.current,
    ...next.map((rec) => rec.itemId).filter((id) => !known.has(id)),
  ]
  orderRef.current = order
  return order.filter((id) => byId.has(id)).map((id) => byId.get(id) as Recommendation)
}

const Stage = styled.div`
  position: relative;
`

const MoodSlot = styled.div`
  position: absolute;
  top: calc(${Metrics.space.md} + env(safe-area-inset-top));
  left: 50%;
  z-index: ${Layers.raised};
  transform: translateX(-50%);
`

const TastePage = styled.div`
  max-width: 960px;
  margin: 0 auto;
  padding: calc(${Metrics.space.xl} + env(safe-area-inset-top)) ${Metrics.layout.gutter} 0;
`

const List = styled.div`
  height: calc(100dvh - ${Metrics.layout.tabBarHeight} - env(safe-area-inset-bottom));
  overflow-y: auto;
  overscroll-behavior-y: contain;
  scroll-snap-type: y mandatory;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  ${Media.md} {
    height: 100dvh;
    max-width: 560px;
    margin: 0 auto;
  }
`

const Centered = styled.div`
  display: grid;
  place-items: center;
  height: calc(100dvh - ${Metrics.layout.tabBarHeight} - env(safe-area-inset-bottom));
`
