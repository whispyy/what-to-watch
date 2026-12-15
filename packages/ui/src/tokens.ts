/**
 * Design tokens: the single source of truth for the what-to-watch look (dark, violet accent, Geist).
 *
 * Every value is emitted once as a CSS custom property (`--wtw-…`) by `GlobalStyle`, and the exported token objects
 * (`Colors`, `Metrics`, …) hold `var(--wtw-…)` references. Components therefore never embed raw values, and swapping
 * the styling library later stays mechanical (D27).
 *
 * Accessibility: white text sits on `accent.fill` (#7C3AED, 5.7:1), not on `accent.base` (#8B5CF6, 4.2:1).
 * `accent.text` (#A78BFA) is the accent for text on the dark canvas (≈7:1).
 */

type TokenTree = { readonly [key: string]: string | TokenTree }
type VarRefs<T> = { readonly [K in keyof T]: T[K] extends string ? string : VarRefs<T[K]> }

const raw = {
  color: {
    canvas: '#0B0B0D',
    surface: { low: '#141417', mid: '#1C1C21', high: '#26262D' },
    border: { subtle: 'rgba(255, 255, 255, 0.08)', strong: 'rgba(255, 255, 255, 0.16)' },
    text: {
      primary: '#F5F5F7',
      secondary: '#A1A1AA',
      tertiary: '#71717A',
      onAccent: '#FFFFFF',
      onMedia: '#FFFFFF',
    },
    accent: {
      base: '#8B5CF6',
      text: '#A78BFA',
      fill: '#7C3AED',
      fillHover: '#8B5CF6',
      fillPressed: '#6D28D9',
      soft: 'rgba(139, 92, 246, 0.18)',
      softBorder: 'rgba(167, 139, 250, 0.45)',
    },
    glass: {
      background: 'rgba(20, 20, 23, 0.62)',
      border: 'rgba(255, 255, 255, 0.12)',
      onMedia: 'rgba(255, 255, 255, 0.16)',
      onMediaHover: 'rgba(255, 255, 255, 0.26)',
    },
    scrim: 'rgba(0, 0, 0, 0.6)',
    skeleton: { base: 'rgba(255, 255, 255, 0.06)', shine: 'rgba(255, 255, 255, 0.12)' },
    status: { success: '#22C55E', warning: '#F59E0B', danger: '#EF4444' },
    track: 'rgba(255, 255, 255, 0.22)',
  },
  gradient: {
    mediaBottom:
      'linear-gradient(to top, rgba(11, 11, 13, 0.96) 0%, rgba(11, 11, 13, 0.55) 45%, rgba(11, 11, 13, 0) 100%)',
    mediaTop: 'linear-gradient(to bottom, rgba(11, 11, 13, 0.7) 0%, rgba(11, 11, 13, 0) 100%)',
  },
  space: {
    xxs: '2px',
    xs: '4px',
    sm: '8px',
    md: '12px',
    lg: '16px',
    xl: '24px',
    xxl: '32px',
    xxxl: '48px',
    huge: '64px',
  },
  layout: {
    gutter: '16px',
    gutterWide: '32px',
    touchTarget: '44px',
    tabBarHeight: '64px',
    navRailWidth: '88px',
    contentMax: '1440px',
    sheetMaxWidth: '520px',
    narrow: '360px',
  },
  control: { sm: '32px', md: '44px', lg: '52px', xl: '56px' },
  radius: {
    xs: '6px',
    sm: '10px',
    md: '12px',
    lg: '16px',
    xl: '20px',
    xxl: '24px',
    pill: '999px',
  },
  font: {
    family: {
      sans: "'Geist Variable', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    },
    size: {
      caption: '12px',
      footnote: '13px',
      body: '15px',
      callout: '16px',
      headline: '18px',
      title3: '20px',
      title2: '24px',
      title1: '28px',
      display: '36px',
    },
    weight: { regular: '400', medium: '500', semibold: '600', bold: '700' },
    lineHeight: { tight: '1.15', snug: '1.3', normal: '1.5' },
    tracking: { tight: '-0.02em', normal: '0', wide: '0.04em' },
  },
  motion: {
    duration: {
      instant: '80ms',
      fast: '150ms',
      base: '220ms',
      slow: '320ms',
      slower: '480ms',
      cinematic: '1200ms',
    },
    easing: {
      standard: 'cubic-bezier(0.2, 0, 0, 1)',
      enter: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
      exit: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
      spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    },
  },
  layer: { base: '0', raised: '10', sticky: '100', nav: '200', sheet: '300', toast: '400' },
  shadow: {
    sm: '0 1px 2px rgba(0, 0, 0, 0.4)',
    md: '0 8px 24px rgba(0, 0, 0, 0.45)',
    lg: '0 24px 64px rgba(0, 0, 0, 0.6)',
  },
  effect: { glassBlur: 'saturate(1.4) blur(20px)' },
} as const satisfies TokenTree

const PREFIX = '--wtw'

function kebab(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

function toVarRefs<T extends TokenTree>(tree: T, path: string): VarRefs<T> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(tree)) {
    const name = `${path}-${kebab(key)}`
    out[key] = typeof value === 'string' ? `var(${name})` : toVarRefs(value, name)
  }
  return out as VarRefs<T>
}

function toDeclarations(tree: TokenTree, path: string): string[] {
  return Object.entries(tree).flatMap(([key, value]) => {
    const name = `${path}-${kebab(key)}`
    return typeof value === 'string' ? [`${name}: ${value};`] : toDeclarations(value, name)
  })
}

/** `:root` custom-property declarations, consumed by `GlobalStyle`. */
export const cssVariables = toDeclarations(raw, PREFIX).join('\n')

const refs = toVarRefs(raw, PREFIX)

export const Colors = { ...refs.color, gradient: refs.gradient }
export const Metrics = { space: refs.space, layout: refs.layout, control: refs.control }
export const Radii = refs.radius
export const Typography = refs.font
export const Motion = refs.motion
export const Layers = refs.layer
export const Shadows = refs.shadow
export const Effects = refs.effect

/** Breakpoints are plain values: CSS custom properties cannot be used inside media queries. Mobile first. */
export const Breakpoints = { sm: 480, md: 768, lg: 1024, xl: 1440 } as const

export const Media = {
  sm: `@media (min-width: ${Breakpoints.sm}px)`,
  md: `@media (min-width: ${Breakpoints.md}px)`,
  lg: `@media (min-width: ${Breakpoints.lg}px)`,
  xl: `@media (min-width: ${Breakpoints.xl}px)`,
  /** Real hover only (mouse/trackpad). Never gate essential UI behind it. */
  hover: '@media (hover: hover) and (pointer: fine)',
  coarse: '@media (pointer: coarse)',
  reducedMotion: '@media (prefers-reduced-motion: reduce)',
} as const

/** Raw values, for the playground and for JS that needs a concrete value (e.g. canvas, meta theme-color). */
export const rawTokens = raw
