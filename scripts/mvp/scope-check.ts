#!/usr/bin/env bun
/**
 * M2A-08 scope and invariant check.
 *
 * Compares the branch against its merge base with origin/main and fails on a
 * changed path outside the M2a surface, a src/contract.ts change, a G7 change,
 * or a forbidden import/secret reference in the M2a code. Read-only.
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repoRoot = resolve(import.meta.dir, '../..')
const ALLOWED_PREFIXES = ['src/mvp/', 'tests/mvp/', 'scripts/mvp/', 'docs/mvp/']

const run = (command: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
  const result = Bun.spawnSync({
    cmd: [command, ...args],
    cwd: repoRoot,
    stdout: 'pipe',
    stderr: 'pipe',
  })
  return {
    status: result.success ? 0 : (result.exitCode ?? 1),
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  }
}

const fail = (message: string): never => {
  console.error(`M2A-08 FAIL: ${message}`)
  process.exit(1)
}

const resolveBase = (): string => {
  for (const candidate of ['origin/main', 'main']) {
    const mergeBase = run('git', ['merge-base', candidate, 'HEAD'])
    if (mergeBase.status === 0) return mergeBase.stdout.trim()
  }
  return fail('no origin/main or main ref is available to compute the scope base')
}

const base = resolveBase()
const diff = run('git', ['diff', '--name-only', base])
if (diff.status !== 0) fail(`git diff failed: ${diff.stderr.trim()}`)
const changedFiles = diff.stdout.split('\n').map(line => line.trim()).filter(Boolean)

const outside = changedFiles.filter(path => !ALLOWED_PREFIXES.some(prefix => path.startsWith(prefix)))
if (outside.length) fail(`changed outside the M2a surface: ${outside.join(', ')}`)

const contract = run('git', ['diff', '--quiet', base, '--', 'src/contract.ts'])
if (contract.status !== 0) fail('src/contract.ts differs from the merge base')

const g7 = changedFiles.filter(path => /g7/i.test(path))
if (g7.length) fail(`G7 artifacts changed: ${g7.join(', ')}`)

const scanned = run('git', ['ls-files', 'src/mvp/m2a', 'scripts/mvp/acceptance.ts'])
  .stdout.split('\n').map(line => line.trim()).filter(Boolean)

const FORBIDDEN: Array<{ label: string; pattern: RegExp; only?: RegExp }> = [
  // The runtime slice must never reference the key. The harness may name it to record absence.
  { label: 'Sandcovery API key', pattern: /SANDCOVERY_API_KEY/, only: /^src\/mvp\/m2a\// },
  { label: 'Sandcovery provider import', pattern: /providers\/sandcovery|from ['"][^'"]*sandcovery/ },
  { label: 'DSH import', pattern: /dsh-superagent|from ['"][^'"]*dsh\b/ },
  { label: 'signing or authority', pattern: /createSign|signAuthority|grantAuthority|verifySignature/ },
]

const forbiddenMatches: string[] = []
for (const file of scanned) {
  const text = readFileSync(join(repoRoot, file), 'utf8')
  text.split('\n').forEach((line, index) => {
    for (const rule of FORBIDDEN) {
      if (rule.only && !rule.only.test(file)) continue
      if (rule.pattern.test(line)) forbiddenMatches.push(`${file}:${index + 1}: ${rule.label}`)
    }
  })
}
if (forbiddenMatches.length) fail(`forbidden references: ${forbiddenMatches.join('; ')}`)

console.log(JSON.stringify({
  base,
  changedFiles,
  contractUnchanged: true,
  g7Unchanged: true,
  forbiddenMatches,
}))
