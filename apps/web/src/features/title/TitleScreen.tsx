import { useQuery } from '@tanstack/react-query'
import type { PersonRef } from '@wtw/core'
import {
  Button,
  Chip,
  Colors,
  EmptyState,
  Icon,
  IconButton,
  LinkButton,
  Media,
  Metrics,
  Radii,
  Skeleton,
  Typography,
} from '@wtw/ui'
import { useState } from 'react'
import styled from 'styled-components'
import { Queries } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { goBack } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { usePlayIn } from '../player/playbackPrefs.ts'
import { useSound } from '../player/SoundContext.tsx'
import { initialTeaserStatus, TeaserSwitch } from '../player/TeaserSwitch.tsx'
import { type TeaserSide, type TeaserStatus, TrailerPlayer } from '../player/TrailerPlayer.tsx'
import { useNotInterested } from '../prefs/usePrefs.ts'
import { metaParts, reasonText } from '../recommendations/format.ts'
import { useRecommendations } from '../recommendations/useRecommendations.ts'
import { PlayButton } from '../watch/PlayButton.tsx'
import { useSetPlayed } from '../watch/useSetPlayed.ts'

/** Title page: hero (backdrop or trailer), metadata, why it was picked, Play/Resume, watched state, cast and credits. */
export function TitleScreen(props: { id: string }) {
  const { id } = props
  const { t } = useI18n()
  const artwork = useArtwork()
  const { muted, toggle } = useSound()
  const { itemsById, output, dismissed, isLoading } = useRecommendations()
  const detail = useQuery(Queries.item(id))
  const notInterested = useNotInterested()
  const setPlayed = useSetPlayed()
  const playIn = usePlayIn()
  /** Which teaser the hero plays (D63); null until one is asked for. */
  const [teaser, setTeaser] = useState<TeaserSide | null>(null)
  const [teaserStatus, setTeaserStatus] = useState<TeaserStatus | null>(null)
  const trailerOn = teaser !== null
  // Series: which episode "Play" starts (in progress, next, or the first).
  const kind = (detail.data?.item ?? itemsById.get(id))?.kind
  const playTarget = useQuery({
    ...Queries.playTarget(id),
    enabled: kind === 'series' && playIn === 'app',
  })

  const item = detail.data?.item ?? itemsById.get(id)
  if (!item) {
    if (isLoading || detail.isPending) return <TitleSkeleton />
    return (
      <EmptyState
        icon="info"
        title={t('title.notFound')}
        action={<Button onClick={() => goBack('/browse')}>{t('common.back')}</Button>}
      />
    )
  }

  const recommendation =
    output?.feed.find((r) => r.itemId === id) ??
    output?.rows.flatMap((r) => r.items).find((r) => r.itemId === id)
  const isDismissed = dismissed.includes(id)
  const hasTrailer = item.trailers.localCount > 0 || item.trailers.youtube.length > 0
  const people = detail.data?.cast ?? item.people
  const cast = people.filter((p) => p.role === 'actor')
  const directors = people.filter((p) => p.role === 'director').map((p) => p.name)
  const writers = people.filter((p) => p.role === 'writer').map((p) => p.name)

  const position = item.kind === 'movie' ? (item.userData.positionMinutes ?? 0) : 0
  const resumable = position > 0 && playIn === 'app'
  const minutesLeft =
    resumable && item.runtimeMinutes ? Math.max(1, item.runtimeMinutes - position) : null
  const episode = playTarget.data
  const episodeLabel =
    episode?.season !== undefined && episode.episode !== undefined
      ? t('player.episode', { season: episode.season, episode: episode.episode })
      : null
  const playLabel = episodeLabel
    ? t(episode && episode.resumeSeconds > 0 ? 'title.resumeEpisode' : 'title.playEpisode', {
        episode: episodeLabel,
      })
    : resumable
      ? t('title.resume')
      : t('feed.play')

  return (
    <Page>
      <TopBar>
        <IconButton
          icon="chevronLeft"
          label={t('common.back')}
          variant="surface"
          onClick={() => goBack('/browse')}
        />
        {trailerOn && (
          <IconButton
            icon={muted ? 'volumeOff' : 'volume'}
            label={muted ? t('feed.unmute') : t('feed.mute')}
            pressed={!muted}
            variant="surface"
            onClick={toggle}
          />
        )}
      </TopBar>

      <MediaBox>
        <TrailerPlayer
          item={item}
          active={trailerOn}
          side={teaser ?? undefined}
          backdropUrl={artwork.backdrop(item, 1280)}
          onStatusChange={setTeaserStatus}
        />
      </MediaBox>

      <Body>
        {recommendation && (
          <Reason>
            <Icon name="sparkles" size={16} />
            {reasonText(t, recommendation.reason)}
          </Reason>
        )}
        <Title>{item.title}</Title>
        {item.originalTitle && <Original>{item.originalTitle}</Original>}
        <Meta>
          {metaParts(t, item).join(' · ')}
          {item.communityRating !== undefined && (
            <Rating>
              <Icon name="star" size={14} />
              {item.communityRating.toFixed(1)}
            </Rating>
          )}
        </Meta>

        <Actions>
          <PlayButton item={item} size="lg">
            {playLabel}
          </PlayButton>
          {resumable && (
            <PlayButton item={item} size="lg" variant="secondary" icon="restart" fromStart>
              {t('title.startOver')}
            </PlayButton>
          )}
          {!trailerOn && !hasTrailer && (
            // Without a trailer, the player shows a scene from the media itself (D6).
            <Button variant="secondary" icon="play" size="lg" onClick={() => setTeaser('scene')}>
              {t('title.previewScene')}
            </Button>
          )}
          {hasTrailer && (
            // Trailer and scene share one row under Play (D63); once one plays, the switch takes their place.
            <TeaserRow>
              {trailerOn ? (
                <TeaserSwitch
                  status={teaserStatus ?? initialTeaserStatus(hasTrailer)}
                  kind={item.kind}
                  onSelect={setTeaser}
                />
              ) : (
                <>
                  <Button variant="secondary" icon="play" onClick={() => setTeaser('trailer')}>
                    {t('teaser.trailer')}
                  </Button>
                  <Button
                    variant="secondary"
                    icon="play"
                    aria-label={
                      item.kind === 'series' ? t('feed.sceneSeries') : t('feed.sceneMovie')
                    }
                    onClick={() => setTeaser('scene')}
                  >
                    {t('teaser.scene')}
                  </Button>
                </>
              )}
            </TeaserRow>
          )}
        </Actions>
        {minutesLeft !== null && (
          <Caption>{t('title.minutesLeft', { minutes: minutesLeft })}</Caption>
        )}
        <SecondaryActions>
          <Button
            variant="ghost"
            size="sm"
            icon={item.userData.played ? 'restart' : 'check'}
            onClick={() => setPlayed.mutate({ id, value: !item.userData.played })}
          >
            {item.userData.played ? t('title.markUnwatched') : t('title.markWatched')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={isDismissed ? 'check' : 'eyeOff'}
            onClick={() => notInterested.mutate({ id, value: !isDismissed })}
          >
            {isDismissed ? t('title.interested') : t('title.notInterested')}
          </Button>
          {playIn === 'app' && (
            <LinkButton
              variant="ghost"
              size="sm"
              icon="external"
              href={artwork.playUrl(item)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t('title.openInJellyfin')}
            </LinkButton>
          )}
        </SecondaryActions>

        {item.genres.length > 0 && (
          <Genres>
            {item.genres.map((genre) => (
              <Chip key={genre}>{genre}</Chip>
            ))}
          </Genres>
        )}
        {item.tagline && <Tagline>{item.tagline}</Tagline>}
        {item.overview && <Overview>{item.overview}</Overview>}

        <Credits>
          {directors.length > 0 && (
            <Credit label={t('title.directedBy')} value={directors.join(', ')} />
          )}
          {writers.length > 0 && <Credit label={t('title.writtenBy')} value={writers.join(', ')} />}
          {item.studios.length > 0 && (
            <Credit label={t('title.studios')} value={item.studios.join(', ')} />
          )}
        </Credits>
      </Body>

      {cast.length > 0 && (
        <CastSection aria-label={t('title.cast')}>
          <SectionTitle>{t('title.cast')}</SectionTitle>
          <CastTrack>
            {cast.map((person) => (
              <CastMember key={person.id} person={person} />
            ))}
          </CastTrack>
        </CastSection>
      )}
    </Page>
  )
}

function Credit(props: { label: string; value: string }) {
  return (
    <CreditRow>
      <dt>{props.label}</dt>
      <dd>{props.value}</dd>
    </CreditRow>
  )
}

function CastMember(props: { person: PersonRef }) {
  const { person } = props
  const artwork = useArtwork()
  const image = artwork.person(person, 96)
  return (
    <Person>
      <Avatar>
        {image ? (
          <img src={image} alt="" loading="lazy" />
        ) : (
          <span aria-hidden>{initials(person.name)}</span>
        )}
      </Avatar>
      <PersonName>{person.name}</PersonName>
      {person.character && <PersonRole>{person.character}</PersonRole>}
    </Person>
  )
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

function TitleSkeleton() {
  return (
    <Page aria-busy="true">
      <TopBar />
      <Skeleton aspectRatio="16 / 9" radius="xs" />
      <Body>
        <Skeleton height="32px" width="70%" radius="sm" />
        <Skeleton height="16px" width="40%" radius="xs" />
        <Skeleton height="52px" width="100%" radius="pill" />
      </Body>
    </Page>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  max-width: 960px;
  margin: 0 auto;
  padding-bottom: ${Metrics.space.xxl};
`

const TopBar = styled.div`
  display: flex;
  justify-content: space-between;
  min-height: calc(${Metrics.control.md} + ${Metrics.space.md} * 2);
  padding: calc(${Metrics.space.md} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.md};
`

const MediaBox = styled.div`
  position: relative;
  aspect-ratio: 16 / 9;
  overflow: hidden;
  background: ${Colors.surface.low};

  ${Media.md} {
    margin: 0 ${Metrics.layout.gutter};
    border-radius: ${Radii.xl};
  }
`

const Body = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: ${Metrics.space.md};
  padding: ${Metrics.space.xl} ${Metrics.layout.gutter} 0;
`

const Reason = styled.p`
  display: flex;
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
`

const Original = styled.p`
  margin-top: calc(-1 * ${Metrics.space.sm});
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.footnote};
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

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Metrics.space.md};
  width: 100%;

  & > * {
    flex: 1;
  }

  ${Media.md} {
    width: auto;
  }
`

/** Its own row on phones (under Play), inline with the other actions from tablet width. */
const TeaserRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.md};
  min-width: 0;
  min-height: ${Metrics.control.md}; /* the switch is shorter than the buttons it replaces: no jump */

  /* && outranks the generic flex rule Actions sets on its children. */
  && {
    flex: 1 1 100%;
  }

  & > * {
    flex: 1 1 auto;
  }

  ${Media.md} {
    && {
      flex: 0 1 auto;
    }
  }
`

const Caption = styled.p`
  margin-top: calc(-1 * ${Metrics.space.xs});
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`

const SecondaryActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Metrics.space.xs};
  margin-left: calc(-1 * ${Metrics.space.sm});
`

const Genres = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${Metrics.space.sm};
`

const Tagline = styled.p`
  color: ${Colors.text.primary};
  font-style: italic;
`

const Overview = styled.p`
  max-width: 65ch;
  color: ${Colors.text.secondary};
  line-height: ${Typography.lineHeight.normal};
`

const Credits = styled.dl`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
  margin: 0;
`

const CreditRow = styled.div`
  display: flex;
  gap: ${Metrics.space.md};
  font-size: ${Typography.size.footnote};

  dt {
    min-width: 96px;
    color: ${Colors.text.tertiary};
  }

  dd {
    margin: 0;
    color: ${Colors.text.secondary};
  }
`

const CastSection = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
  margin-top: ${Metrics.space.xl};
`

const SectionTitle = styled.h2`
  padding: 0 ${Metrics.layout.gutter};
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
`

const CastTrack = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 96px;
  gap: ${Metrics.space.md};
  padding: 0 ${Metrics.layout.gutter};
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
`

const Person = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.xs};
  scroll-snap-align: start;
  text-align: center;
`

const Avatar = styled.div`
  display: grid;
  place-items: center;
  width: 80px;
  height: 80px;
  overflow: hidden;
  border-radius: ${Radii.pill};
  background: ${Colors.surface.mid};
  color: ${Colors.text.secondary};
  font-weight: ${Typography.weight.semibold};

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
`

const PersonName = styled.span`
  font-size: ${Typography.size.caption};
  font-weight: ${Typography.weight.medium};
`

const PersonRole = styled.span`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`
