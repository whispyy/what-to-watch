import { AppShell, GlobalStyle, type IconName, TabBar } from '@wtw/ui'
import { lazy, Suspense, useState } from 'react'
import { I18nProvider, useI18n } from './i18n/I18nProvider.tsx'
import type { MessageKey } from './i18n/types.ts'
import { BrowseScreen } from './screens/BrowseScreen.tsx'
import { ForYouScreen } from './screens/ForYouScreen.tsx'
import { MeScreen } from './screens/MeScreen.tsx'
import { SearchScreen } from './screens/SearchScreen.tsx'

// Dev-only: the import is dropped from production bundles because the branch is statically false.
const Playground = import.meta.env.DEV
  ? lazy(() => import('./playground/Playground.tsx').then((m) => ({ default: m.Playground })))
  : null

type TabId = 'forYou' | 'browse' | 'search' | 'me'

const TABS: ReadonlyArray<{ id: TabId; icon: IconName; label: MessageKey }> = [
  { id: 'forYou', icon: 'sparkles', label: 'nav.forYou' },
  { id: 'browse', icon: 'grid', label: 'nav.browse' },
  { id: 'search', icon: 'search', label: 'nav.search' },
  { id: 'me', icon: 'user', label: 'nav.me' },
]

const SCREENS: Record<TabId, () => React.JSX.Element> = {
  forYou: ForYouScreen,
  browse: BrowseScreen,
  search: SearchScreen,
  me: MeScreen,
}

export function App() {
  return (
    <I18nProvider>
      <GlobalStyle />
      {Playground && window.location.pathname === '/playground' ? (
        <Suspense fallback={null}>
          <Playground />
        </Suspense>
      ) : (
        <MainLayout />
      )}
    </I18nProvider>
  )
}

/** Phase 0 navigation is local state; TanStack Router (deep links, back button) replaces it in Phase 1. */
function MainLayout() {
  const { t } = useI18n()
  const [activeTab, setActiveTab] = useState<TabId>('forYou')
  const Screen = SCREENS[activeTab]

  return (
    <AppShell
      navigation={
        <TabBar
          label={t('nav.label')}
          items={TABS.map((tab) => ({ id: tab.id, icon: tab.icon, label: t(tab.label) }))}
          activeId={activeTab}
          onSelect={setActiveTab}
        />
      }
    >
      <Screen />
    </AppShell>
  )
}
