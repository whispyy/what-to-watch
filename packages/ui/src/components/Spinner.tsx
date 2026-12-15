import styled, { keyframes } from 'styled-components'
import { Colors, Metrics, Radii } from '../tokens.ts'

interface SpinnerProps {
  /** Accessible status text, e.g. "Loading". */
  label: string
}

export function Spinner(props: SpinnerProps) {
  const { label } = props
  return <Ring role="status" aria-label={label} />
}

const spin = keyframes`
  to { transform: rotate(360deg); }
`

const Ring = styled.span`
  display: inline-block;
  width: ${Metrics.space.xl};
  height: ${Metrics.space.xl};
  border: 2px solid ${Colors.border.strong};
  border-top-color: ${Colors.accent.base};
  border-radius: ${Radii.pill};
  animation: ${spin} 0.8s linear infinite;
`
