/**
 * The M2A-08 diff-scope guard must stay strict for an M2a slice branch and must
 * not govern branches that merely share this checkout: a docs-only change has to
 * run `bun run check` green, while an M2a slice branch with a path outside the
 * M2a surface still fails M2A-08.
 *
 * The branch cases copy the working tree (without node_modules, tmp, .git) into
 * a scratch repository under `tmp/`, so nothing here writes to the real branch.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  ALLOWED_PREFIXES,
  SLICE_PREFIXES,
  changedFilesAgainst,
  contractDiffersFrom,
  decideScope,
  resolveScopeBase,
} from './m2a-scope.ts'

const repoRoot = resolve(import.meta.dir, '../..')
const scratchRoot = resolve(repoRoot, 'tmp/m2a-scope')

/** Marker the M2A-08 row prints when it skips the diff-scope assertions. */
const SKIP_MARKER = 'not an M2a slice branch'

/** The same fixed `git` the scope helpers use; tests must not depend on `PATH`. */
const GIT = ['/usr/bin/git', '/bin/git', '/usr/local/bin/git'].find(candidate => existsSync(candidate)) ?? 'git'
const GIT_ENV = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }

const git = (cwd: string, args: string[]) => spawnSync(GIT, args, { cwd, encoding: 'utf8', env: GIT_ENV })

const requireOk = (cwd: string, args: string[]): string => {
  const result = git(cwd, args)
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim() || result.stdout.trim()}`)
  }
  return result.stdout
}

/**
 * Copy the tree without `node_modules`, `.git` or `tmp/`. `tmp/` holds the
 * scratch root, which a branch test running inside a scratch checkout would
 * otherwise copy into itself.
 */
function copyTree(from: string, destination: string): void {
  mkdirSync(destination, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name)
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'tmp') continue
    cpSync(source, join(destination, entry.name), { recursive: true })
  }
}

/** A scratch repository whose `main` is the working tree and whose HEAD is a branch off it. */
function scratchRepo(name: string): string {
  const destination = join(scratchRoot, name)
  rmSync(destination, { recursive: true, force: true })
  copyTree(repoRoot, destination)
  requireOk(destination, ['init', '-q', '-b', 'main'])
  requireOk(destination, ['add', '-A'])
  requireOk(destination, [
    '-c', 'user.name=m2a-scope', '-c', 'user.email=m2a-scope@example.invalid',
    'commit', '-q', '-m', 'base',
  ])
  requireOk(destination, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])
  requireOk(destination, ['switch', '-q', '-c', 'branch-under-test'])
  return destination
}

function commitChange(dir: string, path: string, text: string): void {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), text)
  requireOk(dir, ['add', '--', path])
  requireOk(dir, [
    '-c', 'user.name=m2a-scope', '-c', 'user.email=m2a-scope@example.invalid',
    'commit', '-q', '-m', `change ${path}`,
  ])
}

/** Runs the M2A-08 row only; returns whether it passed. */
function runM2a08(dir: string): { passed: boolean; output: string } {
  const result = spawnSync(
    process.execPath,
    ['test', 'tests/mvp/m2a-acceptance.spec.ts', '-t', 'M2A-08'],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } },
  )
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`
  return { passed: result.status === 0, output }
}

afterAll(() => {
  rmSync(scratchRoot, { recursive: true, force: true })
})

describe('decideScope', () => {
  const base = 'a'.repeat(40)

  test('a docs-only branch skips the diff-scope assertions and says why', () => {
    const decision = decideScope({
      base,
      changedFiles: ['docs/experimental/memo.md', 'README.md'],
    })
    expect(decision.enforced).toBe(false)
    expect(decision.reason).toContain(SKIP_MARKER)
    expect(decision.reason).toContain(base)
    expect(decision.reason).toContain('scripts/mvp/scope-check.ts')
  })

  test('an M2a slice branch enforces the assertions and names the violating paths', () => {
    const decision = decideScope({
      base,
      changedFiles: ['src/mvp/m2a/runner.ts', 'tests/mvp/m2a-runner.spec.ts', 'docs/experimental/memo.md'],
    })
    expect(decision.enforced).toBe(true)
    expect(decision.reason).toBeUndefined()
    expect(decision.outside).toEqual(['docs/experimental/memo.md'])
  })

  test('an allowed src/mvp/ change alone is not enough to skip anything it brings along', () => {
    const decision = decideScope({ base, changedFiles: ['src/mvp/version.ts', 'src/contract.ts'] })
    expect(ALLOWED_PREFIXES).toContain('src/mvp/')
    expect(SLICE_PREFIXES).toContain('src/mvp/')
    expect(decision.enforced).toBe(true)
    expect(decision.outside).toEqual(['src/contract.ts'])
  })

  test('a G7 artifact on an M2a slice branch is still a violation', () => {
    const decision = decideScope({ base, changedFiles: ['src/mvp/m2a/runner.ts', 'docs/mvp/g7-notes.md'] })
    expect(decision.enforced).toBe(true)
    expect(decision.g7Violations).toEqual(['docs/mvp/g7-notes.md'])
  })
})

describe('M2A-08 row on a real branch', () => {
  test('a branch touching only docs/experimental/ passes M2A-08 and prints the skip reason', () => {
    const dir = scratchRepo('docs-only')
    commitChange(dir, 'docs/experimental/68-memo.md', '# memo\n\nNot part of the M2a slice.\n')

    const base = resolveScopeBase(dir)
    expect(base).toBeDefined()
    expect(changedFilesAgainst(dir, base!).sort()).toEqual(['docs/experimental/68-memo.md'])
    expect(decideScope({ base: base!, changedFiles: changedFilesAgainst(dir, base!) }).enforced).toBe(false)

    const { passed, output } = runM2a08(dir)
    expect(output).toContain(SKIP_MARKER)
    expect(passed, output).toBe(true)
  })

  test('a branch touching src/mvp/ outside the M2a surface still fails M2A-08', () => {
    const dir = scratchRepo('mvp-outside')
    commitChange(dir, 'src/mvp/version.ts', `${readFileSync(join(repoRoot, 'src/mvp/version.ts'), 'utf8')}\n`)
    commitChange(dir, 'src/adapter.ts', `${readFileSync(join(repoRoot, 'src/adapter.ts'), 'utf8')}\n`)

    const base = resolveScopeBase(dir)
    expect(base).toBeDefined()
    expect(changedFilesAgainst(dir, base!).sort()).toEqual(['src/adapter.ts', 'src/mvp/version.ts'])
    const decision = decideScope({ base: base!, changedFiles: changedFilesAgainst(dir, base!) })
    expect(decision.enforced).toBe(true)
    expect(decision.outside).toEqual(['src/adapter.ts'])
    expect(contractDiffersFrom(dir, base!)).toBe(false)

    const { passed, output } = runM2a08(dir)
    expect(output).not.toContain(SKIP_MARKER)
    expect(output).toContain('changed outside the M2a surface')
    expect(passed).toBe(false)
  })
})
