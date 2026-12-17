import type { ComponentPropsWithRef, ReactNode } from 'react'
import styled, { css, type RuleSet } from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Effects, Media, Metrics, Radii, Typography } from '../tokens.ts'
import { Icon, type IconName } from './Icon.tsx'

export type ButtonVariant = 'primary' | 'secondary' | 'glass' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

interface ButtonProps extends Omit<ComponentPropsWithRef<'button'>, 'children'> {
  children: ReactNode
  /** `primary` = the one main action (Play). `glass` = on top of artwork/video. */
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: IconName
  fullWidth?: boolean
}

const ICON_SIZE: Record<ButtonSize, number> = { sm: 16, md: 20, lg: 22 }

export function Button(props: ButtonProps) {
  const {
    children,
    variant = 'primary',
    size = 'md',
    icon,
    fullWidth = false,
    type = 'button',
    ...rest
  } = props

  return (
    <StyledButton type={type} $variant={variant} $size={size} $fullWidth={fullWidth} {...rest}>
      {icon && <Icon name={icon} size={ICON_SIZE[size]} />}
      <span>{children}</span>
    </StyledButton>
  )
}

interface LinkButtonProps extends Omit<ComponentPropsWithRef<'a'>, 'children'> {
  children: ReactNode
  href: string
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: IconName
  fullWidth?: boolean
}

/** A real link (navigation, new tab) that looks like a Button, e.g. "Play in Jellyfin". */
export function LinkButton(props: LinkButtonProps) {
  const { children, variant = 'primary', size = 'md', icon, fullWidth = false, ...rest } = props
  return (
    <StyledButton as="a" $variant={variant} $size={size} $fullWidth={fullWidth} {...rest}>
      {icon && <Icon name={icon} size={ICON_SIZE[size]} />}
      <span>{children}</span>
    </StyledButton>
  )
}

const VARIANTS: Record<ButtonVariant, RuleSet<object>> = {
  primary: css`
    background: ${Colors.accent.fill};
    color: ${Colors.text.onAccent};
    ${Media.hover} {
      &:hover:not(:disabled) {
        background: ${Colors.accent.fillHover};
      }
    }
    &:active:not(:disabled) {
      background: ${Colors.accent.fillPressed};
    }
  `,
  secondary: css`
    background: ${Colors.surface.high};
    color: ${Colors.text.primary};
    ${Media.hover} {
      &:hover:not(:disabled) {
        background: ${Colors.border.strong};
      }
    }
  `,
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

const SIZES: Record<ButtonSize, RuleSet<object>> = {
  sm: css`
    height: ${Metrics.control.sm};
    padding: 0 ${Metrics.space.md};
    font-size: ${Typography.size.footnote};
    gap: ${Metrics.space.xs};
  `,
  md: css`
    height: ${Metrics.control.md};
    padding: 0 ${Metrics.space.lg};
    font-size: ${Typography.size.body};
    gap: ${Metrics.space.sm};
  `,
  lg: css`
    height: ${Metrics.control.lg};
    padding: 0 ${Metrics.space.xl};
    font-size: ${Typography.size.callout};
    gap: ${Metrics.space.sm};
  `,
}

const StyledButton = styled.button<{
  $variant: ButtonVariant
  $size: ButtonSize
  $fullWidth: boolean
}>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: ${(p) => (p.$fullWidth ? '100%' : 'auto')};
  border: none;
  border-radius: ${Radii.pill};
  font-weight: ${Typography.weight.semibold};
  letter-spacing: ${Typography.tracking.normal};
  white-space: nowrap;
  text-decoration: none;
  ${pressable}
  ${focusRing}
  ${(p) => SIZES[p.$size]}

  /* In a tight row the label truncates; the icon never collapses. */
  & > svg {
    flex-shrink: 0;
  }

  & > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  ${(p) => VARIANTS[p.$variant]}
`
