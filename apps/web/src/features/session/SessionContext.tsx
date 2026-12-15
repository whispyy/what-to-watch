import type { AppConfig, MediaContext, SessionView } from '@wtw/core'
import { createContext, type ReactNode, useContext, useMemo } from 'react'

/** Signed-in context: below the auth gate, the session and deployment config are always present. */

interface SessionValue {
  session: SessionView
  config: AppConfig
  media: MediaContext
}

const SessionContext = createContext<SessionValue | null>(null)

export function SessionProvider(props: {
  session: SessionView
  config: AppConfig
  children: ReactNode
}) {
  const { session, config, children } = props
  const value = useMemo<SessionValue>(
    () => ({
      session,
      config,
      media: { mediaMode: config.mediaMode, publicUrl: session.server.publicUrl },
    }),
    [session, config],
  )
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext)
  if (!value) throw new Error('useSession must be used below <SessionProvider>')
  return value
}
