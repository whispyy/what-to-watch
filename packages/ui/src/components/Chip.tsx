import type { ReactNode } from 'react'
import styled, { css } from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Metrics, Radii, Typography } from '../tokens.ts'

interface ChipProps {
  children: ReactNode
  /** When provided, the chip is a toggle button (genre filters); otherwise it is a static label (metadata). */
  onClick?: () => void
  selected?: boolean
}

export function Chip(props: ChipProps) {
  const { children, onClick, selected = false } = props
  if (!onClick) return <StaticChip>{children}</StaticChip>
  return (
    <ToggleChip type="button" aria-pressed={selected} onClick={onClick}>
      {children}
    </ToggleChip>
  )
}

const chipBase = css`
  display: inline-flex;
  align-items: center;
  height: ${Metrics.control.sm};
  padding: 0 ${Metrics.space.md};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.pill};
  background: ${Colors.surface.mid};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.medium};
  white-space: nowrap;
`

const StaticChip = styled.span`
  ${chipBase}
`

const ToggleChip = styled.button`
  ${chipBase}
  ${pressable}
  ${focusRing}

  &[aria-pressed='true'] {
    background: ${Colors.accent.soft};
    border-color: ${Colors.accent.softBorder};
    color: ${Colors.accent.text};
  }
`
