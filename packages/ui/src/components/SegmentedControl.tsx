import styled from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Metrics, Radii, Typography } from '../tokens.ts'

export interface Segment<Value extends string> {
  value: Value
  label: string
}

interface SegmentedControlProps<Value extends string> {
  segments: ReadonlyArray<Segment<Value>>
  value: Value
  onChange: (value: Value) => void
  /** Accessible name of the group. */
  label: string
}

/** Mutually exclusive options (e.g. "Password / Quick Connect"). Exposed as a radio group. */
export function SegmentedControl<Value extends string>(props: SegmentedControlProps<Value>) {
  const { segments, value, onChange, label } = props
  return (
    <Group role="radiogroup" aria-label={label}>
      {segments.map((segment) => (
        <SegmentButton
          key={segment.value}
          type="button"
          role="radio"
          aria-checked={segment.value === value}
          onClick={() => onChange(segment.value)}
        >
          {segment.label}
        </SegmentButton>
      ))}
    </Group>
  )
}

const Group = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  gap: ${Metrics.space.xxs};
  padding: ${Metrics.space.xxs};
  border-radius: ${Radii.pill};
  background: ${Colors.surface.mid};
`

const SegmentButton = styled.button`
  height: ${Metrics.control.sm};
  padding: 0 ${Metrics.space.md};
  border: none;
  border-radius: ${Radii.pill};
  background: transparent;
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  ${pressable}
  ${focusRing}

  &[aria-checked='true'] {
    background: ${Colors.surface.high};
    color: ${Colors.text.primary};
  }
`
