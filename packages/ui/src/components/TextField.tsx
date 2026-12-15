import { type ComponentPropsWithRef, useId } from 'react'
import styled from 'styled-components'
import { focusRing, visuallyHidden } from '../styles.ts'
import { Colors, Metrics, Radii, Typography } from '../tokens.ts'
import { Icon, type IconName } from './Icon.tsx'

interface TextFieldProps extends Omit<ComponentPropsWithRef<'input'>, 'id'> {
  label: string
  /** Visually hide the label (it stays available to assistive tech). */
  hideLabel?: boolean
  hint?: string
  error?: string
  icon?: IconName
}

export function TextField(props: TextFieldProps) {
  const { label, hideLabel = false, hint, error, icon, ...inputProps } = props
  const id = useId()
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  return (
    <Field>
      <Label htmlFor={id} $hidden={hideLabel}>
        {label}
      </Label>
      <InputWrap $invalid={Boolean(error)}>
        {icon && <Icon name={icon} size={20} />}
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...inputProps}
        />
      </InputWrap>
      {error ? (
        <Message id={`${id}-error`} role="alert" $error>
          {error}
        </Message>
      ) : (
        hint && <Message id={`${id}-hint`}>{hint}</Message>
      )}
    </Field>
  )
}

const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
`

const Label = styled.label<{ $hidden: boolean }>`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.medium};
  ${(p) => p.$hidden && visuallyHidden}
`

const InputWrap = styled.div<{ $invalid: boolean }>`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.sm};
  height: ${Metrics.control.lg};
  padding: 0 ${Metrics.space.lg};
  border: 1px solid ${(p) => (p.$invalid ? Colors.status.danger : Colors.border.subtle)};
  border-radius: ${Radii.md};
  background: ${Colors.surface.low};
  color: ${Colors.text.tertiary};

  &:focus-within {
    border-color: ${Colors.accent.base};
  }
`

const Input = styled.input`
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: ${Colors.text.primary};
  /* 16px minimum prevents iOS Safari from zooming into the field. */
  font-size: ${Typography.size.callout};

  &::placeholder {
    color: ${Colors.text.tertiary};
  }

  ${focusRing}
  &:focus-visible {
    outline: none;
  }
`

const Message = styled.p<{ $error?: boolean }>`
  color: ${(p) => (p.$error ? Colors.status.danger : Colors.text.tertiary)};
  font-size: ${Typography.size.footnote};
`
