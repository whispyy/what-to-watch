import { describe, expect, it } from 'vitest'
import { detectLocale, translate } from './I18nProvider.tsx'
import { en } from './messages.en.ts'
import { fr } from './messages.fr.ts'

function keysOf(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix]
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    keysOf(child, prefix ? `${prefix}.${key}` : key),
  )
}

describe('i18n', () => {
  it('French has exactly the English keys and no empty strings', () => {
    expect(keysOf(fr).sort()).toEqual(keysOf(en).sort())
    for (const key of keysOf(fr)) expect(translate(fr, key as never).trim()).not.toBe('')
  })

  it('interpolates variables and leaves unknown placeholders intact', () => {
    expect(translate(en, 'reason.because', { title: 'Arrival' })).toBe(
      'Because you watched Arrival',
    )
    expect(translate(fr, 'reason.because', {})).toBe('Parce que vous avez vu {title}')
  })

  it('prefers the stored locale, then the browser languages, then English', () => {
    expect(detectLocale('fr', ['en-US'])).toBe('fr')
    expect(detectLocale(null, ['fr-CA', 'en'])).toBe('fr')
    expect(detectLocale('de', ['es-ES'])).toBe('en')
  })
})
