import styled, { keyframes } from 'styled-components'
import { Colors, Radii } from '../tokens.ts'

type RadiusKey = keyof typeof Radii

interface SkeletonProps {
  /** Any CSS length. Defaults to filling the parent's width. */
  width?: string
  /** Any CSS length, or use `aspectRatio` for posters/backdrops. */
  height?: string
  aspectRatio?: string
  radius?: RadiusKey
}

/** Loading placeholder. Decorative: announce loading state on the container (aria-busy), not here. */
export function Skeleton(props: SkeletonProps) {
  const { width = '100%', height, aspectRatio, radius = 'md' } = props
  return (
    <Shimmer
      aria-hidden
      $width={width}
      $height={height}
      $aspectRatio={aspectRatio}
      $radius={Radii[radius]}
    />
  )
}

const shimmer = keyframes`
  from { background-position: 150% 0; }
  to { background-position: -50% 0; }
`

const Shimmer = styled.span<{
  $width: string
  $height: string | undefined
  $aspectRatio: string | undefined
  $radius: string
}>`
  display: block;
  width: ${(p) => p.$width};
  height: ${(p) => p.$height ?? 'auto'};
  aspect-ratio: ${(p) => p.$aspectRatio ?? 'auto'};
  border-radius: ${(p) => p.$radius};
  background: linear-gradient(
    90deg,
    ${Colors.skeleton.base} 0%,
    ${Colors.skeleton.shine} 50%,
    ${Colors.skeleton.base} 100%
  );
  background-size: 200% 100%;
  animation: ${shimmer} 1.4s linear infinite;
`
