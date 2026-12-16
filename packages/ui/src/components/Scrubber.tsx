import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import styled, { css } from 'styled-components'
import { Colors, Metrics, Motion, Radii, Shadows, Typography } from '../tokens.ts'

interface ScrubberProps {
  /** Current position (seconds). */
  value: number
  /** Duration (seconds). 0 while unknown: the scrubber is then inert. */
  max: number
  /** End of the buffered range around the position (seconds). */
  buffered?: number
  label: string
  /** Spoken value, e.g. "12:34 of 1:45:00". */
  valueText: (value: number) => string
  /** Bubble shown above the thumb while dragging, e.g. "12:34". */
  bubble?: (value: number) => string
  /** Live position while dragging (preview only). */
  onScrub?: (value: number) => void
  /** Final position: pointer released or a key pressed. */
  onCommit: (value: number) => void
  /** Arrow-key step (seconds). Page Up/Down move six times as far. */
  step?: number
}

/**
 * Seek bar for the full player. A 44 px tall touch area around a thin track; dragging previews and only commits on
 * release, so a scrub doesn't fire a seek (and a Jellyfin transcode restart) at every pixel.
 */
export function Scrubber(props: ScrubberProps) {
  const { value, max, buffered = 0, label, valueText, bubble, onScrub, onCommit, step = 10 } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const [dragValue, setDragValue] = useState<number | null>(null)
  // Repeated key presses build on the last requested position: the media takes a moment to report the seek.
  const lastKeySeek = useRef<{ value: number; at: number } | null>(null)
  const shown = dragValue ?? value
  const ratio = (seconds: number) => (max > 0 ? Math.min(1, Math.max(0, seconds / max)) : 0)

  function valueAt(clientX: number): number {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return value
    return ratio(((clientX - rect.left) / rect.width) * max) * max
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (max <= 0 || event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const next = valueAt(event.clientX)
    setDragValue(next)
    onScrub?.(next)
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragValue === null) return
    const next = valueAt(event.clientX)
    setDragValue(next)
    onScrub?.(next)
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    if (dragValue === null) return
    event.currentTarget.releasePointerCapture?.(event.pointerId)
    const next = valueAt(event.clientX)
    setDragValue(null)
    onCommit(next)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (max <= 0) return
    const moves: Record<string, number> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: step * 6,
      PageDown: -step * 6,
      Home: -max,
      End: max,
    }
    const delta = moves[event.key]
    if (delta === undefined) return
    event.preventDefault()
    event.stopPropagation()
    const recent = lastKeySeek.current
    const base = recent && Date.now() - recent.at < 1000 ? recent.value : value
    const next = Math.min(max, Math.max(0, base + delta))
    lastKeySeek.current = { value: next, at: Date.now() }
    onCommit(next)
  }

  return (
    <Root
      ref={rootRef}
      role="slider"
      tabIndex={max > 0 ? 0 : -1}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(shown)}
      aria-valuetext={valueText(shown)}
      aria-disabled={max <= 0 || undefined}
      $dragging={dragValue !== null}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDragValue(null)}
      onKeyDown={handleKeyDown}
    >
      <Track>
        <Buffered style={{ width: `${ratio(buffered) * 100}%` }} />
        <Played style={{ width: `${ratio(shown) * 100}%` }} />
      </Track>
      <Thumb style={{ left: `${ratio(shown) * 100}%` }} />
      {dragValue !== null && bubble && (
        <Bubble style={{ left: `${ratio(shown) * 100}%` }} aria-hidden>
          {bubble(dragValue)}
        </Bubble>
      )}
    </Root>
  )
}

const Track = styled.div`
  position: relative;
  width: 100%;
  height: ${Metrics.space.xs};
  overflow: hidden;
  border-radius: ${Radii.pill};
  background: ${Colors.track};
  transition: height ${Motion.duration.fast} ${Motion.easing.standard};
`

const Buffered = styled.div`
  position: absolute;
  inset: 0 auto 0 0;
  background: ${Colors.text.tertiary};
`

const Played = styled.div`
  position: absolute;
  inset: 0 auto 0 0;
  background: ${Colors.accent.base};
`

const Thumb = styled.div`
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  border-radius: ${Radii.pill};
  background: ${Colors.text.onMedia};
  box-shadow: ${Shadows.sm};
  transform: translate(-50%, -50%) scale(0.8);
  transition: transform ${Motion.duration.fast} ${Motion.easing.standard};
  pointer-events: none;
`

const Bubble = styled.div`
  position: absolute;
  bottom: calc(100% - ${Metrics.space.xs});
  padding: ${Metrics.space.xxs} ${Metrics.space.sm};
  border-radius: ${Radii.xs};
  background: ${Colors.surface.high};
  color: ${Colors.text.primary};
  font-size: ${Typography.size.caption};
  font-variant-numeric: tabular-nums;
  font-weight: ${Typography.weight.semibold};
  transform: translateX(-50%);
  pointer-events: none;
`

const Root = styled.div<{ $dragging: boolean }>`
  position: relative;
  display: flex;
  align-items: center;
  width: 100%;
  height: ${Metrics.layout.touchTarget};
  cursor: pointer;
  touch-action: none;
  outline: none;

  &[aria-disabled='true'] {
    cursor: default;
    opacity: 0.5;
  }

  &:hover ${Track}, &:focus-visible ${Track} {
    height: 6px;
  }

  &:focus-visible ${Thumb} {
    outline: 2px solid ${Colors.accent.text};
    outline-offset: 2px;
  }

  &:hover ${Thumb}, &:focus-visible ${Thumb} {
    transform: translate(-50%, -50%) scale(1);
  }

  ${(p) =>
    p.$dragging &&
    css`
      && ${Track} {
        height: 6px;
      }

      && ${Thumb} {
        transform: translate(-50%, -50%) scale(1.25);
      }
    `}
`
