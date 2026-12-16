import type { PlaybackSession } from '@wtw/core'
import { Colors, Metrics, OptionList, Sheet, Typography } from '@wtw/ui'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'

interface TrackSheetProps {
  open: boolean
  onClose: () => void
  session: PlaybackSession
  activeSubtitle: number
  onAudio: (index: number) => void
  onSubtitle: (index: number) => void
}

/** Audio and subtitle choice. Subtitle side files switch instantly; audio and burned-in subtitles restart the stream. */
export function TrackSheet(props: TrackSheetProps) {
  const { open, onClose, session, activeSubtitle, onAudio, onSubtitle } = props
  const { t } = useI18n()
  return (
    <Sheet open={open} onClose={onClose} title={t('player.tracks')} closeLabel={t('common.close')}>
      <Sections>
        {session.audioTracks.length > 1 && (
          <section>
            <SectionTitle>{t('player.audio')}</SectionTitle>
            <OptionList
              label={t('player.audio')}
              value={String(session.audioStreamIndex ?? '')}
              onChange={(value) => onAudio(Number(value))}
              options={session.audioTracks.map((track) => ({
                value: String(track.index),
                label: track.label,
              }))}
            />
          </section>
        )}
        <section>
          <SectionTitle>{t('player.subtitles')}</SectionTitle>
          <OptionList
            label={t('player.subtitles')}
            value={String(activeSubtitle)}
            onChange={(value) => onSubtitle(Number(value))}
            options={[
              { value: '-1', label: t('player.subtitlesOff') },
              ...session.subtitleTracks.map((track) => ({
                value: String(track.index),
                label: track.isForced ? `${track.label} (${t('player.forced')})` : track.label,
                description: track.delivery === 'burn-in' ? t('player.burnIn') : undefined,
              })),
            ]}
          />
        </section>
        <Method>
          {session.playMethod === 'Transcode'
            ? t('player.methodTranscode')
            : t('player.methodDirect')}
        </Method>
      </Sections>
    </Sheet>
  )
}

const Sections = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Metrics.space.xl};
`

const SectionTitle = styled.h3`
  margin-bottom: ${Metrics.space.sm};
  color: ${Colors.text.primary};
  font-size: ${Typography.size.callout};
  font-weight: ${Typography.weight.semibold};
`

const Method = styled.p`
  color: ${Colors.text.tertiary};
  font-size: ${Typography.size.caption};
`
