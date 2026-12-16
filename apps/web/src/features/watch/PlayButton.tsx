import type { LibraryItem } from '@wtw/core'
import { Button, type ButtonSize, type ButtonVariant, type IconName, LinkButton } from '@wtw/ui'
import type { ReactNode } from 'react'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import { navigate } from '../../router/router.tsx'
import { useArtwork } from '../library/artwork.ts'
import { usePlayIn } from '../player/playbackPrefs.ts'
import { watchPath } from './watchPath.ts'

interface PlayButtonProps {
  item: LibraryItem
  children?: ReactNode
  size?: ButtonSize
  variant?: ButtonVariant
  icon?: IconName
  fromStart?: boolean
  /** Watched together at movie night: finishing it marks it watched for the guests too. */
  night?: boolean
  /** Runs before leaving for the player (e.g. closing a hover card). */
  onPlay?: () => void
}

/** "Play" everywhere: the in-app player, or Jellyfin in a new tab, depending on the Me → Playback setting (D55). */
export function PlayButton(props: PlayButtonProps) {
  const { item, size, variant, icon = 'play', fromStart, night, onPlay } = props
  const { t } = useI18n()
  const playIn = usePlayIn()
  const artwork = useArtwork()
  const label = props.children ?? t('feed.play')
  if (playIn === 'jellyfin') {
    return (
      <LinkButton
        href={artwork.playUrl(item)}
        target="_blank"
        rel="noopener noreferrer"
        icon={icon}
        size={size}
        variant={variant}
        onClick={onPlay}
      >
        {label}
      </LinkButton>
    )
  }
  return (
    <Button
      icon={icon}
      size={size}
      variant={variant}
      onClick={() => {
        onPlay?.()
        navigate(watchPath(item.id, { fromStart, night }))
      }}
    >
      {label}
    </Button>
  )
}
