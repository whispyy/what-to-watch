import styled from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Metrics, Radii, Typography } from '../tokens.ts'
import { Icon } from './Icon.tsx'

export interface Option<Value extends string> {
  value: Value
  label: string
  description?: string
}

interface OptionListProps<Value extends string> {
  label: string
  options: ReadonlyArray<Option<Value>>
  value: Value
  onChange: (value: Value) => void
}

/** Single choice in a list (audio and subtitle tracks): a radio group with large rows and a check mark. */
export function OptionList<Value extends string>(props: OptionListProps<Value>) {
  const { label, options, value, onChange } = props
  return (
    <List role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const checked = option.value === value
        return (
          <Row
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            $checked={checked}
            onClick={() => onChange(option.value)}
          >
            <Text>
              <span>{option.label}</span>
              {option.description && <Description>{option.description}</Description>}
            </Text>
            {checked && <Icon name="check" size={20} />}
          </Row>
        )
      })}
    </List>
  )
}

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxs};
`

const Row = styled.button<{ $checked: boolean }>`
  ${pressable}
  ${focusRing}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Metrics.space.md};
  min-height: ${Metrics.control.md};
  padding: ${Metrics.space.sm} ${Metrics.space.md};
  border: none;
  border-radius: ${Radii.md};
  background: ${(p) => (p.$checked ? Colors.accent.soft : 'transparent')};
  color: ${(p) => (p.$checked ? Colors.text.primary : Colors.text.secondary)};
  font: inherit;
  font-size: ${Typography.size.body};
  text-align: left;
  cursor: pointer;

  &:hover {
    background: ${(p) => (p.$checked ? Colors.accent.soft : Colors.surface.mid)};
  }

  svg {
    flex-shrink: 0;
    color: ${Colors.accent.text};
  }
`

const Text = styled.span`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxs};
`

const Description = styled.span`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`
