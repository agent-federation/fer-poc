/**
 * Executable M2A-01…M2A-09 acceptance rows.
 *
 * Each test is addressed by the manifest command
 * `bun test tests/mvp/m2a-acceptance.spec.ts -t 'M2A-0X'`. The harness also
 * requires `1 pass` / `0 fail`, so a silently non-matching filter cannot pass.
 */
import { afterEach, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { JsonLifecycleStore } from '../../src/lifecycle.ts'
import { artifactRef, decodeArtifact } from '../../src/mvp/m2a/artifacts.ts'
import { FakeExecutionProvider, type FakeProviderScenario } from '../../src/mvp/m2a/fake-provider.ts'
import { runM2a, type M2aRunOutcome, type M2aRunnerOptions } from '../../src/mvp/m2a/runner.ts'
import { BoundedStderr, M2A_EXIT_CODES, readExecuteFrame } from '../../src/mvp/m2a/transport.ts'
import { checkPartialEvidence, checkResponse, isCleanSuccess } from '../../src/mvp/predicates.ts'
import { MvpResponseSchema } from '../../src/mvp/response.ts'
import { ConfiguredProviderRegistry } from '../../src/mvp/termination.ts'
import { MVP_INPUT_LIMITS } from '../../src/mvp/version.ts'
import {
  cleanupTempDirs,
  executeLine,
  fixedClock,
  frameOf,
  mvpRequest,
  tempLifecyclePath,
  type MvpRequestOverrides,
} from './m2a-fixtures.ts'
import { changedFilesAgainst, contractDiffersFrom, decideScope, resolveScopeBase } from './m2a-scope.ts'
import { referenceSha256 } from './reference-digest.ts'

const repoRoot = resolve(import.meta.dir, '../..')
const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')

const resultOf = (outcome: M2aRunOutcome) => {
  if (outcome.response?.kind !== 'result') throw new Error(`Expected a result, got ${JSON.stringify(outcome.response)}`)
  return outcome.response
}

const errorOf = (outcome: M2aRunOutcome) => {
  if (outcome.response?.kind !== 'error') throw new Error(`Expected an error, got ${JSON.stringify(outcome.response)}`)
  return outcome.response
}

const frameLines = (outcome: M2aRunOutcome): string[] =>
  outcome.frame ? new TextDecoder().decode(outcome.frame).split('\n').filter(Boolean) : []

interface RunOptions {
  scenario?: FakeProviderScenario
  request?: MvpRequestOverrides
  runner?: Partial<Omit<M2aRunnerOptions, 'frame' | 'registry' | 'adapterId' | 'lifecycle'>>
  line?: string
}

async function run(options: RunOptions = {}) {
  const provider = new FakeExecutionProvider({ scenario: options.scenario })
  const lifecycle = new JsonLifecycleStore(await tempLifecyclePath())
  const line = options.line ?? executeLine(options.request)
  const outcome = await runM2a({
    frame: frameOf(line),
    registry: new ConfiguredProviderRegistry([provider]),
    adapterId: 'fake',
    lifecycle,
    clock: fixedClock(),
    diagnostics: { write: () => {} },
    ...options.runner,
  })
  return { provider, lifecycle, outcome }
}

async function* streamOf(chunks: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const chunk of chunks) yield chunk
}

const errorCode = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise
  } catch (error) {
    return (error as { code?: string }).code ?? 'no-code'
  }
  throw new Error('Expected a rejection')
}

afterEach(cleanupTempDirs)

test('M2A-01 one bounded fake-provider execution yields a consistent result', async () => {
  const { outcome, provider } = await run()
  expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
  const result = resultOf(outcome)
  expect(MvpResponseSchema.safeParse(result).success).toBe(true)
  expect(result.receipt.workload).toBeDefined()
  expect(result.receipt.termination).toBeDefined()
  expect(result.receipt.usage).toBeDefined()
  expect(checkResponse(result).predicates.filter(item => item.outcome === 'FAIL')).toEqual([])
  expect(provider.calls.create).toBe(1)
  expect(provider.calls.exec).toBe(1)
  expect(frameLines(outcome)).toHaveLength(1)
})

test('M2A-02 NDJSON profile: one frame; second, truncated and oversize rejected; stderr bounded', async () => {
  const valid = await run({ line: `${executeLine()}\n` })
  expect(valid.outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
  expect(frameLines(valid.outcome)).toHaveLength(1)

  const second = await run({ line: `${executeLine()}\n${executeLine({ executionId: 'exec-2' })}\n` })
  expect(second.outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
  expect(second.provider.calls.create).toBe(0)

  const truncated = await run({ line: executeLine().slice(0, 60) })
  expect(truncated.outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)

  const oversize = await errorCode(readExecuteFrame(streamOf([
    new Uint8Array(MVP_INPUT_LIMITS.maxRequestLineBytes + 2),
  ])))
  expect(oversize).toBe('protocol_error')

  const chunks: string[] = []
  const stderr = new BoundedStderr(text => chunks.push(text), 32)
  stderr.write('x'.repeat(100))
  expect(stderr.truncated).toBe(true)
  expect(chunks.join('')).toContain('[stderr truncated at 32 bytes]')
})

test('M2A-03 a 404 teardown is unknown, never confirmed', async () => {
  const { outcome, lifecycle, provider } = await run({ scenario: { terminate: 'ambiguous-404' } })
  const error = errorOf(outcome)
  expect(error.code).toBe('cleanup_unknown')
  expect(error.partial?.receipt?.termination).toMatchObject({ cleanup: 'unknown', basis: 'ambiguous-404' })
  expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
  expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
    phase: 'cleanup_unknown',
    cleanup: 'cleanup_unknown',
  })
  expect((await lifecycle.pending()).map(item => item.executionId)).toContain('exec-m2a-1')
  expect(provider.liveResources()).toHaveLength(1)
})

test('M2A-04 a failed teardown keeps partial evidence and stays distinct from unknown', async () => {
  const { outcome } = await run({ scenario: { terminate: 'failed' } })
  const error = errorOf(outcome)
  expect(error.code).toBe('cleanup_failed')
  expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_failed' })
  expect(error.partial?.receipt).toBeDefined()
  expect(error.partial?.report).toBeDefined()
  expect(error.partial?.artifacts).toHaveLength(1)
  expect(checkPartialEvidence(error, {
    receipt: error.partial!.receipt,
    report: error.partial!.report,
    artifacts: error.partial!.artifacts,
  }).outcome).toBe('PASS')
  expect(isCleanSuccess(error.partial!.receipt!)).toBe(false)
})

test('M2A-05 artifact transport recomputes metadata; tampering, overflow and traversal rejected', async () => {
  const happy = await run()
  const result = resultOf(happy.outcome)
  const bytes = decodeArtifact(result.artifacts[0]!)
  expect(result.receipt.usage.outputBytes).toBe(bytes.length)
  expect(result.receipt.execution.outputs).toEqual(result.artifacts.map(artifactRef))

  for (const collect of ['tamper-digest', 'tamper-bytes', 'tamper-data'] as const) {
    const tampered = await run({ scenario: { collect } })
    expect(errorOf(tampered.outcome).code).toBe('artifact_integrity_mismatch')
  }

  const oversized = await run({ request: { maxOutputBytes: 8 }, scenario: { collect: 'oversize' } })
  expect(errorOf(oversized.outcome).code).toBe('output_limit_exceeded')

  const traversal = await run({ request: { expectedOutputPaths: ['/../../etc/passwd'] } })
  expect(traversal.outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
  expect(errorOf(traversal.outcome).code).toBe('path_invalid')
  expect(traversal.provider.calls.create).toBe(0)
})

test('M2A-06 the tamper matrix is rejected while the control run passes', async () => {
  const control = await run()
  expect(control.outcome.response?.kind).toBe('result')

  const base = executeLine({ executionId: 'exec-digest-a' })
  const spaced = base.replace('"mvpVersion":"fer.mvp/0"', '"mvpVersion": "fer.mvp/0"')
  const first = await run({ line: base })
  const second = await run({ line: spaced })
  expect(first.outcome.response?.requestDigest).toBe(`sha256:${hex(referenceSha256(frameOf(base)))}`)
  expect(second.outcome.response?.requestDigest).not.toBe(first.outcome.response?.requestDigest)

  const assertion = await run({ request: { provider: 'sandcovery' } })
  expect(errorOf(assertion.outcome).code).toBe('provider_mismatch')

  const egress = await run({ scenario: { create: 'widened-egress' } })
  expect(errorOf(egress.outcome).code).toBe('egress_mismatch')

  const artifact = await run({ scenario: { collect: 'tamper-digest' } })
  expect(errorOf(artifact.outcome).code).toBe('artifact_integrity_mismatch')

  const tamperedUsage = structuredClone(resultOf(control.outcome))
  tamperedUsage.receipt.usage.commandDurationMs = tamperedUsage.receipt.usage.wallMs + 1
  expect(checkResponse(tamperedUsage).predicates
    .find(item => item.id === 'mvp.check.usage-durations/1')?.outcome).toBe('FAIL')
})

test('M2A-07 deadlines and cancellation end the run and still attempt cleanup', async () => {
  const execStarted = performance.now()
  const exec = await run({
    scenario: { exec: { kind: 'ignore-signal' } },
    runner: { maxExecutionMs: 25, teardownTimeoutMs: 25 },
  })
  expect(performance.now() - execStarted).toBeLessThan(1000)
  expect(errorOf(exec.outcome).code).toBe('execution_timed_out')
  expect(exec.provider.calls.terminate).toBe(1)

  const collect = await run({
    scenario: { collect: 'ignore-signal' },
    runner: { maxExecutionMs: 25, teardownTimeoutMs: 25 },
  })
  expect(errorOf(collect.outcome).code).toBe('output_collection_timed_out')
  expect(collect.provider.calls.terminate).toBe(1)

  const controller = new AbortController()
  setTimeout(() => controller.abort(), 10)
  const cancelled = await run({
    scenario: { exec: { kind: 'block' } },
    runner: { signal: controller.signal },
  })
  expect(errorOf(cancelled.outcome).code).toBe('execution_cancelled')
  expect(cancelled.provider.lastTerminateSignal?.aborted).toBe(false)
})

test('M2A-08 scope and invariants hold for the M2a branch', async () => {
  // The diff-scope assertions belong to an M2a slice branch. A docs, transport or
  // experimental branch runs this row too, so it must say why it is not applying
  // them instead of failing on paths the M2a slice does not govern. The strict
  // gate for a slice stays `bun run scripts/mvp/scope-check.ts` (base explicit).
  const base = resolveScopeBase(repoRoot)
  if (!base) {
    // The PR checkout in CI is shallow and has no base ref. The M2A-08 acceptance row
    // runs scripts/mvp/scope-check.ts with a base, so the diff gate stays strict there;
    // this unit test still checks the source-level invariants below.
    console.warn('M2A-08: no origin/main or main ref in this checkout; diff-scope assertions skipped')
  } else {
    const scope = decideScope({ base, changedFiles: changedFilesAgainst(repoRoot, base) })
    if (!scope.enforced) {
      console.warn(scope.reason!)
    } else {
      expect(scope.outside, 'changed outside the M2a surface').toEqual([])
      expect(scope.g7Violations, 'G7 artifacts changed').toEqual([])
      expect(contractDiffersFrom(repoRoot, base), 'src/contract.ts differs from the merge base').toBe(false)
    }
  }

  const files = spawnSync('git', ['ls-files', 'src/mvp/m2a'], { cwd: repoRoot, encoding: 'utf8' })
    .stdout.split('\n').map(line => line.trim()).filter(Boolean)
  for (const file of files) {
    const text = await Bun.file(resolve(repoRoot, file)).text()
    expect(text).not.toMatch(/SANDCOVERY_API_KEY/)
    expect(text).not.toMatch(/providers\/sandcovery/)
    expect(text).not.toMatch(/dsh-superagent/)
    expect(text).not.toMatch(/createSign|grantAuthority/)
  }
})

test('M2A-09 M2a docs match the slice and state their limits', async () => {
  const report = await Bun.file(resolve(repoRoot, 'docs/mvp/m2a-implementation-report.md')).text()
  const freeze = await Bun.file(resolve(repoRoot, 'docs/mvp/m0-freeze.md')).text()
  expect(freeze).toContain('M2a')
  expect(report).toMatch(/not a DSH\s+integration/)
  expect(report).toContain('M2b is not started')
  expect(report).toContain('Known limitations')
  expect(report).toContain('cleanup_unknown')
  expect(report).not.toContain('DSH integration is complete')
  expect(report).not.toContain('isolation is proven')
  expect(mvpRequest().experiment.profile).toBe('synthetic-public-v1')
})
