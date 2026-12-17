import {
  Colors,
  Effects,
  focusRing,
  Icon,
  IconButton,
  Media,
  Metrics,
  pressable,
  Radii,
  Typography,
} from '@wtw/ui'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { setMood, useMood } from './useMoods.ts'

/**
 * The feed's mood control, in each card's top bar next to mute (D59, D63): a glass sparkles button that opens the
 * mood sheet, or the active mood's name with a cross that clears it. Sharing the row with the trailer/scene switch
 * keeps them from ever overlapping; a long mood name truncates on narrow phones.
 */
export function MoodButton(props: { onOpen: () => void }) {
  const { onOpen } = props
  const { t } = useI18n()
  const mood = useMood()
  if (!mood) {
    return <IconButton icon="sparkles" label={t('moods.label')} variant="glass" onClick={onOpen} />
  }
  const name = t(`moods.${mood}`)
  return (
    <ActivePill
      type="button"
      aria-label={t('moods.clear', { mood: name })}
      onClick={() => setMood(null)}
    >
      <Icon name="close" size={16} />
      <span>{name}</span>
    </ActivePill>
  )
}

const ActivePill = styled.button`
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: ${Metrics.space.xs};
  min-width: 0;
  height: ${Metrics.control.sm};
  padding: 0 ${Metrics.space.md};
  border: none;
  border-radius: ${Radii.pill};
  background: ${Colors.glass.onMedia};
  color: ${Colors.text.onMedia};
  font-size: ${Typography.size.footnote};
  font-weight: ${Typography.weight.semibold};
  -webkit-backdrop-filter: ${Effects.glassBlur};
  backdrop-filter: ${Effects.glassBlur};
  ${pressable}
  ${focusRing}

  svg {
    flex-shrink: 0;
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  ${Media.hover} {
    &:hover {
      background: ${Colors.glass.onMediaHover};
    }
  }
`
