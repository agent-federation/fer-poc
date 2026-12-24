import { afterEach, describe, expect, test } from 'bun:test'
import { writeFile, mkdir, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { JsonLifecycleStore } from '../../src/lifecycle.ts'
import { artifactRef, decodeArtifact } from '../../src/mvp/m2a/artifacts.ts'
import { FakeExecutionProvider, type FakeProviderScenario } from '../../src/mvp/m2a/fake-provider.ts'
import { runM2a, type M2aRunOutcome, type M2aRunnerOptions } from '../../src/mvp/m2a/runner.ts'
import { M2A_EXIT_CODES } from '../../src/mvp/m2a/transport.ts'
import { checkPartialEvidence, checkResponse, isCleanSuccess } from '../../src/mvp/predicates.ts'
import type { MvpError, MvpResult } from '../../src/mvp/response.ts'
import { ConfiguredProviderRegistry } from '../../src/mvp/termination.ts'
import {
  cleanupTempDirs,
  executeLine,
  fixedClock,
  frameOf,
  INPUT_BASE64,
  INPUT_TEXT,
  mvpRequest,
  OUTPUT_PATH,
  tempLifecyclePath,
  type MvpRequestOverrides,
} from './m2a-fixtures.ts'
import { referenceSha256 } from './reference-digest.ts'

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString('hex')

const providerOutput = (path: string): Uint8Array => new TextEncoder().encode(`artifact:${path}\n`)

const resultOf = (outcome: M2aRunOutcome): MvpResult => {
  if (outcome.response?.kind !== 'result') throw new Error(`Expected a result, got ${JSON.stringify(outcome.response)}`)
  return outcome.response
}

const errorOf = (outcome: M2aRunOutcome): MvpError => {
  if (outcome.response?.kind !== 'error') throw new Error(`Expected an error, got ${JSON.stringify(outcome.response)}`)
  return outcome.response
}

interface RunOptions {
  scenario?: FakeProviderScenario
  request?: MvpRequestOverrides
  runner?: Partial<Omit<M2aRunnerOptions, 'frame' | 'registry' | 'adapterId' | 'lifecycle'>>
  lifecyclePath?: string
  provider?: FakeExecutionProvider
  line?: string
}

async function run(options: RunOptions = {}) {
  const provider = options.provider ?? new FakeExecutionProvider({ scenario: options.scenario })
  const lifecyclePath = options.lifecyclePath ?? await tempLifecyclePath()
  const lifecycle = new JsonLifecycleStore(lifecyclePath)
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
  return { provider, lifecycle, lifecyclePath, line, outcome }
}

afterEach(cleanupTempDirs)

describe('M2a runner: bounded execution', () => {
  test('one bounded fake-provider execution succeeds end to end', async () => {
    const { outcome, provider, lifecycle } = await run()
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const result = resultOf(outcome)
    expect(result.receipt.identity).toEqual({
      adapterId: 'fake',
      backendProvider: 'fake',
      placement: { slug: 'fake/2x4' },
    })
    expect(result.receipt.workload).toMatchObject({ status: 'completed', exitCode: 0 })
    expect(result.receipt.termination.cleanup).toBe('confirmed')
    expect(result.artifacts).toHaveLength(1)
    expect(decodeArtifact(result.artifacts[0]!)).toEqual(providerOutput(OUTPUT_PATH))
    expect(result.receipt.execution.outputs).toEqual(result.artifacts.map(artifactRef))
    expect(result.receipt.usage.outputBytes).toBe(result.artifacts[0]!.bytes)
    expect(result.report.verdict).toBe('PASS')
    expect(provider.calls).toEqual({ create: 1, exec: 1, collect: 1, terminate: 1, inspect: 0 })

    const record = await lifecycle.get('exec-m2a-1')
    expect(record).toMatchObject({ phase: 'completed', cleanup: 'cleanup_confirmed' })
    expect(record?.providerExecutionId).toBe('fake-exec-m2a-1')

    const frameText = new TextDecoder().decode(outcome.frame)
    expect(frameText.endsWith('\n')).toBe(true)
    expect(frameText.split('\n').filter(Boolean)).toHaveLength(1)
  })

  test('provider-reported cost is labelled as provider-sourced', async () => {
    const { outcome } = await run({ scenario: { costMicroUsd: 42 } })
    const result = resultOf(outcome)
    expect(result.receipt.usage).toMatchObject({ costSource: 'provider', providerCostMicroUsd: 42 })
    expect(result.receipt.execution.cost).toEqual({ estimatedMicroUsd: 42 })
  })
})

describe('M2a runner: ingress before persistence and provider calls', () => {
  test('tampered input data is rejected before lifecycle persistence and provider invocation', async () => {
    const { outcome, provider, lifecycle } = await run({
      request: {
        inputData: [{ id: 'input:hello', encoding: 'base64', data: Buffer.from('hello!').toString('base64') }],
      },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
    expect(errorOf(outcome).code).toBe('input_data_digest_mismatch')
    expect(provider.calls.create).toBe(0)
    expect(await lifecycle.list()).toEqual([])
  })

  test('inconsistent inputData ids are rejected before persistence', async () => {
    const { outcome, provider, lifecycle } = await run({
      request: {
        inputData: [
          { id: 'input:hello', encoding: 'base64', data: INPUT_BASE64 },
          { id: 'input:extra', encoding: 'base64', data: INPUT_BASE64 },
        ],
      },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
    expect(errorOf(outcome).code).toBe('input_data_count_mismatch')
    expect(provider.calls.create).toBe(0)
    expect(await lifecycle.list()).toEqual([])
  })

  test('a mismatched experiment.provider fails closed before persistence and invocation', async () => {
    const { outcome, provider, lifecycle } = await run({ request: { provider: 'sandcovery' } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
    const error = errorOf(outcome)
    expect(error.code).toBe('provider_mismatch')
    expect(error.executionId).toBe('exec-m2a-1')
    expect(error.requestDigest).toStartWith('sha256:')
    expect(provider.calls.create).toBe(0)
    expect(await lifecycle.list()).toEqual([])
  })
})

describe('M2a runner: sandbox path validation', () => {
  test.each([
    '/../../etc/passwd',
    '/sandbox/./out.txt',
    '/sandbox//out.txt',
    '/sandbox/out/',
    '/sandbox/out\u0000.txt',
  ])('a non-normalized expectedOutput path (%s) is rejected before persistence', async (path) => {
    const { outcome, provider, lifecycle } = await run({ request: { expectedOutputPaths: [path] } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.PROTOCOL)
    expect(errorOf(outcome).code).toBe('path_invalid')
    expect(provider.calls.create).toBe(0)
    expect(await lifecycle.list()).toEqual([])
  })
})

describe('M2a runner: exact-byte request digest', () => {
  test('the digest covers the raw line bytes, not a re-serialization', async () => {
    const base = executeLine({ executionId: 'exec-digest-a' })
    const spaced = base.replace('"mvpVersion":"fer.mvp/0"', '"mvpVersion": "fer.mvp/0"')
    expect(spaced).not.toBe(base)

    const first = await run({ line: base })
    const second = await run({ line: spaced })

    expect(first.outcome.response?.requestDigest).toBe(`sha256:${hex(referenceSha256(frameOf(base)))}`)
    expect(second.outcome.response?.requestDigest).toBe(`sha256:${hex(referenceSha256(frameOf(spaced)))}`)
    expect(first.outcome.response?.requestDigest).not.toBe(second.outcome.response?.requestDigest)
  })
})

describe('M2a runner: artifact transport', () => {
  test.each(['tamper-digest', 'tamper-bytes', 'tamper-data'] as const)(
    'a tampered artifact (%s) is detected and never transported',
    async (collect) => {
      const { outcome, lifecycle } = await run({ scenario: { collect } })
      expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
      const error = errorOf(outcome)
      expect(error.code).toBe('artifact_integrity_mismatch')
      expect(error.partial?.receipt).toBeDefined()
      expect(error.partial?.report).toBeDefined()
      expect(error.partial?.artifacts ?? []).toHaveLength(0)
      expect(error.lifecycle).toEqual({ phase: 'completed', cleanup: 'cleanup_confirmed' })
      expect((await lifecycle.get('exec-m2a-1'))?.cleanup).toBe('cleanup_confirmed')
    },
  )

  test('the output cap is enforced without emitting oversized artifacts', async () => {
    const { outcome, provider } = await run({
      request: { maxOutputBytes: 8 },
      scenario: { collect: 'oversize' },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('output_limit_exceeded')
    expect(error.partial?.artifacts ?? []).toHaveLength(0)
    expect(error.partial?.receipt?.usage.outputBytes).toBe(0)
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(provider.calls.collect).toBe(1)
  })
})

describe('M2a runner: egress', () => {
  test('a provider that widens the egress policy is rejected before exec', async () => {
    const { outcome, provider } = await run({ scenario: { create: 'widened-egress' } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('egress_mismatch')
    expect(provider.calls.exec).toBe(0)
    expect(provider.calls.collect).toBe(0)
    expect(provider.calls.terminate).toBe(1)
    expect(error.lifecycle).toEqual({ phase: 'failed', cleanup: 'cleanup_confirmed' })
  })
})

describe('M2a runner: teardown outcomes', () => {
  test('a 404 teardown is cleanup_unknown with the cleanup_unknown phase', async () => {
    const { outcome, provider, lifecycle } = await run({ scenario: { terminate: 'ambiguous-404' } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('cleanup_unknown')
    expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    expect(error.partial?.receipt?.workload).toMatchObject({ status: 'completed', exitCode: 0 })
    expect(error.partial?.receipt?.termination).toMatchObject({ cleanup: 'unknown', basis: 'ambiguous-404' })
    expect(error.partial?.report).toBeDefined()
    expect(error.partial?.artifacts).toHaveLength(1)
    expect(isCleanSuccess(error.partial!.receipt!)).toBe(false)

    const record = await lifecycle.get('exec-m2a-1')
    expect(record).toMatchObject({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    expect((await lifecycle.pending()).map(item => item.executionId)).toContain('exec-m2a-1')
    expect(provider.liveResources()).toHaveLength(1)
  })

  test('a failed teardown is cleanup_failed / cleanup_unknown and keeps partial evidence', async () => {
    const { outcome, provider, lifecycle } = await run({ scenario: { terminate: 'failed' } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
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

    const record = await lifecycle.get('exec-m2a-1')
    expect(record).toMatchObject({ phase: 'cleanup_unknown', cleanup: 'cleanup_failed' })
    expect((await lifecycle.pending()).map(item => item.executionId)).toContain('exec-m2a-1')
    expect(provider.liveResources()).toHaveLength(1)

    const check = checkResponse(error, {
      receipt: error.partial!.receipt,
      report: error.partial!.report,
      artifacts: error.partial!.artifacts,
    })
    expect(check.predicates.filter(item => item.outcome === 'FAIL')).toEqual([])
  })

  test.each(['throw', 'block'] as const)(
    'an unusable teardown response (%s) is unknown, never failed',
    async (terminate) => {
      const { outcome, lifecycle } = await run({
        scenario: { terminate },
        runner: { teardownTimeoutMs: 20 },
      })
      expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
      const error = errorOf(outcome)
      expect(error.code).toBe('cleanup_unknown')
      expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
      expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
        phase: 'cleanup_unknown',
        cleanup: 'cleanup_unknown',
      })
    },
  )

  test('an ambiguous create is never recorded as confirmed cleanup', async () => {
    const { outcome, lifecycle } = await run({ scenario: { create: 'ambiguous' } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('create_ambiguous')
    expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
      phase: 'cleanup_unknown',
      cleanup: 'cleanup_unknown',
    })
  })
})

describe('M2a runner: workload authority is independent of teardown', () => {
  test('a non-zero exit with a completed workload is not a teardown failure', async () => {
    const { outcome, lifecycle } = await run({
      scenario: { exec: { kind: 'return', exitCode: 7 } },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const result = resultOf(outcome)
    expect(result.receipt.workload).toMatchObject({ status: 'completed', exitCode: 7 })
    expect(result.receipt.termination.cleanup).toBe('confirmed')
    expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
      phase: 'completed',
      cleanup: 'cleanup_confirmed',
    })
  })

  test('a timed-out command keeps its timed_out workload with confirmed teardown', async () => {
    const { outcome, provider } = await run({
      scenario: { exec: { kind: 'block' } },
      runner: { maxExecutionMs: 20 },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('execution_timed_out')
    expect(error.partial?.receipt?.workload.status).toBe('timed_out')
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(error.lifecycle).toEqual({ phase: 'failed', cleanup: 'cleanup_confirmed' })
    expect(provider.calls.collect).toBe(0)
  })

  test('an external signal cancels the workload but teardown gets its own signal', async () => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 10)
    const { outcome, provider } = await run({
      scenario: { exec: { kind: 'block' } },
      runner: { signal: controller.signal },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    expect(errorOf(outcome).code).toBe('execution_cancelled')
    expect(provider.lastTerminateSignal?.aborted).toBe(false)
    expect(provider.calls.terminate).toBe(1)
  })
})

describe('M2a runner: usage consistency', () => {
  test('inconsistent recomputable usage values in a real response are detected', async () => {
    const { outcome } = await run()
    const result = resultOf(outcome)

    const tamperedDuration = structuredClone(result)
    tamperedDuration.receipt.usage.commandDurationMs = tamperedDuration.receipt.usage.wallMs + 1
    const durationReport = checkResponse(tamperedDuration)
    expect(durationReport.predicates.find(item => item.id === 'mvp.check.usage-durations/1')?.outcome).toBe('FAIL')

    const tamperedBytes = structuredClone(result)
    tamperedBytes.receipt.usage.outputBytes += 1
    const bytesReport = checkResponse(tamperedBytes)
    expect(bytesReport.predicates.find(item => item.id === 'mvp.check.usage-output-bytes/1')?.outcome).toBe('FAIL')
  })
})

describe('M2a runner: hard stage deadlines for non-cooperative providers', () => {
  test('a create that ignores its abort signal cannot block the runner', async () => {
    const started = performance.now()
    const { outcome, provider, lifecycle } = await run({
      scenario: { create: 'ignore-signal' },
      runner: { maxExecutionMs: 25 },
    })
    expect(performance.now() - started).toBeLessThan(1000)
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('create_ambiguous')
    expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    // No execution handle exists, so termination cannot be called; the resource stays pending.
    expect(provider.calls.terminate).toBe(0)
    expect(provider.liveResources()).toHaveLength(1)
    expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
      phase: 'cleanup_unknown',
      cleanup: 'cleanup_unknown',
    })
    expect((await lifecycle.pending()).map(item => item.executionId)).toContain('exec-m2a-1')
  })

  test('an exec that ignores its abort signal still reaches bounded teardown', async () => {
    const started = performance.now()
    const { outcome, provider } = await run({
      scenario: { exec: { kind: 'ignore-signal' } },
      runner: { maxExecutionMs: 25, teardownTimeoutMs: 25 },
    })
    expect(performance.now() - started).toBeLessThan(1000)
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('execution_timed_out')
    expect(error.partial?.receipt?.workload.status).toBe('timed_out')
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(error.lifecycle).toEqual({ phase: 'failed', cleanup: 'cleanup_confirmed' })
    expect(provider.calls.terminate).toBe(1)
  })

  test('a completed workload with a failed collection is output_collection_failed, not execution_failed', async () => {
    const { outcome, provider } = await run({
      scenario: { collect: 'throw' },
      runner: { teardownTimeoutMs: 25 },
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('output_collection_failed')
    expect(error.partial?.receipt?.workload.status).toBe('completed')
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(error.partial?.reconcile).toMatchObject({ supported: false })
    expect(provider.calls.terminate).toBe(1)
  })

  test('a collect that ignores its abort signal still reaches bounded teardown', async () => {
    const started = performance.now()
    const { outcome, provider } = await run({
      scenario: { collect: 'ignore-signal' },
      runner: { maxExecutionMs: 25, teardownTimeoutMs: 25 },
    })
    expect(performance.now() - started).toBeLessThan(1000)
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.TERMINAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('output_collection_timed_out')
    expect(error.partial?.receipt?.workload.status).toBe('completed')
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(error.lifecycle).toEqual({ phase: 'completed', cleanup: 'cleanup_confirmed' })
    expect(provider.calls.terminate).toBe(1)
  })
})

describe('M2a runner: lifecycle persistence failures are observable', () => {
  test('a failed update after begin is reported, not swallowed', async () => {
    const lifecyclePath = await tempLifecyclePath()
    const durableBackup = `${lifecyclePath}.durable`
    const provider = new FakeExecutionProvider()
    const originalCreate = provider.create.bind(provider)
    provider.create = async (request, store) => {
      const execution = await originalCreate(request, store)
      // Sabotage every post-begin write while keeping the last durable file readable.
      await rename(lifecyclePath, durableBackup)
      await mkdir(lifecyclePath)
      return execution
    }

    const { outcome, lifecycle } = await run({ provider, lifecyclePath })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.FATAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('lifecycle_persistence_failed')
    expect(error.lifecycle).toEqual({ phase: 'creating', cleanup: 'cleanup_pending' })
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')

    // The v0.1 store advanced in memory but could not write; the response reports the durable
    // state, and the test records the inconsistency rather than trusting the in-memory record.
    expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
      phase: 'completed',
      cleanup: 'cleanup_confirmed',
    })
    const durable = JSON.parse(await Bun.file(durableBackup).text())
    expect(durable.records[0]).toMatchObject({ phase: 'creating', cleanup: 'cleanup_pending' })
  })

  test('a failed final cleanup transition never claims cleanup_confirmed', async () => {
    const lifecyclePath = await tempLifecyclePath()
    const durableBackup = `${lifecyclePath}.durable`
    const provider = new FakeExecutionProvider()
    const originalTerminate = provider.terminate.bind(provider)
    provider.terminate = async (execution, signal) => {
      await rename(lifecyclePath, durableBackup)
      await mkdir(lifecyclePath)
      return originalTerminate(execution, signal)
    }

    const { outcome, lifecycle } = await run({ provider, lifecyclePath })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.FATAL)
    const error = errorOf(outcome)
    expect(error.code).toBe('lifecycle_persistence_failed')
    expect(error.lifecycle).toEqual({ phase: 'completed', cleanup: 'cleanup_pending' })
    expect(error.lifecycle?.cleanup).not.toBe('cleanup_confirmed')
    expect(error.partial?.receipt?.termination.cleanup).toBe('confirmed')
    expect(error.partial?.artifacts).toHaveLength(1)

    expect(await lifecycle.get('exec-m2a-1')).toMatchObject({
      phase: 'completed',
      cleanup: 'cleanup_confirmed',
    })
    const durable = JSON.parse(await Bun.file(durableBackup).text())
    expect(durable.records[0]).toMatchObject({ phase: 'completed', cleanup: 'cleanup_pending' })
  })
})

describe('M2a runner: exit semantics and frame bounds', () => {
  test('an oversize response becomes an error frame, never a truncated protocol frame', async () => {
    const { outcome } = await run({ runner: { maxResponseFrameBytes: 400 } })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.FATAL)
    expect(errorOf(outcome).code).toBe('response_too_large')
    expect(outcome.frame).toBeDefined()
    expect(outcome.frame!.length).toBeLessThanOrEqual(400)
    const text = new TextDecoder().decode(outcome.frame)
    expect(text.endsWith('\n')).toBe(true)
    expect(() => JSON.parse(text)).not.toThrow()
  })

  test('a lifecycle persistence failure is a fatal internal failure', async () => {
    const base = await tempLifecyclePath()
    const blocker = join(dirname(base), 'blocker')
    await writeFile(blocker, 'not a directory')
    const provider = new FakeExecutionProvider()
    const outcome = await runM2a({
      frame: frameOf(executeLine()),
      registry: new ConfiguredProviderRegistry([provider]),
      adapterId: 'fake',
      lifecycle: new JsonLifecycleStore(join(blocker, 'lifecycle.json')),
      clock: fixedClock(),
    })
    expect(outcome.exitCode).toBe(M2A_EXIT_CODES.FATAL)
    expect(errorOf(outcome).code).toBe('lifecycle_failed')
    expect(provider.calls.create).toBe(0)
  })

  test('a valid request whose input text is unused still binds the input digest', async () => {
    const { outcome } = await run({ request: { command: 'true' } })
    const result = resultOf(outcome)
    expect(result.receipt.execution.inputDigests).toEqual({ 'input:hello': mvpRequest().request.inputs[0]!.digest })
    expect(result.receipt.execution.exitCode).toBe(0)
    expect(INPUT_TEXT).toBe('hello\n')
  })
})
