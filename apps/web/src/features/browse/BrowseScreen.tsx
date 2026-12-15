import type { LibraryItem, Recommendation } from '@wtw/core'
import {
  Button,
  Colors,
  EmptyState,
  Icon,
  KenBurnsImage,
  LinkButton,
  Media,
  Metrics,
  PosterCard,
  Radii,
  Rail,
  Skeleton,
  Typography,
} from '@wtw/ui'
import type { ReactNode } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import {
  errorText,
  metaParts,
  progressOf,
  reasonText,
  rowTitle,
} from '../recommendations/format.ts'
import { useRecommendations } from '../recommendations/useRecommendations.ts'
import { HoverPreviewProvider, useHoverPreview } from './HoverPreview.tsx'

/** "Browse": HolyArrs-style hero billboard plus recommendation rails (D10). */
export function BrowseScreen() {
  const { t } = useI18n()
  const artwork = useArtwork()
  const { output, itemsById, isLoading, error, refetch } = useRecommendations()

  if (isLoading) return <BrowseSkeleton />
  if (error && !output) {
    return (
      <EmptyState
        icon="info"
        title={errorText(t, error)}
        action={
          <Button variant="secondary" onClick={() => void refetch()}>
            {t('common.retry')}
          </Button>
        }
      />
    )
  }

  const heroRec = output?.feed[0]
  const hero = heroRec ? itemsById.get(heroRec.itemId) : undefined

  return (
    <HoverPreviewProvider>
      <Page>
        {hero && heroRec && <Hero item={hero} recommendation={heroRec} />}
        {output?.rows.map((row) => (
          <Rail
            key={row.id}
            title={rowTitle(t, row)}
            variant={row.kind === 'continue' ? 'wide' : 'poster'}
          >
            {row.items.map((rec) => {
              const item = itemsById.get(rec.itemId)
              if (!item) return null
              const wide = row.kind === 'continue'
              return (
                <HoverTarget key={rec.itemId} item={item} recommendation={rec}>
                  <PosterCard
                    title={item.title}
                    subtitle={wide ? undefined : item.year ? String(item.year) : undefined}
                    imageUrl={wide ? artwork.backdrop(item, 320) : artwork.poster(item, 180)}
                    aspect={wide ? 'wide' : 'poster'}
                    progress={wide ? progressOf(item) : undefined}
                    progressLabel={t('title.progress')}
                    onSelect={() => navigate(`/title/${item.id}`)}
                  />
                </HoverTarget>
              )
            })}
          </Rail>
        ))}
      </Page>
    </HoverPreviewProvider>
  )
}

/** Hover zone around a card: opens the desktop preview after a short rest (mouse only). */
function HoverTarget(props: {
  item: LibraryItem
  recommendation: Recommendation
  children: ReactNode
}) {
  const { item, recommendation, children } = props
  const preview = useHoverPreview()
  return <div {...preview.bind(item, recommendation)}>{children}</div>
}

function Hero(props: { item: LibraryItem; recommendation: Recommendation }) {
  const { item, recommendation } = props
  const { t } = useI18n()
  const artwork = useArtwork()
  return (
    <HeroCard>
      <KenBurnsImage src={artwork.backdrop(item, 1280)} />
      <HeroShade aria-hidden />
      <HeroContent>
        <HeroReason>
          <Icon name="sparkles" size={16} />
          {reasonText(t, recommendation.reason)}
        </HeroReason>
        <HeroTitle>{item.title}</HeroTitle>
        <HeroMeta>{metaParts(t, item).join(' · ')}</HeroMeta>
        <HeroActions>
          <LinkButton
            href={artwork.playUrl(item)}
            target="_blank"
            rel="noopener noreferrer"
            icon="play"
          >
            {t('feed.play')}
          </LinkButton>
          <Button variant="glass" icon="info" onClick={() => navigate(`/title/${item.id}`)}>
            {t('feed.details')}
          </Button>
        </HeroActions>
      </HeroContent>
    </HeroCard>
  )
}

function BrowseSkeleton() {
  const { t } = useI18n()
  return (
    <Page aria-busy="true" aria-label={t('feed.loadingLibrary')}>
      <HeroSlot>
        <Skeleton aspectRatio="4 / 5" radius="xxl" />
      </HeroSlot>
      <SkeletonRow>
        {['a', 'b', 'c'].map((key) => (
          <Skeleton key={key} aspectRatio="2 / 3" radius="lg" />
        ))}
      </SkeletonRow>
    </Page>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
  padding: calc(${Metrics.space.lg} + env(safe-area-inset-top)) 0 ${Metrics.space.xxl};
`

const HeroCard = styled.section`
  position: relative;
  overflow: hidden;
  isolation: isolate;
  margin: 0 ${Metrics.layout.gutter};
  aspect-ratio: 4 / 5;
  border-radius: ${Radii.xxl};
  background: ${Colors.surface.low};

  ${Media.md} {
    aspect-ratio: 16 / 7;
    max-height: 70dvh;
  }
`

const HeroShade = styled.div`
  position: absolute;
  inset: 0;
  background: ${Colors.gradient.mediaBottom};
`

const HeroContent = styled.div`
  position: absolute;
  inset: auto 0 0 0;
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
  padding: ${Metrics.space.xl};
`

const HeroReason = styled.p`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.xs};
  color: ${Colors.accent.text};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
`

const HeroTitle = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
  line-height: ${Typography.lineHeight.tight};
  letter-spacing: ${Typography.tracking.tight};

  ${Media.md} {
    font-size: ${Typography.size.display};
  }
`

const HeroMeta = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const HeroActions = styled.div`
  display: flex;
  gap: ${Metrics.space.md};
  margin-top: ${Metrics.space.sm};
`

const HeroSlot = styled.div`
  padding: 0 ${Metrics.layout.gutter};
`

const SkeletonRow = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: ${Metrics.space.md};
  padding: 0 ${Metrics.layout.gutter};
`
