import { Colors, Media, Metrics, Skeleton, Typography, visuallyHidden } from '@wtw/ui'
import styled from 'styled-components'
import { useI18n } from '../i18n/I18nProvider.tsx'

/** Stable keys for placeholder posters (they have no identity of their own). */
const PLACEHOLDER_IDS = Array.from({ length: 8 }, (_, n) => `placeholder-${n}`)

/** Phase 0: the Browse layout in its loading state (hero + rails), as it will look while the library syncs. */
export function BrowseScreen() {
  const { t } = useI18n()
  return (
    <Page aria-busy="true">
      <LoadingText role="status">{t('browse.loading')}</LoadingText>
      <Hero>
        <Skeleton aspectRatio="4 / 5" radius="xxl" />
      </Hero>
      {[t('browse.railBecause'), t('browse.railRecent')].map((title) => (
        <Rail key={title}>
          <RailTitle>{title}</RailTitle>
          <RailTrack>
            {PLACEHOLDER_IDS.map((id) => (
              <Poster key={id}>
                <Skeleton aspectRatio="2 / 3" radius="lg" />
              </Poster>
            ))}
          </RailTrack>
        </Rail>
      ))}
    </Page>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
  padding: calc(${Metrics.space.lg} + env(safe-area-inset-top)) 0 ${Metrics.space.xl};
`

const LoadingText = styled.span`
  ${visuallyHidden}
`

const Hero = styled.div`
  padding: 0 ${Metrics.layout.gutter};

  ${Media.md} {
    max-width: 960px;

    & > span {
      aspect-ratio: 16 / 7;
    }
  }
`

const Rail = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
`

const RailTitle = styled.h2`
  padding: 0 ${Metrics.layout.gutter};
  color: ${Colors.text.primary};
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
`

const RailTrack = styled.div`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 34%;
  gap: ${Metrics.space.md};
  padding: 0 ${Metrics.layout.gutter};
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  scroll-padding: 0 ${Metrics.layout.gutter};
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  ${Media.md} {
    grid-auto-columns: 160px;
  }
`

const Poster = styled.div`
  scroll-snap-align: start;
`
