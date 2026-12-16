import type { LibraryItem, Recommendation } from '@wtw/core'
import { Button, EmptyState, Media, Metrics, Snackbar, Spinner } from '@wtw/ui'
import { useCallback, useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { useNotInterested } from '../prefs/usePrefs.ts'
import { errorText } from '../recommendations/format.ts'
import { useRecommendations } from '../recommendations/useRecommendations.ts'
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
  const { output, itemsById, isLoading, error, refetch } = useRecommendations()
  const notInterested = useNotInterested()
  const feed = useStableFeed(output?.feed)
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
  if (feed.length === 0) {
    return (
      <EmptyState
        icon="sparkles"
        title={t('feed.emptyTitle')}
        description={t('feed.emptyDescription')}
      />
    )
  }

  return (
    <>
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
    </>
  )
}

/**
 * Keeps the first computed order. New titles are appended; titles that drop out (watched, hidden) are skipped but
 * remembered, so "Undo" puts a hidden title back exactly where it was. Idempotent, so safe under StrictMode.
 */
function useStableFeed(next: Recommendation[] | undefined): Recommendation[] {
  const orderRef = useRef<string[]>([])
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
