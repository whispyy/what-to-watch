import type { PlayTarget } from '@wtw/core'
import {
  Button,
  Colors,
  Icon,
  IconButton,
  Metrics,
  Motion,
  Radii,
  Scrubber,
  Spinner,
  Typography,
} from '@wtw/ui'
import styled from 'styled-components'
import { useI18n } from '../../i18n/I18nProvider.tsx'
import type { VideoState } from './PlayerScreen.tsx'
import { formatTime } from './time.ts'

interface PlayerControlsProps {
  target: PlayTarget
  state: VideoState
  visible: boolean
  loading: boolean
  /** The browser refused to start with sound: a big play button asks for the tap it needs. */
  needsTap: boolean
  finished: boolean
  onClose: () => void
  onTogglePlay: () => void
  onSeek: (seconds: number) => void
  onSeekBy: (delta: number) => void
  onToggleMute: () => void
  onToggleFullscreen: () => void
  onOpenTracks?: () => void
  /** Any interaction keeps the controls on screen a little longer. */
  onInteract: () => void
  onReplay: () => void
}

/** The overlay: title and close on top, transport in the middle, seek bar and options at the bottom. */
export function PlayerControls(props: PlayerControlsProps) {
  const { target, state, visible, loading, needsTap, finished } = props
  const { t } = useI18n()
  const episode =
    target.kind === 'episode' && target.season !== undefined && target.episode !== undefined
      ? t('player.episode', { season: target.season, episode: target.episode })
      : null
  const heading = target.kind === 'episode' ? (target.seriesTitle ?? target.title) : target.title
  const subheading =
    target.kind === 'episode' ? [episode, target.title].filter(Boolean).join(' · ') : null
  const playing = !state.paused && !state.ended

  return (
    <Overlay $visible={visible} onPointerDown={props.onInteract}>
      <Top>
        <IconButton
          icon="chevronDown"
          label={t('player.close')}
          variant="glass"
          onClick={props.onClose}
        />
        <Titles>
          <Heading>{heading}</Heading>
          {subheading && <Subheading>{subheading}</Subheading>}
        </Titles>
      </Top>

      <Middle>
        {loading && !needsTap ? (
          <Spinner label={t('common.loading')} />
        ) : finished ? (
          <Finished>
            <FinishedTitle>{t('player.finished', { title: heading })}</FinishedTitle>
            <FinishedActions>
              <Button variant="glass" icon="restart" onClick={props.onReplay}>
                {t('player.replay')}
              </Button>
              <Button onClick={props.onClose}>{t('common.close')}</Button>
            </FinishedActions>
          </Finished>
        ) : (
          <Transport>
            <IconButton
              icon="replay10"
              label={t('player.back10')}
              variant="glass"
              size="lg"
              onClick={() => props.onSeekBy(-10)}
            />
            <BigButton
              type="button"
              aria-label={playing ? t('player.pause') : t('player.play')}
              onClick={props.onTogglePlay}
            >
              <Icon name={playing ? 'pause' : 'play'} size={36} />
            </BigButton>
            <IconButton
              icon="forward30"
              label={t('player.forward30')}
              variant="glass"
              size="lg"
              onClick={() => props.onSeekBy(30)}
            />
          </Transport>
        )}
      </Middle>

      <Bottom>
        <Scrubber
          value={state.time}
          max={state.duration}
          buffered={state.buffered}
          label={t('player.seek')}
          valueText={(value) =>
            t('player.timeOf', { current: formatTime(value), total: formatTime(state.duration) })
          }
          bubble={formatTime}
          onScrub={props.onInteract}
          onCommit={props.onSeek}
        />
        <BottomRow>
          <Times aria-hidden>
            {formatTime(state.time)} / {formatTime(state.duration)}
          </Times>
          <Options>
            <IconButton
              icon={state.muted ? 'volumeOff' : 'volume'}
              label={state.muted ? t('feed.unmute') : t('feed.mute')}
              pressed={!state.muted}
              variant="ghost"
              onClick={props.onToggleMute}
            />
            {props.onOpenTracks && (
              <IconButton
                icon="captions"
                label={t('player.tracks')}
                variant="ghost"
                onClick={props.onOpenTracks}
              />
            )}
            <IconButton
              icon={state.fullscreen ? 'fullscreenExit' : 'fullscreen'}
              label={state.fullscreen ? t('player.exitFullscreen') : t('player.fullscreen')}
              variant="ghost"
              onClick={props.onToggleFullscreen}
            />
          </Options>
        </BottomRow>
      </Bottom>
    </Overlay>
  )
}

const Overlay = styled.div<{ $visible: boolean }>`
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-rows: auto 1fr auto;
  opacity: ${(p) => (p.$visible ? 1 : 0)};
  transition: opacity ${Motion.duration.slow} ${Motion.easing.standard};
  pointer-events: none;

  /* Only the bars and buttons catch taps; the rest falls through to the stage (show/hide, play/pause). */
  & > * > * {
    pointer-events: ${(p) => (p.$visible ? 'auto' : 'none')};
  }
`

const Top = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.md};
  padding: calc(${Metrics.space.md} + env(safe-area-inset-top))
    calc(${Metrics.layout.gutter} + env(safe-area-inset-right)) ${Metrics.space.xxl}
    calc(${Metrics.layout.gutter} + env(safe-area-inset-left));
  background: ${Colors.gradient.mediaTop};
`

const Titles = styled.div`
  display: flex;
  flex-direction: column;
  min-width: 0;
`

const Heading = styled.h1`
  overflow: hidden;
  font-size: ${Typography.size.headline};
  font-weight: ${Typography.weight.semibold};
  text-overflow: ellipsis;
  white-space: nowrap;
`

const Subheading = styled.p`
  overflow: hidden;
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  text-overflow: ellipsis;
  white-space: nowrap;
`

const Middle = styled.div`
  display: grid;
  place-items: center;
`

const Transport = styled.div`
  display: flex;
  align-items: center;
  gap: ${Metrics.space.xxl};
`

const BigButton = styled.button`
  display: grid;
  place-items: center;
  width: 76px;
  height: 76px;
  padding: 0;
  border: 1px solid ${Colors.glass.border};
  border-radius: ${Radii.pill};
  background: ${Colors.glass.onMedia};
  color: ${Colors.text.onMedia};
  backdrop-filter: blur(12px);
  cursor: pointer;
  transition: transform ${Motion.duration.fast} ${Motion.easing.standard};

  &:hover {
    background: ${Colors.glass.onMediaHover};
  }

  &:active {
    transform: scale(0.94);
  }

  &:focus-visible {
    outline: 2px solid ${Colors.accent.text};
    outline-offset: 3px;
  }
`

const Finished = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${Metrics.space.lg};
  padding: ${Metrics.layout.gutter};
  text-align: center;
`

const FinishedTitle = styled.p`
  font-size: ${Typography.size.title3};
  font-weight: ${Typography.weight.semibold};
`

const FinishedActions = styled.div`
  display: flex;
  gap: ${Metrics.space.md};
`

const Bottom = styled.div`
  display: flex;
  flex-direction: column;
  padding: ${Metrics.space.xxl} calc(${Metrics.layout.gutter} + env(safe-area-inset-right))
    calc(${Metrics.space.sm} + env(safe-area-inset-bottom)) calc(${Metrics.layout.gutter} + env(safe-area-inset-left));
  background: ${Colors.gradient.mediaBottom};
`

const BottomRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
`

const Times = styled.span`
  color: ${Colors.text.secondary};
  font-size: ${Typography.size.footnote};
  font-variant-numeric: tabular-nums;
`

const Options = styled.div`
  display: flex;
  gap: ${Metrics.space.xs};
`
