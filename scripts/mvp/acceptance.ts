#!/usr/bin/env bun
/**
 * M2a acceptance harness (docs/mvp/m2a-acceptance-harness.md).
 *
 * Runs every manifest row as a recorded command with a scrubbed environment, a
 * per-row timeout and no interactive input; evaluates its predicates in order;
 * runs cleanup even after a failure; and writes raw logs, per-row JSON and
 * summary.json under the evidence directory.
 *
 * Exit codes: 0 all selected rows PASS, 1 any FAIL, 2 BLOCKED and no FAIL,
 * 3 harness error.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { release } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const repoRoot = resolve(import.meta.dir, '../..')

const PREDICATE_OPS = ['==', '!=', '>', '>=', '<', '<=', 'contains', 'matches', 'exists'] as const
type PredicateOp = typeof PREDICATE_OPS[number]

interface PredicateSpec {
  expr: string
  path: string
  op: PredicateOp
  value?: unknown
}

interface ManifestRow {
  id: string
  specRef?: string
  requires?: string[]
  command: string | null
  timeoutSeconds: number
  predicates: PredicateSpec[]
  cleanup: string | null
  negativeControls?: string[]
}

interface Manifest {
  manifestVersion: string
  rows: ManifestRow[]
}

interface PredicateResult {
  expr: string
  expected: unknown
  actual: unknown
  ok: boolean
}

interface CommandResult {
  exitCode: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  durationMs: number
}

interface RowResult {
  id: string
  status: 'PASS' | 'FAIL' | 'BLOCKED'
  reason?: string
  startedAt: string
  finishedAt: string
  command: string | null
  exitCode: number | null
  predicates: PredicateResult[]
  artifacts: string[]
  cleanup?: { command: string; exitCode: number | null }
  durationMs: number
}

interface Summary {
  runId: string
  manifest: string
  manifestDigest: string
  startedAt: string
  finishedAt: string
  environment: Record<string, unknown>
  rows: RowResult[]
  totals: { pass: number; fail: number; blocked: number }
  verdict: 'PASS' | 'FAIL' | 'BLOCKED'
}

interface Options {
  manifest: string
  runId: string
  only?: string[]
  keepGoing: boolean
  evidenceDir: string
}

const parseOptions = (argv: string[]): Options => {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]!
    if (argument === '--keep-going') {
      flags.add(argument)
      continue
    }
    if (!['--manifest', '--run-id', '--only', '--evidence-dir'].includes(argument)) {
      throw new Error(`Unknown argument: ${argument}`)
    }
    const value = argv[index + 1]
    if (value === undefined) throw new Error(`Missing value for ${argument}`)
    values.set(argument, value)
    index += 1
  }
  const runId = values.get('--run-id')
    ?? `m2a-${new Date().toISOString().replace(/[:.]/g, '-')}`
  return {
    manifest: values.get('--manifest') ?? 'docs/mvp/m2a-acceptance.manifest.json',
    runId,
    only: values.get('--only')?.split(',').map(item => item.trim()).filter(Boolean),
    keepGoing: flags.has('--keep-going'),
    evidenceDir: values.get('--evidence-dir') ?? join('tmp/m2a-evidence', runId),
  }
}

const validateManifest = (value: unknown): Manifest => {
  if (!value || typeof value !== 'object') throw new Error('Manifest must be an object')
  const manifest = value as Manifest
  if (!Array.isArray(manifest.rows)) throw new Error('Manifest rows must be an array')
  const ids = new Set<string>()
  for (const [index, row] of manifest.rows.entries()) {
    const where = `rows[${index}]`
    if (typeof row.id !== 'string' || !row.id) throw new Error(`${where}.id must be a non-empty string`)
    if (ids.has(row.id)) throw new Error(`Duplicate row id: ${row.id}`)
    ids.add(row.id)
    if (!(row.command === null || typeof row.command === 'string')) {
      throw new Error(`${where}.command must be a string or null`)
    }
    if (typeof row.timeoutSeconds !== 'number' || !(row.timeoutSeconds > 0)) {
      throw new Error(`${where}.timeoutSeconds must be a positive number`)
    }
    if (!Array.isArray(row.predicates)) throw new Error(`${where}.predicates must be an array`)
    for (const [predicateIndex, predicate] of row.predicates.entries()) {
      const predicateWhere = `${where}.predicates[${predicateIndex}]`
      if (typeof predicate.expr !== 'string' || !predicate.expr) throw new Error(`${predicateWhere}.expr must be a string`)
      if (typeof predicate.path !== 'string') throw new Error(`${predicateWhere}.path must be a string`)
      if (!PREDICATE_OPS.includes(predicate.op)) throw new Error(`${predicateWhere}.op is not supported: ${predicate.op}`)
      if (predicate.op !== 'exists' && !('value' in predicate)) throw new Error(`${predicateWhere}.value is required`)
    }
    if (!(row.cleanup === null || typeof row.cleanup === 'string')) {
      throw new Error(`${where}.cleanup must be a string or null`)
    }
  }
  return manifest
}

const scrubbedEnvironment = (privateRoot: string): Record<string, string> => ({
  // Fixed, trusted directories only; Bun's own directory is resolved from the running binary.
  PATH: [...new Set([dirname(process.execPath), '/usr/local/bin', '/usr/bin', '/bin'])].join(':'),
  HOME: privateRoot,
  TMPDIR: privateRoot,
  LANG: 'C.UTF-8',
  LC_ALL: 'C.UTF-8',
  TERM: 'dumb',
  CI: '1',
  // The CLI selects its adapter from trusted configuration; rows that invoke it
  // must say explicitly which one they mean.
  FER_MVP_PROVIDER: 'fake',
})

async function runCommand(
  command: string,
  timeoutSeconds: number,
  env: Record<string, string>,
): Promise<CommandResult> {
  const started = Date.now()
  const proc = Bun.spawn(['/bin/bash', '-c', command], {
    cwd: repoRoot,
    env,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const stdoutPromise = new Response(proc.stdout).text()
  const stderrPromise = new Response(proc.stderr).text()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    proc.kill('SIGKILL')
  }, Math.max(1, timeoutSeconds) * 1000)
  try {
    const exitCode = await proc.exited
    const [stdout, stderr] = await Promise.all([stdoutPromise, stderrPromise])
    return { exitCode, stdout, stderr, timedOut, durationMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

const resolvePath = (context: unknown, path: string): unknown => {
  if (!path) return context
  return path.split('.').reduce<unknown>((value, key) => {
    if (value === null || value === undefined) return undefined
    if (Array.isArray(value)) {
      const index = Number(key)
      return Number.isInteger(index) ? value[index] : undefined
    }
    if (typeof value === 'object') return (value as Record<string, unknown>)[key]
    return undefined
  }, context)
}

const display = (value: unknown): unknown => {
  if (typeof value === 'string' && value.length > 512) return `${value.slice(0, 512)}...[truncated]`
  return value
}

const evaluatePredicate = (spec: PredicateSpec, context: unknown): PredicateResult => {
  const actual = resolvePath(context, spec.path)
  let ok = false
  switch (spec.op) {
    case '==': ok = isDeepStrictEqual(actual, spec.value); break
    case '!=': ok = !isDeepStrictEqual(actual, spec.value); break
    case '>': ok = typeof actual === 'number' && typeof spec.value === 'number' && actual > spec.value; break
    case '>=': ok = typeof actual === 'number' && typeof spec.value === 'number' && actual >= spec.value; break
    case '<': ok = typeof actual === 'number' && typeof spec.value === 'number' && actual < spec.value; break
    case '<=': ok = typeof actual === 'number' && typeof spec.value === 'number' && actual <= spec.value; break
    case 'contains':
      ok = typeof actual === 'string'
        ? actual.includes(String(spec.value))
        : Array.isArray(actual)
          ? actual.some(item => isDeepStrictEqual(item, spec.value))
          : false
      break
    case 'matches': ok = typeof actual === 'string' && new RegExp(String(spec.value)).test(actual); break
    case 'exists': ok = actual !== undefined; break
  }
  return { expr: spec.expr, expected: spec.value, actual: display(actual), ok }
}

/** Last JSON object/array line on stdout, if the command emits machine-readable output. */
const parseOutput = (stdout: string): unknown => {
  const lines = stdout.split('\n').map(line => line.trim()).filter(Boolean)
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]!
    if (!line.startsWith('{') && !line.startsWith('[')) continue
    try {
      return JSON.parse(line)
    } catch {
      // Keep scanning: logs may contain non-JSON braces before the payload.
    }
  }
  return undefined
}

const gitHead = (): string => {
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : 'unknown'
}

async function main(): Promise<number> {
  const options = parseOptions(process.argv.slice(2))
  const manifestPath = resolve(repoRoot, options.manifest)
  const manifestBytes = new Uint8Array(await Bun.file(manifestPath).arrayBuffer())
  const manifest = validateManifest(JSON.parse(new TextDecoder().decode(manifestBytes)))
  const manifestDigest = `sha256:${createHash('sha256').update(manifestBytes).digest('hex')}`

  const selected = options.only
    ? manifest.rows.filter(row => options.only!.includes(row.id))
    : manifest.rows
  const known = new Set(manifest.rows.map(row => row.id))
  for (const id of options.only ?? []) {
    if (!known.has(id)) throw new Error(`--only references an unknown row: ${id}`)
  }

  const evidenceDir = resolve(repoRoot, options.evidenceDir)
  await mkdir(evidenceDir, { recursive: true })
  await writeFile(join(evidenceDir, 'manifest.json'), manifestBytes)

  // Commands get a private home/temp root, never the shared public /tmp.
  const privateRoot = join(evidenceDir, 'tmp')
  await mkdir(privateRoot, { recursive: true, mode: 0o700 })
  const env = scrubbedEnvironment(privateRoot)
  const environment = {
    uname: release(),
    bun: Bun.version,
    gitHead: gitHead(),
    manifestDigest,
    platform: process.platform,
    cwd: repoRoot,
    sandcoveryApiKeyAbsent: !('SANDCOVERY_API_KEY' in env),
    parentSandcoveryApiKeyPresent: process.env.SANDCOVERY_API_KEY !== undefined,
    scrubbedEnvironmentKeys: Object.keys(env).sort((left, right) => left.localeCompare(right)),
  }
  await writeFile(join(evidenceDir, 'environment.json'), `${JSON.stringify(environment, null, 2)}\n`)

  const startedAt = new Date().toISOString()
  const rows: RowResult[] = []
  let stopped = false

  for (const row of selected) {
    if (stopped) {
      rows.push({
        id: row.id,
        status: 'BLOCKED',
        reason: 'not-run-after-failure',
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
        command: null,
        exitCode: null,
        predicates: [],
        artifacts: [],
        durationMs: 0,
      })
      continue
    }

    const rowStartedAt = new Date().toISOString()
    const artifacts: string[] = []
    if (row.command === null) {
      rows.push({
        id: row.id,
        status: 'BLOCKED',
        reason: 'not-implemented',
        startedAt: rowStartedAt,
        finishedAt: new Date().toISOString(),
        command: null,
        exitCode: null,
        predicates: [],
        artifacts: [],
        durationMs: 0,
      })
      continue
    }

    const result = await runCommand(row.command, row.timeoutSeconds, env)
    const stdoutLog = `${row.id}.stdout.log`
    const stderrLog = `${row.id}.stderr.log`
    await writeFile(join(evidenceDir, stdoutLog), result.stdout)
    await writeFile(join(evidenceDir, stderrLog), result.stderr)
    artifacts.push(stdoutLog, stderrLog)

    const context = {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      output: parseOutput(result.stdout),
    }
    const predicates: PredicateResult[] = []
    let predicateFailed = false
    for (const spec of row.predicates) {
      const evaluated = evaluatePredicate(spec, context)
      predicates.push(evaluated)
      if (!evaluated.ok) {
        predicateFailed = true
        break
      }
    }

    let status: RowResult['status'] = 'PASS'
    let reason: string | undefined
    if (result.timedOut) {
      status = 'FAIL'
      reason = 'timeout'
    } else if (predicateFailed) {
      status = 'FAIL'
      reason = 'predicate-failed'
    } else if (result.exitCode !== 0) {
      status = 'FAIL'
      reason = 'predicate-failed'
    }

    let cleanup: RowResult['cleanup']
    if (row.cleanup) {
      const cleanupResult = await runCommand(row.cleanup, Math.min(row.timeoutSeconds, 60), env)
      cleanup = { command: row.cleanup, exitCode: cleanupResult.exitCode }
      const cleanupLog = `${row.id}.cleanup.log`
      await writeFile(join(evidenceDir, cleanupLog), `${cleanupResult.stdout}\n--- stderr ---\n${cleanupResult.stderr}`)
      artifacts.push(cleanupLog)
      if (cleanupResult.exitCode !== 0 && status === 'PASS') {
        status = 'FAIL'
        reason = 'harness-error'
      }
    }

    const rowResult: RowResult = {
      id: row.id,
      status,
      ...(reason ? { reason } : {}),
      startedAt: rowStartedAt,
      finishedAt: new Date().toISOString(),
      command: row.command,
      exitCode: result.exitCode,
      predicates,
      artifacts,
      ...(cleanup ? { cleanup } : {}),
      durationMs: result.durationMs,
    }
    rows.push(rowResult)
    await writeFile(join(evidenceDir, `${row.id}.json`), `${JSON.stringify(rowResult, null, 2)}\n`)
    if (status === 'FAIL' && !options.keepGoing) stopped = true
  }

  const totals = {
    pass: rows.filter(row => row.status === 'PASS').length,
    fail: rows.filter(row => row.status === 'FAIL').length,
    blocked: rows.filter(row => row.status === 'BLOCKED').length,
  }
  const verdict: Summary['verdict'] = totals.fail > 0 ? 'FAIL' : totals.blocked > 0 ? 'BLOCKED' : 'PASS'
  const summary: Summary = {
    runId: options.runId,
    manifest: options.manifest,
    manifestDigest,
    startedAt,
    finishedAt: new Date().toISOString(),
    environment,
    rows,
    totals,
    verdict,
  }
  await writeFile(join(evidenceDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)

  for (const row of rows) {
    const detail = row.reason ? ` (${row.reason})` : ''
    console.log(`${row.id.padEnd(8)} ${row.status.padEnd(8)}${detail} ${row.durationMs}ms`)
  }
  console.log(`Verdict: ${verdict} (${totals.pass} pass, ${totals.fail} fail, ${totals.blocked} blocked)`)
  console.log(`Evidence: ${join(evidenceDir, 'summary.json')}`)

  return verdict === 'PASS' ? 0 : verdict === 'FAIL' ? 1 : 2
}

if (import.meta.main) {
  try {
    process.exitCode = await main()
  } catch (error) {
    console.error(`acceptance harness error: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 3
  }
}
