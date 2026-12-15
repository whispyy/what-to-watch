import styled from 'styled-components'
import { Colors, Metrics, Motion, Radii } from '../tokens.ts'

interface ProgressBarProps {
  /** 0 → 1. Values outside the range are clamped. */
  value: number
  label: string
  size?: 'thin' | 'regular'
}

/** Watch progress on cards, trailer progress in the feed. */
export function ProgressBar(props: ProgressBarProps) {
  const { value, label, size = 'regular' } = props
  const percent = Math.round(Math.min(1, Math.max(0, value)) * 100)
  return (
    <Track
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      $thin={size === 'thin'}
    >
      <Fill style={{ width: `${percent}%` }} />
    </Track>
  )
}

const Track = styled.div<{ $thin: boolean }>`
  position: relative;
  width: 100%;
  height: ${(p) => (p.$thin ? Metrics.space.xxs : Metrics.space.xs)};
  border-radius: ${Radii.pill};
  background: ${Colors.track};
  overflow: hidden;
`

const Fill = styled.div`
  height: 100%;
  border-radius: inherit;
  background: ${Colors.accent.base};
  transition: width ${Motion.duration.base} ${Motion.easing.standard};
`
