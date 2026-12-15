import { css } from 'styled-components'
import { Colors, Effects, Motion } from './tokens.ts'

/** Shared style fragments. Keep this file small: most styles belong next to their component. */

export const focusRing = css`
  &:focus-visible {
    outline: 2px solid ${Colors.accent.base};
    outline-offset: 2px;
  }
`

/** Tactile press feedback, the main "hover" equivalent on touch screens. */
export const pressable = css`
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  transition:
    transform ${Motion.duration.fast} ${Motion.easing.standard},
    background-color ${Motion.duration.fast} ${Motion.easing.standard},
    color ${Motion.duration.fast} ${Motion.easing.standard},
    opacity ${Motion.duration.fast} ${Motion.easing.standard};

  &:active:not(:disabled) {
    transform: scale(0.97);
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.4;
  }
`

/** Frosted surface for chrome floating over artwork or video. */
export const glass = css`
  background: ${Colors.glass.background};
  -webkit-backdrop-filter: ${Effects.glassBlur};
  backdrop-filter: ${Effects.glassBlur};
`

export const visuallyHidden = css`
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
`
