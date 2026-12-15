import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import styled, { keyframes } from 'styled-components'
import { Colors, Layers, Media, Metrics, Motion, Radii, Shadows, Typography } from '../tokens.ts'
import { IconButton } from './IconButton.tsx'

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  /** Accessible name of the close button (translated by the app). */
  closeLabel: string
  children: ReactNode
}

/** Distance (px) the sheet must be dragged down before releasing closes it. */
const DRAG_CLOSE_THRESHOLD = 96
/** Movement (px) before a press on the sheet header counts as a drag rather than a tap. */
const DRAG_START_SLOP = 6
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Bottom sheet on phones (drag the handle down to dismiss), centred dialog from the `md` breakpoint.
 * Modal: traps focus, closes on Escape and scrim tap, locks page scroll and restores focus on close.
 */
export function Sheet(props: SheetProps) {
  const { open, onClose, title, closeLabel, children } = props
  const panelRef = useRef<HTMLDivElement>(null)
  const dragStartY = useRef<number | null>(null)
  const [dragOffset, setDragOffset] = useState(0)
  const [dragging, setDragging] = useState(false)
  const titleId = useId()

  useEffect(() => {
    if (!open) return
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      previouslyFocused?.focus()
    }
  }, [open])

  if (!open) return null

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !panelRef.current) return
    const focusables = Array.from(panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE))
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    if (!first || !last) return
    if (
      event.shiftKey &&
      (document.activeElement === first || document.activeElement === panelRef.current)
    ) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    // Never start a drag from a control: capturing the pointer would swallow its click (e.g. the close button).
    if (event.target instanceof Element && event.target.closest('button, a, input')) return
    dragStartY.current = event.clientY
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragStartY.current === null) return
    const offset = Math.max(0, event.clientY - dragStartY.current)
    // Capture only once it is really a drag, so a plain tap keeps normal click semantics.
    if (!dragging && offset > DRAG_START_SLOP) {
      setDragging(true)
      event.currentTarget.setPointerCapture?.(event.pointerId)
    }
    if (dragging || offset > DRAG_START_SLOP) setDragOffset(offset)
  }

  function handlePointerEnd() {
    if (dragStartY.current === null) return
    dragStartY.current = null
    setDragging(false)
    if (dragOffset > DRAG_CLOSE_THRESHOLD) onClose()
    setDragOffset(0)
  }

  return createPortal(
    <Overlay>
      <Scrim onClick={onClose} aria-hidden />
      <Panel
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        $dragging={dragging}
        style={dragOffset ? { transform: `translateY(${dragOffset}px)` } : undefined}
      >
        <DragZone
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <Handle />
          <Header>
            <Title id={titleId}>{title}</Title>
            <IconButton
              icon="close"
              label={closeLabel}
              variant="ghost"
              size="sm"
              onClick={onClose}
            />
          </Header>
        </DragZone>
        <Body>{children}</Body>
      </Panel>
    </Overlay>,
    document.body,
  )
}

const fadeIn = keyframes`
  from { opacity: 0; }
  to { opacity: 1; }
`

const slideUp = keyframes`
  from { transform: translateY(100%); }
  to { transform: translateY(0); }
`

const popIn = keyframes`
  from { opacity: 0; transform: scale(0.96); }
  to { opacity: 1; transform: scale(1); }
`

const Overlay = styled.div`
  position: fixed;
  inset: 0;
  z-index: ${Layers.sheet};
  display: flex;
  align-items: flex-end;
  justify-content: center;

  ${Media.md} {
    align-items: center;
    padding: ${Metrics.space.xl};
  }
`

const Scrim = styled.div`
  position: absolute;
  inset: 0;
  background: ${Colors.scrim};
  animation: ${fadeIn} ${Motion.duration.base} ${Motion.easing.standard};
`

const Panel = styled.div<{ $dragging: boolean }>`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-height: 92dvh;
  padding-bottom: env(safe-area-inset-bottom);
  background: ${Colors.surface.low};
  border: 1px solid ${Colors.border.subtle};
  border-bottom: none;
  border-radius: ${Radii.xxl} ${Radii.xxl} 0 0;
  box-shadow: ${Shadows.lg};
  outline: none;
  animation: ${slideUp} ${Motion.duration.slow} ${Motion.easing.enter};
  transition: ${(p) => (p.$dragging ? 'none' : `transform ${Motion.duration.base} ${Motion.easing.standard}`)};

  ${Media.md} {
    max-width: ${Metrics.layout.sheetMaxWidth};
    max-height: 80dvh;
    padding-bottom: 0;
    border-bottom: 1px solid ${Colors.border.subtle};
    border-radius: ${Radii.xl};
    animation: ${popIn} ${Motion.duration.base} ${Motion.easing.enter};
  }
`

const DragZone = styled.div`
  touch-action: none;
  cursor: grab;

  ${Media.md} {
    cursor: default;
  }
`

const Handle = styled.div`
  width: ${Metrics.space.xxl};
  height: ${Metrics.space.xs};
  margin: ${Metrics.space.sm} auto 0;
  border-radius: ${Radii.pill};
  background: ${Colors.border.strong};

  ${Media.md} {
    display: none;
  }
`

const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Metrics.space.md};
  padding: ${Metrics.space.md} ${Metrics.space.md} ${Metrics.space.sm} ${Metrics.space.xl};
`

const Title = styled.h2`
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
  line-height: ${Typography.lineHeight.snug};
`

const Body = styled.div`
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 ${Metrics.space.xl} ${Metrics.space.xl};
  color: ${Colors.text.secondary};
`
