import { type KeyboardEvent, useRef } from 'react'
import styled, { css } from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Effects, Metrics, Radii, Typography } from '../tokens.ts'

export interface Segment<Value extends string> {
  value: Value
  label: string
  /** Longer accessible name when the visible label is a shorthand (it must start with the label). */
  ariaLabel?: string
}

export type SegmentedControlVariant = 'surface' | 'glass'
/** `equal` splits the width evenly (forms); `content` sizes each segment to its label (compact toolbars). */
export type SegmentedControlSizing = 'equal' | 'content'

interface SegmentedControlProps<Value extends string> {
  segments: ReadonlyArray<Segment<Value>>
  value: Value
  onChange: (value: Value) => void
  /** Accessible name of the group. */
  label: string
  /** `glass` sits on artwork or video, like the glass icon buttons. */
  variant?: SegmentedControlVariant
  sizing?: SegmentedControlSizing
}

const NEXT_KEYS = new Set(['ArrowRight', 'ArrowDown'])
const PREVIOUS_KEYS = new Set(['ArrowLeft', 'ArrowUp'])

/**
 * Mutually exclusive options (e.g. "Password / Quick Connect"). Exposed as a radio group: one tab stop, arrow keys
 * move the selection.
 */
export function SegmentedControl<Value extends string>(props: SegmentedControlProps<Value>) {
  const { segments, value, onChange, label, variant = 'surface', sizing = 'equal' } = props
  const groupRef = useRef<HTMLDivElement>(null)

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = NEXT_KEYS.has(event.key) ? 1 : PREVIOUS_KEYS.has(event.key) ? -1 : 0
    if (step === 0 || segments.length === 0) return
    event.preventDefault()
    const current = Math.max(
      0,
      segments.findIndex((segment) => segment.value === value),
    )
    const next = (current + step + segments.length) % segments.length
    const target = segments[next]
    if (!target) return
    onChange(target.value)
    groupRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
  }

  return (
    <Group
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      $variant={variant}
      $sizing={sizing}
      onKeyDown={handleKeyDown}
    >
      {segments.map((segment) => {
        const checked = segment.value === value
        return (
          <SegmentButton
            key={segment.value}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-label={segment.ariaLabel}
            tabIndex={checked ? 0 : -1}
            $variant={variant}
            onClick={() => onChange(segment.value)}
          >
            {segment.label}
          </SegmentButton>
        )
      })}
    </Group>
  )
}

const groupVariants = {
  surface: css`
    background: ${Colors.surface.mid};
  `,
  glass: css`
    background: ${Colors.glass.onMedia};
    -webkit-backdrop-filter: ${Effects.glassBlur};
    backdrop-filter: ${Effects.glassBlur};
  `,
}

const Group = styled.div<{ $variant: SegmentedControlVariant; $sizing: SegmentedControlSizing }>`
  display: grid;
  grid-auto-flow: column;
  /* Content-sized segments may still shrink (with an ellipsis) rather than overflow a narrow row. */
  grid-auto-columns: ${(p) => (p.$sizing === 'equal' ? '1fr' : 'minmax(0, auto)')};
  min-width: 0;
  gap: ${Metrics.space.xxs};
  padding: ${Metrics.space.xxs};
  border-radius: ${Radii.pill};
  ${(p) => groupVariants[p.$variant]}
`

const SegmentButton = styled.button<{ $variant: SegmentedControlVariant }>`
  height: ${Metrics.control.sm};
  padding: 0 ${Metrics.space.md};
  border: none;
  border-radius: ${Radii.pill};
  background: transparent;
  color: ${(p) => (p.$variant === 'glass' ? Colors.text.onMedia : Colors.text.secondary)};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  ${pressable}
  ${focusRing}

  &[aria-checked='true'] {
    background: ${(p) => (p.$variant === 'glass' ? Colors.text.onMedia : Colors.surface.high)};
    color: ${(p) => (p.$variant === 'glass' ? Colors.canvas : Colors.text.primary)};
  }
`
