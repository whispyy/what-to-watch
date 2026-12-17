import type { MediaSourceInfo } from './jellyfin/dto.ts'

/**
 * Teasers in the app's language (D62): a trailer or clip in the selected language when one exists, otherwise the
 * usual default. Jellyfin tags audio streams with ISO 639-2 codes ("fre"/"fra", "eng") and keeps trailer names
 * from TMDB ("Bande-annonce VF", "Official Trailer"), so both are matched here.
 */

/** App locale → every code Jellyfin or TMDB may use for it (ISO 639-1, ISO 639-2/B and /T). */
const LANGUAGE_CODES: Record<string, readonly string[]> = {
  en: ['en', 'eng'],
  fr: ['fr', 'fre', 'fra'],
  de: ['de', 'ger', 'deu'],
  es: ['es', 'spa'],
  it: ['it', 'ita'],
  pt: ['pt', 'por'],
  nl: ['nl', 'dut', 'nld'],
  ja: ['ja', 'jpn'],
}

/** Whether a language code ("fre", "fr-CA", "eng") means the app locale ("fr", "en"). */
export function isLanguage(code: string | null | undefined, locale: string): boolean {
  if (!code) return false
  const normalized = code.toLowerCase().split(/[-_]/)[0] ?? ''
  const base = locale.toLowerCase().split(/[-_]/)[0] ?? ''
  return (LANGUAGE_CODES[base] ?? [base]).includes(normalized)
}

/** Language markers seen in TMDB/YouTube trailer titles. Checked before English, whose "Trailer" is everywhere. */
const NAME_MARKERS: ReadonlyArray<[string, RegExp]> = [
  ['fr', /\b(?:vf|vff|vfq|vostfr|vost|fran[cç]ais|french)\b|bande[- ]?annonce/i],
  ['de', /\b(?:deutsch|deutscher|german|ger)\b/i],
  ['es', /\b(?:espa[nñ]ol|spanish|castellano|latino)\b|tr[aá]iler oficial/i],
  ['it', /\b(?:italiano|italian)\b|trailer ufficiale/i],
  ['pt', /\b(?:portugu[eê]s|dublado|legendado)\b/i],
  ['nl', /\b(?:nederlands|dutch)\b/i],
  ['ja', /\b(?:japanese)\b|予告/i],
  ['en', /\b(?:english|trailer|teaser)\b/i],
]

/** Best guess of a trailer's language from its title, or null when nothing says. */
export function trailerNameLanguage(name: string | null | undefined): string | null {
  if (!name) return null
  for (const [language, marker] of NAME_MARKERS) if (marker.test(name)) return language
  return null
}

/** Stable reordering: entries in the locale first, the rest keep their order (the default). */
export function preferLanguage<T>(
  list: readonly T[],
  languageOf: (entry: T) => string | null | undefined,
  locale: string,
): T[] {
  const matching = list.filter((entry) => isLanguage(languageOf(entry), locale))
  return [...matching, ...list.filter((entry) => !matching.includes(entry))]
}

/**
 * The audio track in the locale, if the file has one. `isDefault` says whether it's the track a browser plays from
 * the file as-is (flagged default, else the first); if not, Jellyfin has to deliver that track for us.
 */
export function audioTrackFor(
  source: MediaSourceInfo,
  locale: string,
): { index: number; isDefault: boolean } | null {
  const audio = (source.MediaStreams ?? []).filter(
    (stream) => stream.Type === 'Audio' && typeof stream.Index === 'number',
  )
  const played = audio.find((stream) => stream.IsDefault) ?? audio[0]
  const wanted = audio.find((stream) => isLanguage(stream.Language, locale))
  if (!wanted) return null
  return { index: wanted.Index as number, isDefault: wanted === played }
}

/** Accepts only short locale codes from the browser ("en", "fr", "pt-BR"). */
export function parseLocale(value: string | undefined): string | null {
  return value && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(value) ? value : null
}
