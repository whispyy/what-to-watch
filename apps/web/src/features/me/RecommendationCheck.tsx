import { type EvaluationResult, evaluateRecommender } from '@wtw/core'
import { Button, Colors, Metrics, Radii, Typography } from '@wtw/ui'
import { useState } from 'react'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { useLibrary } from '../library/useLibrary.ts'
import { useRecommendations } from '../recommendations/useRecommendations.ts'
import { useSession } from '../session/SessionContext.tsx'

type CheckState =
  | { status: 'idle' }
  | { status: 'running' }
  | { status: 'done'; result: EvaluationResult | null }

/** On-device replay of the user's recent watches against the recommender (recommender research §7). */
export function RecommendationCheck() {
  const { t } = useI18n()
  const { session } = useSession()
  const library = useLibrary()
  // Same inputs as the live ranking: onboarding picks and "fans also liked" edges.
  const { liked, related } = useRecommendations()
  const [state, setState] = useState<CheckState>({ status: 'idle' })

  function run() {
    if (!library.data) return
    const items = library.data
    setState({ status: 'running' })
    // Let the button repaint before the (up to a second or so) computation.
    window.setTimeout(() => {
      setState({
        status: 'done',
        result: evaluateRecommender(items, session.user.id, { liked, related }),
      })
    }, 50)
  }

  return (
    <Card>
      <Intro>{t('me.checkIntro')}</Intro>
      {state.status === 'done' &&
        (state.result ? (
          <Result role="status">
            <strong>
              {t('me.checkResult', {
                hits: Math.round(state.result.hitRate * state.result.cases),
                cases: state.result.cases,
                k: state.result.k,
              })}
            </strong>
            <span>
              {t('me.checkBaselines', {
                random: Math.round(state.result.randomHitRate * state.result.cases),
                quality: Math.round(state.result.qualityHitRate * state.result.cases),
              })}
            </span>
          </Result>
        ) : (
          <Result role="status">{t('me.checkEmpty')}</Result>
        ))}
      <Button
        variant="secondary"
        fullWidth
        disabled={!library.data || state.status === 'running'}
        onClick={run}
      >
        {state.status === 'running' ? t('me.checkRunning') : t('me.checkRun')}
      </Button>
    </Card>
  )
}

const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.lg};
  padding: ${Metrics.space.lg};
  border: 1px solid ${Colors.border.subtle};
  border-radius: ${Radii.lg};
  background: ${Colors.surface.low};
`

const Intro = styled.p`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
`

const Result = styled.p`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xs};
  font-size: ${Typography.size.body};

  span {
    color: ${Colors.text.secondary};
    font-size: ${Typography.size.footnote};
  }
`
