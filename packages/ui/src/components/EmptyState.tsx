import type { ReactNode } from 'react'
import styled from 'styled-components'
import { Colors, Metrics, Radii, Typography } from '../tokens.ts'
import { Icon, type IconName } from './Icon.tsx'

interface EmptyStateProps {
  title: string
  description?: string
  icon?: IconName
  action?: ReactNode
}

export function EmptyState(props: EmptyStateProps) {
  const { title, description, icon, action } = props
  return (
    <Wrapper>
      {icon && (
        <IconCircle>
          <Icon name={icon} size={28} />
        </IconCircle>
      )}
      <Title>{title}</Title>
      {description && <Description>{description}</Description>}
      {action && <Action>{action}</Action>}
    </Wrapper>
  )
}

const Wrapper = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.sm};
  max-width: ${Metrics.layout.narrow};
  margin: 0 auto;
  padding: ${Metrics.space.xxxl} ${Metrics.layout.gutter};
  text-align: center;
`

const IconCircle = styled.div`
  display: grid;
  place-items: center;
  width: ${Metrics.space.huge};
  height: ${Metrics.space.huge};
  margin-bottom: ${Metrics.space.sm};
  border-radius: ${Radii.pill};
  background: ${Colors.surface.mid};
  color: ${Colors.accent.text};
`

const Title = styled.h2`
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
  line-height: ${Typography.lineHeight.snug};
`

const Description = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.body};
`

const Action = styled.div`
  margin-top: ${Metrics.space.md};
`
