// Publish date of every package version in pkgs.json; flags anything newer than N days.
import { readFileSync } from 'node:fs'

const pkgs = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const days = Number(process.argv[3] ?? 14),
  now = Date.now()
const uniq = [...new Map(pkgs.map((p) => [`${p.name}@${p.version}`, p])).values()]
const young = [],
  oldest = []
await Promise.all(
  uniq.map(async (p) => {
    const r = await fetch(`https://registry.npmjs.org/${p.name.replace('/', '%2f')}`, {
      headers: { accept: 'application/json' },
    })
    const j = await r.json()
    const t = j.time?.[p.version]
    const age = (now - new Date(t)) / 864e5
    if (!t || age < days) young.push(`${p.name}@${p.version} (${t?.slice(0, 10)})`)
    const maint = (j.maintainers ?? []).length
    if (age > 365 * 4)
      oldest.push(`${p.name}@${p.version} (${t.slice(0, 10)}, ${maint} maintainers)`)
  }),
)
console.log(`younger than ${days} days: ${young.join(', ') || 'none'}`)
console.log(`unchanged for 4+ years (review for abandonment): ${oldest.join(', ') || 'none'}`)
