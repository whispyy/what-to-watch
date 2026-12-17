import type { LibraryItem, Recommendation } from '@wtw/core'
import { Chip, Colors, Icon, IconButton, Media, Metrics, ProgressBar, Typography } from '@wtw/ui'
import { memo, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { MoodButton } from '../moods/MoodButton.tsx'
import { useSound } from '../player/SoundContext.tsx'
import { initialTeaserStatus, TeaserSwitch } from '../player/TeaserSwitch.tsx'
import { type TeaserSide, type TeaserStatus, TrailerPlayer } from '../player/TrailerPlayer.tsx'
import { metaParts, reasonText } from '../recommendations/format.ts'
import { PlayButton } from '../watch/PlayButton.tsx'

interface FeedItemProps {
  item: LibraryItem
  recommendation: Recommendation
  active: boolean
  index: number
  onNotInterested: (item: LibraryItem) => void
  /** Opens the feed's mood sheet; absent when the library offers no moods. Must be stable (the card is memoized). */
  onOpenMoods?: () => void
}

/**
 * One full-screen card of the vertical feed (D10). Layout keeps every control outside the 16:9 video box,
 * as YouTube's terms require, with the actions in the thumb zone.
 */
export const FeedItem = memo(function FeedItem(props: FeedItemProps) {
  const { item, recommendation, active, index, onNotInterested, onOpenMoods } = props
  const { t } = useI18n()
  const artwork = useArtwork()
  const { muted, toggle } = useSound()
  const [progress, setProgress] = useState(0)
  const [side, setSide] = useState<TeaserSide>('trailer')
  const [teaser, setTeaser] = useState<TeaserStatus>(() =>
    initialTeaserStatus(item.trailers.localCount > 0 || item.trailers.youtube.length > 0),
  )
  const backdrop = artwork.backdrop(item, 960)
  const bothSides = teaser.trailer && teaser.scene

  return (
    <Card data-index={index} aria-roledescription={t('feed.label')} aria-label={item.title}>
      <Ambient
        aria-hidden
        style={backdrop ? { backgroundImage: `url("${backdrop}")` } : undefined}
      />
      <TopBar>
        {bothSides ? (
          <TeaserSwitch
            status={teaser}
            kind={item.kind}
            variant="glass"
            sizing="content"
            onSelect={(next) => {
              setProgress(0)
              setSide(next)
            }}
          />
        ) : teaser.playing && teaser.side === 'scene' ? (
          // No trailer to switch to: still say honestly that this is the film itself.
          <Chip>{item.kind === 'series' ? t('feed.sceneSeries') : t('feed.sceneMovie')}</Chip>
        ) : (
          <span />
        )}
        <TopActions>
          {onOpenMoods && <MoodButton onOpen={onOpenMoods} />}
          <IconButton
            icon={muted ? 'volumeOff' : 'volume'}
            label={muted ? t('feed.unmute') : t('feed.mute')}
            pressed={!muted}
            variant="glass"
            onClick={toggle}
          />
        </TopActions>
      </TopBar>

      <StageArea>
        <MediaBox>
          <TrailerPlayer
            item={item}
            active={active}
            backdropUrl={backdrop}
            onProgress={setProgress}
            side={side}
            onStatusChange={setTeaser}
          />
        </MediaBox>
      </StageArea>

      <Info>
        <Reason>
          <Icon name="sparkles" size={16} />
          <span>{reasonText(t, recommendation.reason)}</span>
        </Reason>
        <Title>{item.title}</Title>
        <Meta>
          {metaParts(t, item).join(' · ')}
          {item.communityRating !== undefined && (
            <Rating>
              <Icon name="star" size={14} />
              {item.communityRating.toFixed(1)}
            </Rating>
          )}
        </Meta>
        {item.genres.length > 0 && (
          <Genres>
            {item.genres.slice(0, 3).map((genre) => (
              <Chip key={genre}>{genre}</Chip>
            ))}
          </Genres>
        )}
        {item.overview && <Overview>{item.overview}</Overview>}
        <Actions>
          <PlayButton item={item} size="lg" />
          <IconButton
            icon="eyeOff"
            label={t('feed.notInterested')}
            variant="surface"
            size="lg"
            onClick={() => onNotInterested(item)}
          />
          <IconButton
            icon="info"
            label={t('feed.details')}
            variant="surface"
            size="lg"
            onClick={() => navigate(`/title/${item.id}`)}
          />
        </Actions>
        <ProgressBar value={active ? progress : 0} label={t('feed.label')} size="thin" />
      </Info>
    </Card>
  )
})

const Card = styled.article`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  isolation: isolate;
  scroll-snap-align: start;
  scroll-snap-stop: always;
  background: ${Colors.canvas};
`

/** Blurred, darkened backdrop filling the card around the video box. */
const Ambient = styled.div`
  position: absolute;
  inset: -40px;
  z-index: -1;
  background-color: ${Colors.surface.low};
  background-position: center;
  background-size: cover;
  filter: blur(36px) brightness(0.45) saturate(1.2);
  transform: translateZ(0);
`

/** Mood and sound buttons side by side. */
const TOP_ACTIONS_MIN = `calc(${Metrics.control.md} * 2 + ${Metrics.space.sm})`

/** Switch or scene tag on the left, mood and sound on the right: one row, so nothing can overlap. */
const TopBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${Metrics.space.md};
  padding: calc(${Metrics.space.md} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.md};

  /* The switch keeps its size; only a screen too narrow for it and two round buttons makes it truncate. */
  & > :first-child {
    flex-shrink: 0;
    min-width: 0;
    max-width: calc(100% - ${TOP_ACTIONS_MIN} - ${Metrics.space.md});
  }
`

/** Takes what the switch leaves (a long mood name truncates), never less than two round buttons. */
const TopActions = styled.div`
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  justify-content: flex-end;
  gap: ${Metrics.space.sm};
  min-width: ${TOP_ACTIONS_MIN};

  & > :last-child {
    flex-shrink: 0;
  }
`

const StageArea = styled.div`
  display: flex;
  flex: 1;
  align-items: center;
  min-height: 0;
`

const MediaBox = styled.div`
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 100%;
  overflow: hidden;

  ${Media.md} {
    border-radius: ${Metrics.space.md};
  }
`

const Info = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
  padding: ${Metrics.space.lg} ${Metrics.layout.gutter} ${Metrics.space.lg};
  background: ${Colors.gradient.mediaBottom};
`

const Reason = styled.p`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.xs};
  color: ${Colors.accent.text};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`

const Title = styled.h2`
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
  gap: ${Metrics.space.sm};
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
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

const Overview = styled.p`
  display: -webkit-box;
  overflow: hidden;
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
`

const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.md};
  margin-top: ${Metrics.space.xs};

  & > a:first-child {
    flex: 1;
  }
`
