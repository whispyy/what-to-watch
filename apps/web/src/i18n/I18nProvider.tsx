import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { en } from './messages.en.ts'
import { fr } from './messages.fr.ts'
import { LOCALES, type Locale, type MessageKey, type Messages } from './types.ts'

/**
 * Tiny in-house i18n (D13): typed keys, `{name}` interpolation, no dependency.
 * Revisit (e.g. ICU plurals) only if the copy outgrows it.
 */

const CATALOGS: Record<Locale, Messages> = { en, fr }
const STORAGE_KEY = 'wtw.locale'

type Vars = Record<string, string | number>

export function translate(messages: Messages, key: MessageKey, vars?: Vars): string {
  let node: unknown = messages
  for (const part of key.split('.')) node = (node as Record<string, unknown>)[part]
  const template = typeof node === 'string' ? node : key
  return vars
    ? template.replace(/\{(\w+)\}/g, (match, name: string) => String(vars[name] ?? match))
    : template
}

export function detectLocale(stored: string | null, preferred: readonly string[]): Locale {
  if (stored && (LOCALES as readonly string[]).includes(stored)) return stored as Locale
  for (const tag of preferred) {
    const base = tag.toLowerCase().split('-')[0]
    if (base && (LOCALES as readonly string[]).includes(base)) return base as Locale
  }
  return 'en'
}

interface I18nValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: MessageKey, vars?: Vars) => string
}

const I18nContext = createContext<I18nValue | null>(null)

function readStoredLocale(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null // private mode / blocked storage
  }
}

export function I18nProvider(props: { children: ReactNode }) {
  const { children } = props
  const [locale, setLocaleState] = useState<Locale>(() =>
    detectLocale(readStoredLocale(), navigator.languages ?? [navigator.language]),
  )

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Preference simply won't persist.
    }
  }, [])

  const value = useMemo<I18nValue>(
    () => ({ locale, setLocale, t: (key, vars) => translate(CATALOGS[locale], key, vars) }),
    [locale, setLocale],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext)
  if (!value) throw new Error('useI18n must be used inside <I18nProvider>')
  return value
}
