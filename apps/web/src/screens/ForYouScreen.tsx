import {
  Button,
  Chip,
  Colors,
  Icon,
  IconButton,
  Media,
  Metrics,
  ProgressBar,
  Radii,
  Sheet,
  Typography,
} from '@wtw/ui'
import { useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../i18n/I18nProvider.tsx'

/**
 * Phase 0 preview of the vertical trailer feed (D10): one full-screen item with sample data, to validate the layout,
 * thumb-zone actions and the kit on a real phone. Real items, the trailer player and swiping arrive in Phase 1.
 */

const SAMPLE = {
  title: 'Dune: Part Two',
  year: 2024,
  runtime: '2h 46m',
  rating: 8.5,
  certification: 'PG-13',
  genres: ['Science Fiction', 'Adventure'],
  because: 'Arrival',
  overview:
    'Paul Atreides unites with Chani and the Fremen while seeking revenge against the conspirators who destroyed his family.',
}

export function ForYouScreen() {
  const { t } = useI18n()
  const [muted, setMuted] = useState(true)
  const [inList, setInList] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)

  return (
    <Viewport>
      <FeedItem aria-roledescription="trailer" aria-label={SAMPLE.title}>
        <Art aria-hidden />
        <TopBar>
          <Chip>{t('common.sampleData')}</Chip>
          <IconButton
            icon={muted ? 'volumeOff' : 'volume'}
            label={muted ? t('feed.unmute') : t('feed.mute')}
            pressed={!muted}
            variant="glass"
            onClick={() => setMuted((value) => !value)}
          />
        </TopBar>

        <Overlay>
          <Reason>
            <Icon name="sparkles" size={16} />
            {t('feed.because', { title: SAMPLE.because })}
          </Reason>
          <Title>{SAMPLE.title}</Title>
          <Meta>
            <span>{SAMPLE.year}</span>
            <Dot aria-hidden>·</Dot>
            <span>{SAMPLE.runtime}</span>
            <Dot aria-hidden>·</Dot>
            <Rating>
              <Icon name="star" size={14} />
              {SAMPLE.rating}
            </Rating>
            <Dot aria-hidden>·</Dot>
            <span>{SAMPLE.certification}</span>
          </Meta>
          <Genres>
            {SAMPLE.genres.map((genre) => (
              <Chip key={genre}>{genre}</Chip>
            ))}
          </Genres>
          <Actions>
            <Button icon="play" size="lg">
              {t('feed.play')}
            </Button>
            <IconButton
              icon={inList ? 'check' : 'plus'}
              label={t('feed.addToList')}
              pressed={inList}
              variant="glass"
              size="lg"
              onClick={() => setInList((value) => !value)}
            />
            <IconButton icon="eyeOff" label={t('feed.notInterested')} variant="glass" size="lg" />
            <IconButton
              icon="info"
              label={t('feed.details')}
              variant="glass"
              size="lg"
              onClick={() => setDetailsOpen(true)}
            />
          </Actions>
          <ProgressBar value={0.35} label={t('feed.trailerProgress')} size="thin" />
        </Overlay>
      </FeedItem>

      <Sheet
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title={SAMPLE.title}
        closeLabel={t('common.close')}
      >
        <p>{SAMPLE.overview}</p>
      </Sheet>
    </Viewport>
  )
}

const Viewport = styled.div`
  height: calc(100dvh - ${Metrics.layout.tabBarHeight} - env(safe-area-inset-bottom));

  ${Media.md} {
    height: 100dvh;
    padding: ${Metrics.space.xl};
    display: grid;
    place-items: center;
  }
`

const FeedItem = styled.article`
  position: relative;
  height: 100%;
  overflow: hidden;
  isolation: isolate;
  background: ${Colors.surface.low};

  ${Media.md} {
    width: min(100%, 460px);
    border-radius: ${Radii.xxl};
    border: 1px solid ${Colors.border.subtle};
  }
`

/** Stand-in for the trailer frame: layered gradients, no external image. */
const Art = styled.div`
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    radial-gradient(120% 70% at 70% 20%, rgba(245, 158, 11, 0.55), transparent 60%),
    radial-gradient(90% 60% at 15% 45%, rgba(139, 92, 246, 0.55), transparent 65%),
    radial-gradient(100% 80% at 50% 100%, rgba(30, 27, 75, 0.9), transparent 70%),
    linear-gradient(160deg, #3b2a1a 0%, #1a1426 55%, #0b0b0d 100%);
`

const TopBar = styled.div`
  position: absolute;
  inset: 0 0 auto 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(${Metrics.space.md} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.xl};
  background: ${Colors.gradient.mediaTop};
`

const Overlay = styled.div`
  position: absolute;
  inset: auto 0 0 0;
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
  padding: ${Metrics.space.huge} ${Metrics.layout.gutter} ${Metrics.space.lg};
  background: ${Colors.gradient.mediaBottom};
`

const Reason = styled.p`
  display: inline-flex;
  align-items: center;
  gap: ${Metrics.space.xs};
  color: ${Colors.accent.text};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
`

const Title = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
  line-height: ${Typography.lineHeight.tight};
  letter-spacing: ${Typography.tracking.tight};
  text-wrap: balance;
`

const Meta = styled.p`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${Metrics.space.xs};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Dot = styled.span`
  color: ${Colors.text.tertiary};
`

const Rating = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${Metrics.space.xxs};
  color: ${Colors.status.warning};
  font-weight: ${Typography.weight.semibold};
`

const Genres = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Metrics.space.sm};
`

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.md};
  margin-top: ${Metrics.space.xs};

  & > button:first-child {
    flex: 1;
  }
`
