// For each package: newest stable version published before CUTOFF (optionally within a major).
import { execFileSync } from 'node:child_process'

const CUTOFF = new Date(process.argv[2])
const specs = process.argv.slice(3) // name or name@major
for (const spec of specs) {
  const at = spec.lastIndexOf('@')
  const [name, major] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, null]
  let time = JSON.parse(execFileSync('npm', ['view', name, 'time', '--json'], { encoding: 'utf8' }))
  if (Array.isArray(time)) time = time[0]
  const latest = execFileSync('npm', ['view', name, 'version'], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .pop()
    .replace(/.*'(.*)'.*/, '$1')
  const cands = Object.entries(time)
    .filter(([v]) => /^\d+\.\d+\.\d+$/.test(v))
    .filter(([v]) => !major || v.split('.')[0] === major)
    .filter(([, t]) => new Date(t) < CUTOFF)
    .sort((a, b) => {
      const x = a[0].split('.').map(Number),
        y = b[0].split('.').map(Number)
      return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]
    })
  const [v, t] = cands[0] ?? ['NONE', '']
  console.log(
    `${name.padEnd(26)} pick=${v.padEnd(10)} published=${t.slice(0, 10)}  latest=${latest} (${time[latest]?.slice(0, 10)})`,
  )
}
