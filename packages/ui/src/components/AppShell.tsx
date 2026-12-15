import type { ReactNode } from 'react'
import styled from 'styled-components'
import { Media, Metrics } from '../tokens.ts'

interface AppShellProps {
  /** Usually a `<TabBar />`. */
  navigation: ReactNode
  children: ReactNode
}

/** Page frame: reserves room for the bottom tab bar on phones and the side rail on larger screens. */
export function AppShell(props: AppShellProps) {
  const { navigation, children } = props
  return (
    <Frame>
      <Main>{children}</Main>
      {navigation}
    </Frame>
  )
}

const Frame = styled.div`
  min-height: 100dvh;
`

const Main = styled.main`
  min-height: 100dvh;
  padding-bottom: calc(${Metrics.layout.tabBarHeight} + env(safe-area-inset-bottom));

  ${Media.md} {
    padding-bottom: 0;
    padding-left: ${Metrics.layout.navRailWidth};
  }
`
