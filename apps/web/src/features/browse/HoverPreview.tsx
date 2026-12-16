import type { LibraryItem, Recommendation } from '@wtw/core'
import {
  Colors,
  Icon,
  IconButton,
  Layers,
  LinkButton,
  Metrics,
  Motion,
  Radii,
  Shadows,
  Typography,
} from '@wtw/ui'
import {
  createContext,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { createPortal } from 'react-dom'
import styled, { keyframes } from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { useSound } from '../player/SoundContext.tsx'
import { TrailerPlayer } from '../player/TrailerPlayer.tsx'
import { useNotInterested } from '../prefs/usePrefs.ts'
import { metaParts, reasonText } from '../recommendations/format.ts'

/**
 * Desktop hover preview (D28, HolyArrs' signature): rest the mouse 400 ms on a poster and a floating card opens with
 * the trailer and quick actions. Mouse only: touch and keyboard users get the same actions on the title page.
 */

const OPEN_DELAY_MS = 400
const CLOSE_GRACE_MS = 160
const CARD_WIDTH = 400
const CARD_HEIGHT_ESTIMATE = 400
const VIEWPORT_MARGIN = 16
const FINE_POINTER = '(hover: hover) and (pointer: fine)'

interface Target {
  item: LibraryItem
  recommendation?: Recommendation
  rect: DOMRect
}

interface HoverPreviewValue {
  enabled: boolean
  bind: (
    item: LibraryItem,
    recommendation?: Recommendation,
  ) => {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => void
    onPointerLeave: () => void
  }
}

const HoverPreviewContext = createContext<HoverPreviewValue>({
  enabled: false,
  bind: () => ({ onPointerEnter: () => {}, onPointerLeave: () => {} }),
})

function subscribeFinePointer(callback: () => void): () => void {
  const query = window.matchMedia?.(FINE_POINTER)
  query?.addEventListener('change', callback)
  return () => query?.removeEventListener('change', callback)
}

function useFinePointer(): boolean {
  return useSyncExternalStore(
    subscribeFinePointer,
    () => window.matchMedia?.(FINE_POINTER).matches === true,
  )
}

export function HoverPreviewProvider(props: { children: ReactNode }) {
  const enabled = useFinePointer()
  const [target, setTarget] = useState<Target | null>(null)
  const openTimer = useRef<number | undefined>(undefined)
  const closeTimer = useRef<number | undefined>(undefined)

  const close = useCallback(() => {
    window.clearTimeout(openTimer.current)
    window.clearTimeout(closeTimer.current)
    setTarget(null)
  }, [])
  const scheduleClose = useCallback(() => {
    window.clearTimeout(openTimer.current)
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setTarget(null), CLOSE_GRACE_MS)
  }, [])
  const keepOpen = useCallback(() => window.clearTimeout(closeTimer.current), [])

  useEffect(() => {
    if (!target) return
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && close()
    // Any scroll (page or rail) moves the poster away from the card: close rather than float over nothing.
    window.addEventListener('scroll', close, { capture: true, passive: true })
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', close, { capture: true })
      window.removeEventListener('keydown', onKey)
    }
  }, [target, close])

  useEffect(() => close, [close])

  const value = useMemo<HoverPreviewValue>(
    () => ({
      enabled,
      bind: (item, recommendation) => ({
        onPointerEnter: (event) => {
          if (!enabled || event.pointerType !== 'mouse') return
          const element = event.currentTarget
          window.clearTimeout(closeTimer.current)
          window.clearTimeout(openTimer.current)
          openTimer.current = window.setTimeout(() => {
            setTarget({ item, recommendation, rect: element.getBoundingClientRect() })
          }, OPEN_DELAY_MS)
        },
        onPointerLeave: scheduleClose,
      }),
    }),
    [enabled, scheduleClose],
  )

  return (
    <HoverPreviewContext.Provider value={value}>
      {props.children}
      {target &&
        createPortal(
          <PreviewCard
            target={target}
            onPointerEnter={keepOpen}
            onPointerLeave={scheduleClose}
            onClose={close}
          />,
          document.body,
        )}
    </HoverPreviewContext.Provider>
  )
}

export function useHoverPreview(): HoverPreviewValue {
  return useContext(HoverPreviewContext)
}

function PreviewCard(props: {
  target: Target
  onPointerEnter: () => void
  onPointerLeave: () => void
  onClose: () => void
}) {
  const { target, onPointerEnter, onPointerLeave, onClose } = props
  const { item, recommendation, rect } = target
  const { t } = useI18n()
  const artwork = useArtwork()
  const { muted, toggle } = useSound()
  const notInterested = useNotInterested()

  const left = clamp(
    rect.left + rect.width / 2 - CARD_WIDTH / 2,
    VIEWPORT_MARGIN,
    window.innerWidth - CARD_WIDTH - VIEWPORT_MARGIN,
  )
  const top = clamp(
    rect.top + rect.height / 2 - CARD_HEIGHT_ESTIMATE / 2,
    VIEWPORT_MARGIN,
    window.innerHeight - CARD_HEIGHT_ESTIMATE - VIEWPORT_MARGIN,
  )

  return (
    <Card
      role="group"
      aria-label={item.title}
      style={{ left, top }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      <MediaBox>
        <TrailerPlayer item={item} active backdropUrl={artwork.backdrop(item, 480)} />
      </MediaBox>
      <Body>
        {recommendation && (
          <Reason>
            <Icon name="sparkles" size={14} />
            <span>{reasonText(t, recommendation.reason)}</span>
          </Reason>
        )}
        <Title>{item.title}</Title>
        <Meta>{metaParts(t, item).join(' · ')}</Meta>
        <Actions>
          <LinkButton
            href={artwork.playUrl(item)}
            target="_blank"
            rel="noopener noreferrer"
            icon="play"
            size="sm"
          >
            {t('feed.play')}
          </LinkButton>
          <IconButton
            icon="info"
            label={t('feed.details')}
            size="sm"
            onClick={() => {
              onClose()
              navigate(`/title/${item.id}`)
            }}
          />
          <IconButton
            icon="eyeOff"
            label={t('feed.notInterested')}
            size="sm"
            onClick={() => {
              notInterested.mutate({ id: item.id, value: true })
              onClose()
            }}
          />
          <Spacer />
          <IconButton
            icon={muted ? 'volumeOff' : 'volume'}
            label={muted ? t('feed.unmute') : t('feed.mute')}
            pressed={!muted}
            size="sm"
            onClick={toggle}
          />
        </Actions>
      </Body>
    </Card>
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, Math.max(min, max)))
}

const grow = keyframes`
  from { opacity: 0; transform: scale(0.92); }
  to { opacity: 1; transform: scale(1); }
`

const Card = styled.div`
  position: fixed;
  z-index: ${Layers.sheet};
  width: ${CARD_WIDTH}px;
  overflow: hidden;
  border: 1px solid ${Colors.border.strong};
  border-radius: ${Radii.xl};
  background: ${Colors.surface.low};
  box-shadow: ${Shadows.lg};
  animation: ${grow} ${Motion.duration.base} ${Motion.easing.enter};
`

const MediaBox = styled.div`
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
`

const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
  padding: ${Metrics.space.lg};
`

const Reason = styled.p`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.xs};
  color: ${Colors.accent.text};
  font-size: ${Typography.size.caption};
  font-weight: ${Typography.weight.semibold};

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`

const Title = styled.h3`
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.bold};
  line-height: ${Typography.lineHeight.tight};
`

const Meta = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.sm};
  margin-top: ${Metrics.space.xs};
`

const Spacer = styled.span`
  flex: 1;
`
