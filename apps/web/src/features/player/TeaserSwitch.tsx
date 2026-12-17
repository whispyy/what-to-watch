import type { MediaKind } from '@wtw/core'
import {
  SegmentedControl,
  type SegmentedControlSizing,
  type SegmentedControlVariant,
} from '@wtw/ui'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import type { TeaserSide, TeaserStatus } from './TrailerPlayer.tsx'

/** Shown before the player reports anything: a trailer if the title has one, a scene otherwise. */
export function initialTeaserStatus(hasTrailer: boolean): TeaserStatus {
  return {
    side: hasTrailer ? 'trailer' : 'scene',
    playing: false,
    trailer: hasTrailer,
    scene: true,
  }
}

/**
 * "Trailer | Scene" switch (D63). Only rendered when both sides can play; it always shows what's on screen or
 * loading, including after a silent fallback.
 */
export function TeaserSwitch(props: {
  status: TeaserStatus
  kind: MediaKind
  onSelect: (side: TeaserSide) => void
  variant?: SegmentedControlVariant
  sizing?: SegmentedControlSizing
}) {
  const { status, kind, onSelect, variant, sizing } = props
  const { t } = useI18n()
  if (!status.trailer || !status.scene) return null
  return (
    <SegmentedControl<TeaserSide>
      label={t('teaser.label')}
      value={status.side}
      onChange={(side) => {
        if (side !== status.side) onSelect(side)
      }}
      variant={variant}
      sizing={sizing}
      segments={[
        { value: 'trailer', label: t('teaser.trailer') },
        {
          value: 'scene',
          label: t('teaser.scene'),
          ariaLabel: kind === 'series' ? t('feed.sceneSeries') : t('feed.sceneMovie'),
        },
      ]}
    />
  )
}
