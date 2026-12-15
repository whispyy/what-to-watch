import type { ComponentPropsWithRef } from 'react'
import styled, { css, type RuleSet } from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Effects, Media, Metrics, Radii } from '../tokens.ts'
import { Icon, type IconName } from './Icon.tsx'

export type IconButtonVariant = 'glass' | 'surface' | 'ghost'
export type IconButtonSize = 'sm' | 'md' | 'lg'

interface IconButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children' | 'aria-label'> {
  icon: IconName
  /** Required: an icon-only button needs an accessible name. */
  label: string
  variant?: IconButtonVariant
  size?: IconButtonSize
  /** Toggle buttons (mute, add to list) expose their state via aria-pressed. */
  pressed?: boolean
}

const ICON_SIZE: Record<IconButtonSize, number> = { sm: 18, md: 22, lg: 26 }

export function IconButton(props: IconButtonProps) {
  const { icon, label, variant = 'surface', size = 'md', pressed, type = 'button', ...rest } = props
  return (
    <StyledIconButton
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      $variant={variant}
      $size={size}
      {...rest}
    >
      <Icon name={icon} size={ICON_SIZE[size]} />
    </StyledIconButton>
  )
}

const VARIANTS: Record<IconButtonVariant, RuleSet<object>> = {
  glass: css`
    background: ${Colors.glass.onMedia};
    color: ${Colors.text.onMedia};
    -webkit-backdrop-filter: ${Effects.glassBlur};
    backdrop-filter: ${Effects.glassBlur};
    ${Media.hover} {
      &:hover:not(:disabled) {
        background: ${Colors.glass.onMediaHover};
      }
    }
  `,
  surface: css`
    background: ${Colors.surface.high};
    color: ${Colors.text.primary};
    ${Media.hover} {
      &:hover:not(:disabled) {
        background: ${Colors.border.strong};
      }
    }
  `,
  ghost: css`
    background: transparent;
    color: ${Colors.text.secondary};
    ${Media.hover} {
      &:hover:not(:disabled) {
        color: ${Colors.text.primary};
        background: ${Colors.surface.mid};
      }
    }
  `,
}

const SIZES: Record<IconButtonSize, string> = {
  sm: Metrics.control.sm,
  md: Metrics.control.md,
  lg: Metrics.control.xl,
}

const StyledIconButton = styled.button<{ $variant: IconButtonVariant; $size: IconButtonSize }>`
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  width: ${(p) => SIZES[p.$size]};
  height: ${(p) => SIZES[p.$size]};
  padding: 0;
  border: none;
  border-radius: ${Radii.pill};
  ${pressable}
  ${focusRing}
  ${(p) => VARIANTS[p.$variant]}

  &[aria-pressed='true'] {
    color: ${Colors.accent.text};
  }
`
