/**
 * M2a diff-scope guard, shared by the M2A-08 acceptance row and its tests.
 *
 * The guard is only meaningful for an **M2a slice branch**: a branch that
 * changes the M2a surface. On any other branch (a docs, transport or
 * experimental change) it says so and applies no diff-scope restriction, so
 * `bun run check` stays honest for work that is not part of the M2a slice.
 *
 * The strict gate for an M2a slice is `scripts/mvp/scope-check.ts`, which takes
 * its base explicitly and always enforces the surface.
 */
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

export const ALLOWED_PREFIXES = ['src/mvp/', 'tests/mvp/', 'scripts/mvp/', 'docs/mvp/'] as const

/** A branch is an M2a slice branch when it changes the M2a code or its tests. */
export const SLICE_PREFIXES = ['src/mvp/', 'tests/mvp/'] as const

export interface ScopeInputs {
  base: string
  changedFiles: string[]
}

export interface ScopeDecision {
  kind: 'enforce' | 'skip'
  /** True when the diff-scope assertions must run. */
  enforced: boolean
  /** Why the guard is skipped; undefined when it is enforced. */
  reason?: string
  changedFiles: string[]
  outside: string[]
  g7Violations: string[]
}

/** Slice-relative prefix test: `path` is one of the named directories or below. */
const under = (path: string, prefix: string): boolean =>
  path.length >= prefix.length && path.slice(0, prefix.length) === prefix

const underAny = (path: string, prefixes: readonly string[]): boolean =>
  prefixes.some(prefix => under(path, prefix))

/**
 * Decide whether the diff-scope assertions apply. Pure: the caller supplies the
 * base and the changed paths.
 */
export function decideScope({ base, changedFiles }: ScopeInputs): ScopeDecision {
  const outside = changedFiles.filter(path => !underAny(path, ALLOWED_PREFIXES))
  const g7Violations = changedFiles.filter(path => /g7/i.test(path))
  const isSlice = changedFiles.some(path => underAny(path, SLICE_PREFIXES))
  if (isSlice) return { kind: 'enforce', enforced: true, changedFiles, outside, g7Violations }
  return {
    kind: 'skip',
    enforced: false,
    reason:
      'M2A-08: not an M2a slice branch — no changed path under src/mvp/ or tests/mvp/ against base '
      + `${base}, so the M2a diff-scope assertions do not apply (the diff-scope gate is ${base}..HEAD). `
      + 'The strict M2a gate is `bun run scripts/mvp/scope-check.ts`, which takes its base explicitly.',
    changedFiles,
    outside,
    g7Violations,
  }
}

/**
 * `git` from a fixed set of trusted directories and a fixed environment: the
 * checkout under test is passed as `cwd` and must never be able to shadow the
 * binary through an inherited `PATH`.
 */
const GIT = ['/usr/bin/git', '/bin/git', '/usr/local/bin/git'].find(candidate => existsSync(candidate)) ?? 'git'
const GIT_ENV = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }

const git = (cwd: string, args: string[]) =>
  spawnSync(GIT, args, { cwd, encoding: 'utf8', env: GIT_ENV })

/** Merge base with the first available of `origin/main`, then `main`. */
export function resolveScopeBase(cwd: string): string | undefined {
  for (const ref of ['origin/main', 'main']) {
    const result = git(cwd, ['merge-base', ref, 'HEAD'])
    if (result.status === 0) return result.stdout.trim()
  }
  return undefined
}

export function changedFilesAgainst(cwd: string, base: string): string[] {
  return git(cwd, ['diff', '--name-only', base])
    .stdout.split('\n').map(line => line.trim()).filter(Boolean)
}

export function contractDiffersFrom(cwd: string, base: string): boolean {
  return git(cwd, ['diff', '--quiet', base, '--', 'src/contract.ts']).status !== 0
}
