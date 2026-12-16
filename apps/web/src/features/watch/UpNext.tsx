import type { PlayTarget } from '@wtw/core'
import { Button, Colors, Metrics, Radii, Shadows, Typography } from '@wtw/ui'
import { useEffect, useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'

const COUNTDOWN_SECONDS = 10

/** The next episode, offered in the last 30 s and started automatically 10 s after the end unless cancelled. */
export function UpNext(props: {
  next: PlayTarget
  ended: boolean
  onPlay: () => void
  onCancel: () => void
}) {
  const { next, ended, onPlay, onCancel } = props
  const { t } = useI18n()
  const [seconds, setSeconds] = useState(COUNTDOWN_SECONDS)

  useEffect(() => {
    if (!ended) return
    setSeconds(COUNTDOWN_SECONDS)
    const timer = setInterval(() => setSeconds((value) => value - 1), 1000)
    return () => clearInterval(timer)
  }, [ended])

  useEffect(() => {
    if (ended && seconds <= 0) onPlay()
  }, [ended, seconds, onPlay])

  const label =
    next.season !== undefined && next.episode !== undefined
      ? t('player.episode', { season: next.season, episode: next.episode })
      : null

  return (
    <Card role="dialog" aria-label={t('player.upNext')}>
      <Eyebrow>{t('player.upNext')}</Eyebrow>
      <Title>{[label, next.title].filter(Boolean).join(' · ')}</Title>
      {ended && (
        <Countdown aria-live="polite">
          {t('player.nextIn', { seconds: Math.max(0, seconds) })}
        </Countdown>
      )}
      <Actions>
        <Button icon="skipNext" size="sm" onClick={onPlay}>
          {t('player.playNext')}
        </Button>
        <Button variant="glass" size="sm" onClick={onCancel}>
          {t('player.cancel')}
        </Button>
      </Actions>
    </Card>
  )
}

const Card = styled.div`
  position: absolute;
  right: calc(${Metrics.layout.gutter} + env(safe-area-inset-right));
  bottom: calc(120px + env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
  width: min(340px, calc(100% - 2 * ${Metrics.layout.gutter}));
  padding: ${Metrics.space.lg};
  border: 1px solid ${Colors.border.strong};
  border-radius: ${Radii.lg};
  background: ${Colors.glass.background};
  box-shadow: ${Shadows.lg};
  backdrop-filter: blur(20px);
`

const Eyebrow = styled.p`
  color: ${Colors.accent.text};
  font-size: ${Typography.size.caption};
  font-weight: ${Typography.weight.semibold};
  letter-spacing: ${Typography.tracking.wide};
  text-transform: uppercase;
`

const Title = styled.p`
  font-weight: ${Typography.weight.semibold};
`

const Countdown = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Actions = styled.div`
  display: flex;
  gap: ${Metrics.space.sm};
  margin-top: ${Metrics.space.sm};
`
