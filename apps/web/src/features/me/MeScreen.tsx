import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Button,
  Chip,
  Colors,
  Metrics,
  Radii,
  SegmentedControl,
  Sheet,
  Switch,
  Typography,
} from '@wtw/ui'
import { useState } from 'react'
import styled from 'styled-components'
import { Api } from '../../api/endpoints.ts'
import { queryKeys } from '../../api/queries.ts'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { LOCALES } from '../../i18n/types.ts'
import { idbDelete } from '../../lib/idb.ts'
import { useLibrary } from '../library/useLibrary.ts'
import {
  type PlayDestination,
  QUALITY_OPTIONS,
  type QualityCap,
  setPlayIn,
  setQualityCap,
  setYoutubeAuto,
  usePlayIn,
  useQualityCap,
  useYoutubeAuto,
} from '../player/playbackPrefs.ts'
import { usePrefs, useSetLiked } from '../prefs/usePrefs.ts'
import { useInstallOption } from '../pwa/install.ts'
import { useSession } from '../session/SessionContext.tsx'
import { TastePicker } from '../taste/TastePicker.tsx'
import { RecommendationCheck } from './RecommendationCheck.tsx'

export function MeScreen() {
  const { t, locale, setLocale } = useI18n()
  const { session, config } = useSession()
  const queryClient = useQueryClient()
  const install = useInstallOption()
  const youtubeAuto = useYoutubeAuto()
  const playIn = usePlayIn()
  const library = useLibrary()
  const liked = usePrefs().data?.liked ?? []
  const setLiked = useSetLiked()
  const [tasteOpen, setTasteOpen] = useState(false)
  const quality = useQualityCap()

  const signOut = useMutation({
    mutationFn: Api.logout,
    onSettled: async () => {
      // Order matters: flip the session first so the gate unmounts the signed-in screens (and their query
      // observers); only then drop the user's cached data. Removing an observed query would strand its observer.
      queryClient.setQueryData(queryKeys.session, null)
      queryClient.removeQueries({
        predicate: (query) => !['config', 'session'].includes(String(query.queryKey[0])),
      })
      // The library snapshot is personal: don't leave it on a shared device.
      await idbDelete(`library:${session.server.id}:${session.user.id}`)
    },
  })

  return (
    <Page>
      <Heading>{t('me.title')}</Heading>

      <Card>
        <List>
          <Item>
            <dt>{t('me.signedInAs')}</dt>
            <dd>{session.user.name}</dd>
          </Item>
          <Item>
            <dt>{t('me.server')}</dt>
            <dd>{session.server.name}</dd>
          </Item>
        </List>
        <Button
          variant="secondary"
          fullWidth
          disabled={signOut.isPending}
          onClick={() => signOut.mutate()}
        >
          {t('me.signOut')}
        </Button>
      </Card>

      {(install.kind === 'prompt' || install.kind === 'ios') && (
        <Section aria-labelledby="me-install">
          <SectionTitle id="me-install">{t('me.installTitle')}</SectionTitle>
          <Card>
            <Muted>{install.kind === 'ios' ? t('me.installIos') : t('me.installHint')}</Muted>
            {install.kind === 'prompt' && (
              <Button icon="plus" fullWidth onClick={() => void install.install()}>
                {t('me.installButton')}
              </Button>
            )}
          </Card>
        </Section>
      )}

      <Section aria-labelledby="me-language">
        <SectionTitle id="me-language">{t('me.language')}</SectionTitle>
        <Row>
          {LOCALES.map((code) => (
            <Chip key={code} selected={locale === code} onClick={() => setLocale(code)}>
              {t(`language.${code}`)}
            </Chip>
          ))}
        </Row>
      </Section>

      <Section aria-labelledby="me-taste">
        <SectionTitle id="me-taste">{t('me.taste')}</SectionTitle>
        <Card>
          <Muted>
            {liked.length > 0 ? t('me.tasteHint', { count: liked.length }) : t('me.tasteNone')}
          </Muted>
          <Button variant="secondary" icon="heart" onClick={() => setTasteOpen(true)}>
            {t('me.tasteButton')}
          </Button>
          {config.features.related && <Muted>{t('me.trakt')}</Muted>}
        </Card>
        <Sheet
          open={tasteOpen}
          onClose={() => setTasteOpen(false)}
          title={t('me.tasteButton')}
          closeLabel={t('common.close')}
        >
          {library.data && (
            <TastePicker
              items={library.data}
              initial={liked}
              busy={setLiked.isPending}
              onDone={(ids) => {
                setLiked.mutate(ids)
                setTasteOpen(false)
              }}
            />
          )}
        </Sheet>
      </Section>

      <Section aria-labelledby="me-check">
        <SectionTitle id="me-check">{t('me.checkTitle')}</SectionTitle>
        <RecommendationCheck />
      </Section>

      <Section aria-labelledby="me-playback">
        <SectionTitle id="me-playback">{t('me.playback')}</SectionTitle>
        <Card>
          <Setting>
            <SettingLabel>{t('me.playIn')}</SettingLabel>
            <SegmentedControl<PlayDestination>
              label={t('me.playIn')}
              value={playIn}
              onChange={setPlayIn}
              segments={[
                { value: 'app', label: t('me.playInApp') },
                { value: 'jellyfin', label: t('me.playInJellyfin') },
              ]}
            />
          </Setting>
          {playIn === 'app' && (
            <Setting>
              <SettingLabel>{t('me.quality')}</SettingLabel>
              <SegmentedControl
                label={t('me.quality')}
                value={String(quality)}
                onChange={(value) => setQualityCap(Number(value) as QualityCap)}
                segments={QUALITY_OPTIONS.map((bitrate) => ({
                  value: String(bitrate),
                  label: bitrate === 0 ? t('me.qualityAuto') : `${bitrate / 1_000_000} Mb/s`,
                }))}
              />
              <Muted>{t('me.qualityHint')}</Muted>
            </Setting>
          )}
        </Card>
      </Section>

      <Section aria-labelledby="me-privacy">
        <SectionTitle id="me-privacy">{t('me.privacy')}</SectionTitle>
        <Card>
          <Switch
            checked={youtubeAuto}
            onChange={setYoutubeAuto}
            label={t('me.youtubeAuto')}
            description={t('me.youtubeAutoHint')}
          />
        </Card>
      </Section>

      <Section aria-labelledby="me-deployment">
        <SectionTitle id="me-deployment">{t('me.deployment')}</SectionTitle>
        <Card>
          <List>
            <Item>
              <dt>{t('me.target')}</dt>
              <dd>{config.target}</dd>
            </Item>
            <Item>
              <dt>{t('me.mediaMode')}</dt>
              <dd>{config.mediaMode === 'proxy' ? t('me.mediaProxy') : t('me.mediaDirect')}</dd>
            </Item>
            <Item>
              <dt>{t('me.version')}</dt>
              <dd>{config.version}</dd>
            </Item>
          </List>
        </Card>
      </Section>

      {import.meta.env.DEV && (
        <Button variant="ghost" icon="grid" onClick={() => window.location.assign('/playground')}>
          {t('me.playground')}
        </Button>
      )}
    </Page>
  )
}

const Page = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
  max-width: 640px;
  padding: calc(${Metrics.space.xl} + env(safe-area-inset-top)) ${Metrics.layout.gutter} ${Metrics.space.xl};
`

const Heading = styled.h1`
  font-size: ${Typography.size.title1};
  font-weight: ${Typography.weight.bold};
  letter-spacing: ${Typography.tracking.tight};
`

const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
`

const SectionTitle = styled.h2`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  letter-spacing: ${Typography.tracking.wide};
  text-transform: uppercase;
`

const Muted = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Setting = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.sm};
`

const SettingLabel = styled.p`
  font-weight: ${Typography.weight.medium};
`

const Row = styled.div`
  display: flex;
  gap: ${Metrics.space.sm};
`

const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
  padding: ${Metrics.space.lg};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.low};
`

const List = styled.dl`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.md};
  margin: 0;
`

const Item = styled.div`
  display: flex;
  justify-content: space-between;
  gap: ${Metrics.space.lg};

  dt {
    color: ${Colors.text.secondary};
  }

  dd {
    margin: 0;
    text-align: right;
    overflow-wrap: anywhere;
  }
`
