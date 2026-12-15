// Static heuristics over node_modules (path arg). Reads files as text only; never executes package code.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = process.argv[2]
const RULES = {
  childProcess: /require\(['"](node:)?child_process['"]\)|from ['"](node:)?child_process['"]/,
  evalLike: /\beval\s*\(|new Function\s*\(/,
  rawNet: /require\(['"](node:)?(net|dgram|tls)['"]\)|from ['"](node:)?(net|dgram|tls)['"]/,
  secretsPaths:
    /\.npmrc|id_rsa|\.ssh\/|\.aws\/credentials|NPM_TOKEN|GITHUB_TOKEN|AWS_SECRET|wallet\.dat|metamask/i,
  obfuscator: /_0x[0-9a-f]{4,}\s*[=(,[]/,
  b64exec: /(atob|Buffer\.from)\([^)]{200,}\)/,
  hexBlob: /(\\x[0-9a-fA-F]{2}){40,}/,
  webhooks:
    /discord(app)?\.com\/api\/webhooks|api\.telegram\.org\/bot|pastebin\.com|ngrok\.io|webhook\.site|transfer\.sh/i,
  knownIOC: /plain-crypto-js|shai-hulud|setup_bun\.js|bun_environment\.js|trufflehog|TeamPCP/i,
}
const pkgDirs = []
for (const e of readdirSync(root)) {
  if (e.startsWith('.')) continue
  if (e.startsWith('@')) for (const s of readdirSync(join(root, e))) pkgDirs.push(join(root, e, s))
  else pkgDirs.push(join(root, e))
}
function* walk(d) {
  for (const e of readdirSync(d)) {
    const p = join(d, e)
    const st = statSync(p)
    if (st.isDirectory()) {
      if (e !== 'node_modules') yield* walk(p)
    } else if (/\.(c|m)?js$/.test(e) && st.size < 15e6) yield p
  }
}
const report = {}
for (const dir of pkgDirs) {
  const pj = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const id = `${pj.name}@${pj.version}`
  const scripts = Object.keys(pj.scripts ?? {}).filter((k) =>
    /^(pre|post)?install$|^prepare$/.test(k),
  )
  const hits = {}
  for (const f of walk(dir)) {
    const txt = readFileSync(f, 'utf8')
    for (const [k, re] of Object.entries(RULES)) {
      if (!re.test(txt)) continue
      hits[k] ??= []
      hits[k].push(f.slice(dir.length + 1))
    }
  }
  if (scripts.length || Object.keys(hits).length)
    report[id] = {
      installScripts: scripts.map((s) => `${s}: ${pj.scripts[s]}`),
      ...Object.fromEntries(
        Object.entries(hits).map(([k, v]) => [
          k,
          v.length > 3 ? [...v.slice(0, 3), `+${v.length - 3} more`] : v,
        ]),
      ),
    }
}
console.log(JSON.stringify(report, null, 1))
