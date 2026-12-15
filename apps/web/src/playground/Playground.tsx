import {
  Button,
  type ButtonSize,
  type ButtonVariant,
  Chip,
  Colors,
  EmptyState,
  Icon,
  IconButton,
  type IconButtonVariant,
  iconNames,
  Metrics,
  ProgressBar,
  Radii,
  rawTokens,
  Sheet,
  Skeleton,
  Typography,
} from '@wtw/ui'
import { type ReactNode, useState } from 'react'
import styled from 'styled-components'

/** Dev-only UI kit playground (`/playground`). Excluded from production builds. */

const BUTTON_VARIANTS: ButtonVariant[] = ['primary', 'secondary', 'glass', 'ghost']
const BUTTON_SIZES: ButtonSize[] = ['sm', 'md', 'lg']
const ICON_BUTTON_VARIANTS: IconButtonVariant[] = ['surface', 'glass', 'ghost']
const TYPE_SCALE = Object.keys(rawTokens.font.size) as Array<keyof typeof rawTokens.font.size>

function flattenColors(tree: object, prefix = ''): Array<[string, string]> {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${prefix}${key}`, value]]
      : flattenColors(value, `${prefix}${key}.`),
  )
}

export function Playground() {
  const [sheetOpen, setSheetOpen] = useState(false)
  const [muted, setMuted] = useState(true)
  const [genres, setGenres] = useState<string[]>(['Drama'])
  const [progress, setProgress] = useState(0.35)

  return (
    <Page>
      <header>
        <H1>UI kit playground</H1>
        <Muted>
          Tokens and components of @wtw/ui. Resize to phone width: this kit is mobile-first.
        </Muted>
      </header>

      <Section title="Colors">
        <Swatches>
          {flattenColors(rawTokens.color).map(([name, value]) => (
            <Swatch key={name}>
              <SwatchColor style={{ background: value }} />
              <code>{name}</code>
              <SwatchValue>{value}</SwatchValue>
            </Swatch>
          ))}
        </Swatches>
      </Section>

      <Section title="Typography (Geist)">
        {TYPE_SCALE.map((size) => (
          <TypeSample key={size} style={{ fontSize: Typography.size[size] }}>
            {size} · Dune: Part Two
          </TypeSample>
        ))}
      </Section>

      <Section title="Button">
        {BUTTON_VARIANTS.map((variant) => (
          <Row key={variant} $onMedia={variant === 'glass'}>
            {BUTTON_SIZES.map((size) => (
              <Button
                key={size}
                variant={variant}
                size={size}
                icon={size === 'lg' ? 'play' : undefined}
              >
                {variant} {size}
              </Button>
            ))}
            <Button variant={variant} disabled>
              disabled
            </Button>
          </Row>
        ))}
        <Button fullWidth icon="play" size="lg">
          Full width
        </Button>
      </Section>

      <Section title="IconButton">
        {ICON_BUTTON_VARIANTS.map((variant) => (
          <Row key={variant} $onMedia={variant === 'glass'}>
            <IconButton icon="plus" label="Add" variant={variant} size="sm" />
            <IconButton icon="info" label="Details" variant={variant} />
            <IconButton icon="eyeOff" label="Not interested" variant={variant} size="lg" />
            <IconButton
              icon={muted ? 'volumeOff' : 'volume'}
              label={muted ? 'Unmute' : 'Mute'}
              pressed={!muted}
              variant={variant}
              onClick={() => setMuted((value) => !value)}
            />
          </Row>
        ))}
      </Section>

      <Section title="Chip">
        <Row>
          <Chip>Static</Chip>
          {['Drama', 'Comedy', 'Sci-fi', 'Thriller'].map((genre) => (
            <Chip
              key={genre}
              selected={genres.includes(genre)}
              onClick={() =>
                setGenres((current) =>
                  current.includes(genre)
                    ? current.filter((g) => g !== genre)
                    : [...current, genre],
                )
              }
            >
              {genre}
            </Chip>
          ))}
        </Row>
      </Section>

      <Section title="ProgressBar">
        <ProgressBar value={progress} label="Watched" />
        <ProgressBar value={progress} label="Trailer" size="thin" />
        <Row>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setProgress((v) => Math.max(0, v - 0.1))}
          >
            −10%
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setProgress((v) => Math.min(1, v + 0.1))}
          >
            +10%
          </Button>
        </Row>
      </Section>

      <Section title="Skeleton">
        <SkeletonGrid>
          <Skeleton aspectRatio="2 / 3" radius="lg" />
          <Skeleton aspectRatio="2 / 3" radius="lg" />
          <Skeleton aspectRatio="2 / 3" radius="lg" />
        </SkeletonGrid>
        <Skeleton height="16px" width="60%" radius="xs" />
        <Skeleton height="16px" width="40%" radius="xs" />
      </Section>

      <Section title="Sheet">
        <Button variant="secondary" onClick={() => setSheetOpen(true)}>
          Open sheet
        </Button>
        <Sheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Dune: Part Two"
          closeLabel="Close"
        >
          <p>
            Bottom sheet on phones (drag the handle down), centred dialog on larger screens. Escape,
            the close button and tapping outside all dismiss it.
          </p>
        </Sheet>
      </Section>

      <Section title="EmptyState">
        <EmptyState
          icon="search"
          title="Nothing here yet"
          description="Empty states explain what will appear."
        />
      </Section>

      <Section title={`Icons (${iconNames.length})`}>
        <IconGrid>
          {iconNames.map((name) => (
            <IconCell key={name}>
              <Icon name={name} />
              <code>{name}</code>
            </IconCell>
          ))}
        </IconGrid>
      </Section>
    </Page>
  )
}

function Section(props: { title: string; children: ReactNode }) {
  const { title, children } = props
  return (
    <SectionBox>
      <H2>{title}</H2>
      {children}
    </SectionBox>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxl};
  max-width: 960px;
  margin: 0 auto;
  padding: calc(${Metrics.space.xl} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.huge};
`

const H1 = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
`

const H2 = styled.h2`
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
`

const Muted = styled.p`
  margin-top: ${Metrics.space.xs};
  color: ${Colors.text.secondary};
`

const SectionBox = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
`

const Row = styled.div<{ $onMedia?: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${Metrics.space.sm};
  padding: ${(p) => (p.$onMedia ? Metrics.space.md : '0')};
  border-radius: ${Radii.lg};
  background: ${(p) =>
    p.$onMedia ? 'linear-gradient(135deg, #7c2d12 0%, #4c1d95 60%, #0b0b0d 100%)' : 'transparent'};
`

const Swatches = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: ${Metrics.space.md};
`

const Swatch = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xxs};
  font-size: ${Typography.size.caption};

  code {
    color: ${Colors.text.primary};
  }
`

const SwatchColor = styled.div`
  height: 48px;
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.sm};
`

const SwatchValue = styled.span`
  color: ${Colors.text.tertiary};
  overflow-wrap: anywhere;
`

const TypeSample = styled.p`
  line-height: ${Typography.lineHeight.snug};
`

const SkeletonGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: ${Metrics.space.md};
  max-width: 420px;
`

const IconGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
  gap: ${Metrics.space.sm};
`

const IconCell = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.xs};
  padding: ${Metrics.space.md} ${Metrics.space.xs};
  border-radius: ${Radii.md};
  background: ${Colors.surface.low};
  color: ${Colors.text.primary};
  font-size: ${Typography.size.caption};

  code {
    color: ${Colors.text.secondary};
  }
`
