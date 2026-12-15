import type { ReactNode } from 'react'
import styled from 'styled-components'
import { Colors, Media, Metrics, Typography } from '../tokens.ts'

interface RailProps {
  title: string
  children: ReactNode
  /** Card width: `poster` rails show ~3 cards on a phone, `wide` rails ~1.6. */
  variant?: 'poster' | 'wide'
}

/** Horizontal, snap-scrolling row of cards with a heading. The next card peeks to signal "swipe for more". */
export function Rail(props: RailProps) {
  const { title, children, variant = 'poster' } = props
  return (
    <Section aria-label={title}>
      <Heading>{title}</Heading>
      <Track $variant={variant}>{children}</Track>
    </Section>
  )
}

const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
`

const Heading = styled.h2`
  padding: 0 ${Metrics.layout.gutter};
  color: ${Colors.text.primary};
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
  letter-spacing: ${Typography.tracking.tight};
`

const Track = styled.div<{ $variant: 'poster' | 'wide' }>`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: ${(p) => (p.$variant === 'poster' ? '31%' : '62%')};
  gap: ${Metrics.space.md};
  padding: 0 ${Metrics.layout.gutter} ${Metrics.space.xs};
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-snap-type: x mandatory;
  scroll-padding: 0 ${Metrics.layout.gutter};
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  & > * {
    scroll-snap-align: start;
  }

  ${Media.md} {
    grid-auto-columns: ${(p) => (p.$variant === 'poster' ? '168px' : '320px')};
  }
`
