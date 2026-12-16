import type { MoodId } from '@wtw/core'
import { Chip, Metrics } from '@wtw/ui'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'

/** Horizontal mood filter (D59): "Everything" plus the moods the library has enough unwatched titles for. */
export function MoodChips(props: {
  moods: readonly MoodId[]
  value: MoodId | null
  onChange: (mood: MoodId | null) => void
}) {
  const { moods, value, onChange } = props
  const { t } = useI18n()
  if (moods.length === 0) return null
  return (
    <Track role="group" aria-label={t('moods.label')}>
      <Chip selected={value === null} onClick={() => onChange(null)}>
        {t('moods.all')}
      </Chip>
      {moods.map((mood) => (
        <Chip
          key={mood}
          selected={value === mood}
          onClick={() => onChange(value === mood ? null : mood)}
        >
          {t(`moods.${mood}`)}
        </Chip>
      ))}
    </Track>
  )
}

const Track = styled.div`
  display: flex;
  gap: ${Metrics.space.sm};
  padding: 0 ${Metrics.layout.gutter};
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }

  & > * {
    flex-shrink: 0;
  }
`
