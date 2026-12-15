// Query OSV.dev for every package@version in pkgs.json (path arg). Only public package names/versions are sent.
import { readFileSync } from 'node:fs'

const pkgs = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const uniq = [...new Map(pkgs.map((p) => [`${p.name}@${p.version}`, p])).values()]
const res = await fetch('https://api.osv.dev/v1/querybatch', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    queries: uniq.map((p) => ({ package: { name: p.name, ecosystem: 'npm' }, version: p.version })),
  }),
})
const data = await res.json()
let hits = 0
data.results.forEach((r, i) => {
  if (r.vulns?.length) {
    hits++
    console.log(`${uniq[i].name}@${uniq[i].version}: ${r.vulns.map((v) => v.id).join(', ')}`)
  }
})
console.log(
  `OSV: queried ${uniq.length} package versions, ${hits} with known advisories (incl. MAL- malware entries)`,
)
