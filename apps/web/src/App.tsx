import { useQuery } from '@tanstack/react-query'
import { AppShell, Button, EmptyState, GlobalStyle, type IconName, Spinner, TabBar } from '@wtw/ui'
import { lazy, Suspense, useState } from 'react'
import styled from 'styled-components'
import { Queries } from './api/queries.ts'
import { LoginScreen } from './features/auth/LoginScreen.tsx'
import { BrowseScreen } from './features/browse/BrowseScreen.tsx'
import { ForYouScreen } from './features/feed/ForYouScreen.tsx'
import { MeScreen } from './features/me/MeScreen.tsx'
import { SoundProvider } from './features/player/SoundContext.tsx'
import { errorText } from './features/recommendations/format.ts'
import { SearchScreen } from './features/search/SearchScreen.tsx'
import { SessionProvider } from './features/session/SessionContext.tsx'
import { TitleScreen } from './features/title/TitleScreen.tsx'
import { I18nProvider, useI18n } from './i18n/I18nProvider.tsx'
import type { MessageKey } from './i18n/types.ts'
import { matchPath, navigate, usePathname } from './router/router.tsx'

// The player (and hls.js behind it) loads only when someone presses Play.
const PlayerScreen = lazy(() =>
  import('./features/watch/PlayerScreen.tsx').then((m) => ({ default: m.PlayerScreen })),
)

// Movie night is an occasional screen: loaded when opened.
const NightScreen = lazy(() =>
  import('./features/night/NightScreen.tsx').then((m) => ({ default: m.NightScreen })),
)

// Dev-only: the import is dropped from production bundles because the branch is statically false.
const Playground = import.meta.env.DEV
  ? lazy(() => import('./playground/Playground.tsx').then((m) => ({ default: m.Playground })))
  : null

type TabId = 'forYou' | 'browse' | 'search' | 'me'

const TABS: ReadonlyArray<{ id: TabId; path: string; icon: IconName; label: MessageKey }> = [
  { id: 'forYou', path: '/', icon: 'sparkles', label: 'nav.forYou' },
  { id: 'browse', path: '/browse', icon: 'grid', label: 'nav.browse' },
  { id: 'search', path: '/search', icon: 'search', label: 'nav.search' },
  { id: 'me', path: '/me', icon: 'user', label: 'nav.me' },
]

export function App() {
  return (
    <I18nProvider>
      <GlobalStyle />
      <SoundProvider>
        <Root />
      </SoundProvider>
    </I18nProvider>
  )
}

function Root() {
  const pathname = usePathname()
  if (Playground && pathname === '/playground') {
    return (
      <Suspense fallback={null}>
        <Playground />
      </Suspense>
    )
  }
  return <AuthGate />
}

/** Config + session decide between the sign-in screen and the app. A 401 anywhere resets the session (main.tsx). */
function AuthGate() {
  const { t } = useI18n()
  const config = useQuery(Queries.config)
  const session = useQuery(Queries.session)

  if (config.isPending || session.isPending) {
    return (
      <FullScreen>
        <Spinner label={t('common.loading')} />
      </FullScreen>
    )
  }
  if (config.isError || session.isError) {
    return (
      <FullScreen>
        <EmptyState
          icon="info"
          title={errorText(t, config.error ?? session.error)}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                void config.refetch()
                void session.refetch()
              }}
            >
              {t('common.retry')}
            </Button>
          }
        />
      </FullScreen>
    )
  }
  if (!session.data) return <LoginScreen config={config.data} />
  return (
    <SessionProvider session={session.data} config={config.data}>
      <MainLayout />
    </SessionProvider>
  )
}

function MainLayout() {
  const { t } = useI18n()
  const pathname = usePathname()
  const tab = TABS.find((candidate) => candidate.path === pathname)
  const [lastTab, setLastTab] = useState<TabId>('forYou')
  if (tab && tab.id !== lastTab) setLastTab(tab.id)
  const titleMatch = matchPath('/title/:id', pathname)
  const watchMatch = matchPath('/watch/:id', pathname)

  // Full-screen player: no tab bar.
  if (watchMatch?.id) {
    return (
      <Suspense
        fallback={
          <FullScreen>
            <Spinner label={t('common.loading')} />
          </FullScreen>
        }
      >
        <PlayerScreen key={watchMatch.id} id={watchMatch.id} />
      </Suspense>
    )
  }

  let screen: React.JSX.Element
  if (titleMatch?.id) screen = <TitleScreen key={titleMatch.id} id={titleMatch.id} />
  else if (pathname === '/night')
    screen = (
      <Suspense
        fallback={
          <FullScreen>
            <Spinner label={t('common.loading')} />
          </FullScreen>
        }
      >
        <NightScreen />
      </Suspense>
    )
  else if (tab?.id === 'browse') screen = <BrowseScreen />
  else if (tab?.id === 'search') screen = <SearchScreen />
  else if (tab?.id === 'me') screen = <MeScreen />
  else screen = <ForYouScreen />

  return (
    <AppShell
      navigation={
        <TabBar
          label={t('nav.label')}
          items={TABS.map((item) => ({ id: item.id, icon: item.icon, label: t(item.label) }))}
          activeId={tab?.id ?? lastTab}
          onSelect={(id) => navigate(TABS.find((item) => item.id === id)?.path ?? '/')}
        />
      }
    >
      {screen}
    </AppShell>
  )
}

const FullScreen = styled.div`
  display: grid;
  place-items: center;
  min-height: 100dvh;
`
