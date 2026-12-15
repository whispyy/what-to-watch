import styled from 'styled-components'
import { focusRing, glass, pressable } from '../styles.ts'
import { Colors, Layers, Media, Metrics, Motion, Radii, Typography } from '../tokens.ts'
import { Icon, type IconName } from './Icon.tsx'

export interface TabItem<Id extends string = string> {
  id: Id
  label: string
  icon: IconName
}

interface TabBarProps<Id extends string> {
  items: ReadonlyArray<TabItem<Id>>
  activeId: Id
  onSelect: (id: Id) => void
  /** Accessible name of the navigation landmark. */
  label: string
}

/**
 * Primary navigation. A bottom tab bar in the thumb zone on phones (respects the home-indicator safe area),
 * a vertical rail on the left from the `md` breakpoint.
 */
export function TabBar<Id extends string>(props: TabBarProps<Id>) {
  const { items, activeId, onSelect, label } = props
  return (
    <Nav aria-label={label}>
      <List>
        {items.map((item) => {
          const active = item.id === activeId
          return (
            <li key={item.id}>
              <TabButton
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelect(item.id)}
              >
                <IconPill>
                  <Icon name={item.icon} size={22} />
                </IconPill>
                <TabLabel>{item.label}</TabLabel>
              </TabButton>
            </li>
          )
        })}
      </List>
    </Nav>
  )
}

const Nav = styled.nav`
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: ${Layers.nav};
  padding-bottom: env(safe-area-inset-bottom);
  border-top: 1px solid ${Colors.border.subtle};
  ${glass}

  ${Media.md} {
    top: 0;
    right: auto;
    width: ${Metrics.layout.navRailWidth};
    padding: ${Metrics.space.xl} 0;
    border-top: none;
    border-right: 1px solid ${Colors.border.subtle};
  }
`

const List = styled.ul`
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  height: ${Metrics.layout.tabBarHeight};
  margin: 0;
  padding: 0 ${Metrics.space.sm};
  list-style: none;

  ${Media.md} {
    grid-auto-flow: row;
    grid-auto-rows: ${Metrics.layout.tabBarHeight};
    align-content: start;
    gap: ${Metrics.space.sm};
    height: auto;
  }
`

const IconPill = styled.span`
  display: grid;
  place-items: center;
  width: ${Metrics.control.xl};
  height: ${Metrics.control.sm};
  border-radius: ${Radii.pill};
  transition: background-color ${Motion.duration.fast} ${Motion.easing.standard};
`

const TabLabel = styled.span`
  font-size: ${Typography.size.caption};
  font-weight: ${Typography.weight.medium};
  line-height: ${Typography.lineHeight.tight};
`

const TabButton = styled.button`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: ${Metrics.space.xxs};
  width: 100%;
  height: 100%;
  min-height: ${Metrics.layout.touchTarget};
  padding: 0;
  border: none;
  border-radius: ${Radii.md};
  background: transparent;
  color: ${Colors.text.tertiary};
  ${pressable}
  ${focusRing}

  &[aria-current='page'] {
    color: ${Colors.accent.text};

    ${IconPill} {
      background: ${Colors.accent.soft};
    }
  }

  ${Media.hover} {
    &:hover:not([aria-current='page']) {
      color: ${Colors.text.primary};
    }
  }
`
