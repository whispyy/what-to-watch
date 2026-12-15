import styled, { keyframes } from 'styled-components'
import { Colors } from '../tokens.ts'

interface KenBurnsImageProps {
  src?: string
  /** Pause the slow zoom (e.g. off-screen). Reduced-motion users never see it move (GlobalStyle). */
  paused?: boolean
}

/** Decorative full-bleed backdrop with a slow push-in, the fallback when no trailer can play. */
export function KenBurnsImage(props: KenBurnsImageProps) {
  const { src, paused = false } = props
  if (!src) return <Fallback aria-hidden />
  return <Img src={src} alt="" aria-hidden decoding="async" $paused={paused} />
}

const push = keyframes`
  from { transform: scale(1.02) translate3d(0, 0, 0); }
  to { transform: scale(1.14) translate3d(-2%, -1.5%, 0); }
`

const Img = styled.img<{ $paused: boolean }>`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  animation: ${push} 18s ease-in-out infinite alternate;
  animation-play-state: ${(p) => (p.$paused ? 'paused' : 'running')};
  will-change: transform;
`

const Fallback = styled.div`
  position: absolute;
  inset: 0;
  background: linear-gradient(160deg, ${Colors.surface.high} 0%, ${Colors.canvas} 100%);
`
