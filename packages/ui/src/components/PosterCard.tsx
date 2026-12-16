import styled from 'styled-components'
import { focusRing, pressable } from '../styles.ts'
import { Colors, Media, Metrics, Motion, Radii, Shadows, Typography } from '../tokens.ts'
import { Icon } from './Icon.tsx'
import { ProgressBar } from './ProgressBar.tsx'

interface PosterCardProps {
  title: string
  /** Poster (2:3) or thumb (16:9) URL. */
  imageUrl?: string
  subtitle?: string
  aspect?: 'poster' | 'wide'
  /** 0-1 watch progress (Continue watching). */
  progress?: number
  progressLabel?: string
  /** When set, the card is a toggle (multi-select pickers): `aria-pressed` and a check badge. */
  selected?: boolean
  onSelect: () => void
}

/** Tappable title card for rails and grids. Falls back to a typographic placeholder when there is no artwork. */
export function PosterCard(props: PosterCardProps) {
  const {
    title,
    imageUrl,
    subtitle,
    aspect = 'poster',
    progress,
    progressLabel = '',
    selected,
    onSelect,
  } = props
  return (
    <Card
      type="button"
      onClick={onSelect}
      aria-label={subtitle ? `${title}, ${subtitle}` : title}
      aria-pressed={selected}
    >
      <Art $aspect={aspect} $selected={selected === true}>
        {imageUrl ? (
          <img src={imageUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <Placeholder aria-hidden>{title}</Placeholder>
        )}
        {selected && (
          <Check aria-hidden>
            <Icon name="check" size={18} />
          </Check>
        )}
        {progress !== undefined && (
          <ProgressSlot>
            <ProgressBar value={progress} label={progressLabel} size="thin" />
          </ProgressSlot>
        )}
      </Art>
      <Caption aria-hidden>
        <CardTitle>{title}</CardTitle>
        {subtitle && <CardSubtitle>{subtitle}</CardSubtitle>}
      </Caption>
    </Card>
  )
}

const Card = styled.button`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
  width: 100%;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  text-align: left;
  ${pressable}
  ${focusRing}
  &:focus-visible {
    border-radius: ${Radii.lg};
  }
`

const Art = styled.div<{ $aspect: 'poster' | 'wide'; $selected: boolean }>`
  position: relative;
  overflow: hidden;
  aspect-ratio: ${(p) => (p.$aspect === 'poster' ? '2 / 3' : '16 / 9')};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.mid};
  box-shadow: ${Shadows.sm};
  outline: ${(p) => (p.$selected ? `3px solid ${Colors.accent.base}` : 'none')};
  outline-offset: -3px;

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transition: transform ${Motion.duration.slow} ${Motion.easing.standard};
  }

  ${Media.hover} {
    button:hover & img {
      transform: scale(1.04);
    }
  }
`

const Placeholder = styled.span`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-end;
  padding: ${Metrics.space.md};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  line-height: ${Typography.lineHeight.snug};
`

const Check = styled.span`
  position: absolute;
  top: ${Metrics.space.sm};
  right: ${Metrics.space.sm};
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: ${Radii.pill};
  background: ${Colors.accent.fill};
  color: ${Colors.text.onAccent};
  box-shadow: ${Shadows.sm};
`

const ProgressSlot = styled.div`
  position: absolute;
  left: ${Metrics.space.sm};
  right: ${Metrics.space.sm};
  bottom: ${Metrics.space.sm};
`

const Caption = styled.span`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxs};
  min-width: 0;
`

const CardTitle = styled.span`
  overflow: hidden;
  color: ${Colors.text.primary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.medium};
  text-overflow: ellipsis;
  white-space: nowrap;
`

const CardSubtitle = styled.span`
  overflow: hidden;
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
  text-overflow: ellipsis;
  white-space: nowrap;
`
