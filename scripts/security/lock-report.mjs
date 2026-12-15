// Reads a package-lock.json (path arg) and prints: install-script packages, list for OSV, deprecations.
import { readFileSync, writeFileSync } from 'node:fs'

const lock = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const out = process.argv[3]
const pkgs = []
for (const [path, meta] of Object.entries(lock.packages)) {
  if (!path) continue
  const name = meta.name ?? path.replace(/^.*node_modules\//, '')
  pkgs.push({
    name,
    version: meta.version,
    path,
    hasInstallScript: !!meta.hasInstallScript,
    optional: !!meta.optional,
    os: meta.os,
    cpu: meta.cpu,
    deprecated: meta.deprecated,
    resolved: meta.resolved,
  })
}
writeFileSync(out, JSON.stringify(pkgs, null, 1))
console.log(
  'install scripts:',
  pkgs
    .filter((p) => p.hasInstallScript)
    .map((p) => `${p.name}@${p.version}`)
    .join(', ') || 'none',
)
console.log(
  'deprecated:',
  pkgs
    .filter((p) => p.deprecated)
    .map((p) => `${p.name}@${p.version}: ${p.deprecated}`)
    .join(' | ') || 'none',
)
console.log(
  'non-registry resolved:',
  pkgs
    .filter((p) => p.resolved && !p.resolved.startsWith('https://registry.npmjs.org/'))
    .map((p) => `${p.name} -> ${p.resolved}`)
    .join(', ') || 'none',
)
