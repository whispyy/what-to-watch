import { Button, Chip, Colors, Metrics, Radii, Typography } from '@wtw/ui'
import styled from 'styled-components'
import { useAppConfig } from '../hooks/useAppConfig.ts'
import { useI18n } from '../i18n/I18nProvider.tsx'
import { LOCALES } from '../i18n/types.ts'

export function MeScreen() {
  const { t, locale, setLocale } = useI18n()
  const appConfig = useAppConfig()

  return (
    <Page>
      <Heading>{t('me.title')}</Heading>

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

      <Section aria-labelledby="me-deployment">
        <SectionTitle id="me-deployment">{t('me.deployment')}</SectionTitle>
        <Card>
          {appConfig.status === 'loading' && <Muted>{t('me.loading')}</Muted>}
          {appConfig.status === 'error' && <Muted role="alert">{t('me.error')}</Muted>}
          {appConfig.status === 'ready' && (
            <List>
              <Item>
                <dt>{t('me.target')}</dt>
                <dd>{appConfig.config.target}</dd>
              </Item>
              <Item>
                <dt>{t('me.mediaMode')}</dt>
                <dd>
                  {appConfig.config.mediaMode === 'proxy'
                    ? t('me.mediaProxy')
                    : t('me.mediaDirect')}
                </dd>
              </Item>
              <Item>
                <dt>{t('me.server')}</dt>
                <dd>{appConfig.config.lockedServer?.url ?? t('me.serverChosenAtSignIn')}</dd>
              </Item>
              <Item>
                <dt>{t('me.version')}</dt>
                <dd>{appConfig.config.version}</dd>
              </Item>
            </List>
          )}
        </Card>
      </Section>

      {import.meta.env.DEV && (
        <Button
          variant="secondary"
          icon="grid"
          onClick={() => window.location.assign('/playground')}
        >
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

const Row = styled.div`
  display: flex;
  gap: ${Metrics.space.sm};
`

const Card = styled.div`
  padding: ${Metrics.space.lg};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.low};
`

const Muted = styled.p`
  color: ${Colors.text.secondary};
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
  font-size: ${Typography.size.body};

  dt {
    color: ${Colors.text.secondary};
  }

  dd {
    margin: 0;
    text-align: right;
    overflow-wrap: anywhere;
  }
`
