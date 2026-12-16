import { useId } from 'react'
import styled from 'styled-components'
import { focusRing } from '../styles.ts'
import { Colors, Metrics, Motion, Radii, Typography } from '../tokens.ts'

interface SwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  description?: string
}

/** On/off setting with its label: an ARIA switch, the whole row is tappable. */
export function Switch(props: SwitchProps) {
  const { checked, onChange, label, description } = props
  const id = useId()
  return (
    <Row>
      <Text>
        <Label id={`${id}-label`}>{label}</Label>
        {description && <Description id={`${id}-description`}>{description}</Description>}
      </Text>
      <Track
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        onClick={() => onChange(!checked)}
      >
        <Thumb aria-hidden />
      </Track>
    </Row>
  )
}

const Row = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Metrics.space.lg};
`

const Text = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxs};
`

const Label = styled.span`
  color: ${Colors.text.primary};
  font-size: ${Typography.size.body};
`

const Description = styled.span`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.footnote};
`

const Thumb = styled.span`
  position: absolute;
  top: 3px;
  left: 3px;
  width: 22px;
  height: 22px;
  border-radius: ${Radii.pill};
  background: ${Colors.text.onAccent};
  transition: transform ${Motion.duration.fast} ${Motion.easing.standard};
`

const Track = styled.button`
  position: relative;
  flex-shrink: 0;
  width: 48px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: ${Radii.pill};
  background: ${Colors.surface.high};
  cursor: pointer;
  transition: background-color ${Motion.duration.fast} ${Motion.easing.standard};
  ${focusRing}

  &[aria-checked='true'] {
    background: ${Colors.accent.fill};

    ${Thumb} {
      transform: translateX(20px);
    }
  }
`
