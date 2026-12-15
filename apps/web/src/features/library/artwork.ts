import { imageUrl, jellyfinWebUrl, type LibraryItem, type PersonRef } from '@wtw/core'
import { useMemo } from 'react'
import { useSession } from '../session/SessionContext.tsx'

/** Artwork and deep-link URLs for the current deployment mode (proxy on Docker, direct on Vercel). */
export function useArtwork() {
  const { media, session } = useSession()
  return useMemo(() => {
    const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    return {
      poster: (item: LibraryItem, cssWidth: number) =>
        item.images.primary
          ? imageUrl(media, item.id, 'Primary', { width: cssWidth * dpr, tag: item.images.primary })
          : undefined,
      backdrop: (item: LibraryItem, cssWidth: number) =>
        item.images.backdrop
          ? imageUrl(media, item.id, 'Backdrop', {
              width: cssWidth * dpr,
              tag: item.images.backdrop,
            })
          : item.images.primary
            ? imageUrl(media, item.id, 'Primary', {
                width: cssWidth * dpr,
                tag: item.images.primary,
              })
            : undefined,
      logo: (item: LibraryItem, cssWidth: number) =>
        item.images.logo
          ? imageUrl(media, item.id, 'Logo', { width: cssWidth * dpr, tag: item.images.logo })
          : undefined,
      person: (person: PersonRef, cssWidth: number) =>
        person.imageTag
          ? imageUrl(media, person.id, 'Primary', { width: cssWidth * dpr, tag: person.imageTag })
          : undefined,
      playUrl: (item: LibraryItem) => jellyfinWebUrl(media.publicUrl, item.id, session.server.id),
    }
  }, [media, session.server.id])
}
