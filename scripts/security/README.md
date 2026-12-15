# Dependency security scan

Org policy (D9): every third-party library gets scanned **before** it is installed or used. These scripts make the scan repeatable. They only read registry metadata and package files as text. None of them executes package code.

## Procedure

```sh
SCAN=$(mktemp -d)                         # isolated folder, outside the repo
cp package.json .npmrc "$SCAN"/           # or a package.json listing only the candidates
(cd "$SCAN" && npm install --ignore-scripts --no-fund)   # downloads the tree, runs no install scripts

# 1. Known vulnerabilities (GitHub advisory DB)
(cd "$SCAN" && npm audit)
# 2. Registry signatures + provenance attestations
(cd "$SCAN" && npm audit signatures)
# 3. Install scripts, deprecations, non-registry tarballs
node scripts/security/lock-report.mjs "$SCAN/package-lock.json" "$SCAN/pkgs.json"
# 4. OSV.dev (includes MAL-* malware advisories). Sends only public package names and versions.
node scripts/security/osv.mjs "$SCAN/pkgs.json"
# 5. Release age (anything younger than 14 days) and long-unmaintained packages
node scripts/security/ages.mjs "$SCAN/pkgs.json" 14
# 6. Static heuristics: child_process, eval, raw sockets, secret paths, obfuscation,
#    base64/hex payloads, exfiltration endpoints, known IOCs (axios/plain-crypto-js, Shai-Hulud, TeamPCP)
node scripts/security/heuristics.mjs "$SCAN/node_modules" > "$SCAN/heuristics.json"
```

Review every heuristic hit in context before accepting. Build tools legitimately use `child_process`, `eval` and sockets; what matters is _why_ the code uses them.

To pick versions that respect the 14-day cooldown:

```sh
node scripts/security/pick-versions.mjs 2026-11-30 react vite hono@4
```

## Guardrails always on (`.npmrc`)

- `ignore-scripts=true`: no lifecycle scripts run on install.
- `min-release-age=14`: npm refuses versions published less than 14 days ago, which defends against hijacked releases (the axios compromise of 2026-03-31 was live for about 3 hours).
- `allow-git=none`: no git dependencies.
- `save-exact=true`: exact pins, and the lockfile is committed.

Reports live in `docs/security/`.
