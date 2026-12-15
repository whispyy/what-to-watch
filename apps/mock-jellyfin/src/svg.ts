import { createHash } from 'node:crypto'

/** Generated placeholder artwork (no real posters): a gradient seeded by the title, with the title set in type. */

const PALETTES: Array<[string, string, string]> = [
  ['#1e1b4b', '#7c3aed', '#f59e0b'],
  ['#0f172a', '#0ea5e9', '#22d3ee'],
  ['#1c1917', '#b45309', '#fde68a'],
  ['#052e16', '#16a34a', '#bef264'],
  ['#3f0d12', '#e11d48', '#fda4af'],
  ['#172554', '#2563eb', '#a5b4fc'],
  ['#2e1065', '#c026d3', '#f0abfc'],
  ['#042f2e', '#0d9488', '#99f6e4'],
]

function escapeXml(text: string): string {
  return text.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`)
}

function palette(seed: string): [string, string, string] {
  const byte = createHash('md5').update(seed).digest()[0] ?? 0
  return PALETTES[byte % PALETTES.length] as [string, string, string]
}

function wrap(title: string, maxChars: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of title.split(/\s+/)) {
    if ((line + ' ' + word).trim().length > maxChars && line) {
      lines.push(line)
      line = word
    } else {
      line = `${line} ${word}`.trim()
    }
  }
  if (line) lines.push(line)
  return lines.slice(0, 4)
}

export function posterSvg(title: string, subtitle: string): string {
  const [dark, mid, light] = palette(title)
  const lines = wrap(title, 12)
  const text = lines
    .map(
      (l, i) =>
        `<text x="48" y="${640 + i * 72 - (lines.length - 1) * 72}" font-size="64" font-weight="700">${escapeXml(l)}</text>`,
    )
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 900" width="600" height="900">
<defs>
  <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mid}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
  <radialGradient id="r" cx="0.75" cy="0.2" r="0.6"><stop offset="0" stop-color="${light}" stop-opacity="0.55"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="600" height="900" fill="url(#g)"/><rect width="600" height="900" fill="url(#r)"/>
<g fill="#fff" font-family="Helvetica, Arial, sans-serif">${text}
<text x="48" y="800" font-size="30" fill-opacity="0.75">${escapeXml(subtitle)}</text></g>
</svg>`
}

export function backdropSvg(title: string): string {
  const [dark, mid, light] = palette(title)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720" width="1280" height="720">
<defs>
  <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${dark}"/><stop offset="1" stop-color="${mid}"/></linearGradient>
  <radialGradient id="r" cx="0.3" cy="0.35" r="0.7"><stop offset="0" stop-color="${light}" stop-opacity="0.45"/><stop offset="1" stop-color="${light}" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1280" height="720" fill="url(#g)"/><rect width="1280" height="720" fill="url(#r)"/>
<text x="64" y="660" font-family="Helvetica, Arial, sans-serif" font-size="120" font-weight="800" fill="#fff" fill-opacity="0.12">${escapeXml(title)}</text>
</svg>`
}

export function personSvg(name: string): string {
  const [dark, mid] = palette(name)
  const initials = name
    .split(/\s+/)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300">
<rect width="300" height="300" fill="${dark}"/><circle cx="150" cy="150" r="120" fill="${mid}"/>
<text x="150" y="175" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="80" font-weight="700" fill="#fff">${escapeXml(initials)}</text>
</svg>`
}
