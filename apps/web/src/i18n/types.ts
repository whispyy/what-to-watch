import type { en } from './messages.en.ts'

type Widen<T> = { readonly [K in keyof T]: T[K] extends string ? string : Widen<T[K]> }

/** Shape every locale must implement: same keys as English, any string values. */
export type Messages = Widen<typeof en>

type Paths<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${Prefix}${K}` : Paths<T[K], `${Prefix}${K}.`>
}[keyof T & string]

/** Dot-separated message keys, e.g. `'nav.forYou'`. Typos fail the type-check. */
export type MessageKey = Paths<Messages>

export type Locale = 'en' | 'fr'
export const LOCALES: readonly Locale[] = ['en', 'fr']
