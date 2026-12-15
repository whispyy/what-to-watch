import { useEffect } from 'react'
import styled, { keyframes } from 'styled-components'
import { focusRing, glass, pressable } from '../styles.ts'
import { Colors, Layers, Media, Metrics, Motion, Radii, Shadows, Typography } from '../tokens.ts'

interface SnackbarProps {
  message: string | null
  actionLabel?: string
  onAction?: () => void
  onDismiss: () => void
  /** Auto-dismiss delay. */
  durationMs?: number
  /**
   * `bottom` sits above the tab bar. `top` sits in the top bar area, left of a top-right control: use it on screens
   * where the bottom holds primary actions (the feed).
   */
  placement?: 'bottom' | 'top'
}

/** Short confirmation with an optional action ("Hidden · Undo"). Sits above the tab bar, announced politely. */
export function Snackbar(props: SnackbarProps) {
  const {
    message,
    actionLabel,
    onAction,
    onDismiss,
    durationMs = 5000,
    placement = 'bottom',
  } = props

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(onDismiss, durationMs)
    return () => window.clearTimeout(timer)
  }, [message, durationMs, onDismiss])

  return (
    <Region aria-live="polite" $placement={placement}>
      {message && (
        <Bar>
          <Text>{message}</Text>
          {actionLabel && onAction && (
            <Action
              type="button"
              onClick={() => {
                onAction()
                onDismiss()
              }}
            >
              {actionLabel}
            </Action>
          )}
        </Bar>
      )}
    </Region>
  )
}

const rise = keyframes`
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
`

const Region = styled.div<{ $placement: 'bottom' | 'top' }>`
  position: fixed;
  left: ${Metrics.layout.gutter};
  right: ${Metrics.layout.gutter};
  z-index: ${Layers.toast};
  display: flex;
  justify-content: center;
  pointer-events: none;

  ${(p) =>
    p.$placement === 'top'
      ? `
    top: calc(env(safe-area-inset-top) + ${Metrics.space.md});
    right: calc(${Metrics.layout.gutter} + ${Metrics.layout.touchTarget} + ${Metrics.space.sm});
    justify-content: flex-start;
  `
      : `
    bottom: calc(${Metrics.layout.tabBarHeight} + env(safe-area-inset-bottom) + ${Metrics.space.md});
  `}

  ${Media.md} {
    left: calc(${Metrics.layout.navRailWidth} + ${Metrics.layout.gutter});
    ${(p) => (p.$placement === 'top' ? '' : `bottom: ${Metrics.space.xl};`)}
  }
`

const Bar = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.lg};
  max-width: ${Metrics.layout.sheetMaxWidth};
  padding: ${Metrics.space.sm} ${Metrics.space.sm} ${Metrics.space.sm} ${Metrics.space.lg};
  border: 1px solid ${Colors.glass.border};
  border-radius: ${Radii.pill};
  box-shadow: ${Shadows.md};
  pointer-events: auto;
  animation: ${rise} ${Motion.duration.base} ${Motion.easing.enter};
  ${glass}
`

const Text = styled.span`
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.medium};
`

const Action = styled.button`
  height: ${Metrics.control.sm};
  padding: 0 ${Metrics.space.md};
  border: none;
  border-radius: ${Radii.pill};
  background: ${Colors.accent.soft};
  color: ${Colors.accent.text};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  ${pressable}
  ${focusRing}
`
