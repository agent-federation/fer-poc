/**
 * Deterministic fake `ExecutionProvider` for the M2a vertical slice.
 *
 * No network, no credentials, no external service. Every scenario is chosen at
 * construction time and every timestamp comes from an injected clock, so a run
 * is reproducible. It implements the M1 provider interface and declares only
 * capabilities it actually implements.
 */
import type {
  AdapterExecution,
  AdapterStatus,
  ArtifactStore,
  CollectedArtifact,
  ExecResult,
} from '../../adapter.ts'
import type { ExecutionRequest } from '../../contract.ts'
import { AmbiguousCreateError } from '../../errors.ts'
import { sha256Digest, utf8 } from '../digest.ts'
import type { ExecutionProvider, ProviderCapabilities, TerminationResult } from '../termination.ts'

export type FakeExecScenario =
  | { kind: 'return'; exitCode?: number; stdout?: string; stderr?: string; durationMs?: number }
  | { kind: 'block' }
  | { kind: 'ignore-signal' }
  | { kind: 'throw'; message?: string }

export type FakeCollectScenario =
  | 'default'
  | 'tamper-digest'
  | 'tamper-bytes'
  | 'tamper-data'
  | 'oversize'
  | 'ignore-signal'
  | 'throw'

export type FakeTerminateScenario =
  | 'confirmed'
  | 'ambiguous-404'
  | 'no-response'
  | 'failed'
  | 'throw'
  | 'block'

export interface FakeProviderScenario {
  create?: 'success' | 'fail' | 'ambiguous' | 'widened-egress' | 'ignore-signal'
  exec?: FakeExecScenario
  collect?: FakeCollectScenario
  terminate?: FakeTerminateScenario
  costMicroUsd?: number
}

export interface FakeProviderOptions {
  id?: string
  scenario?: FakeProviderScenario
  /** Deterministic ISO timestamp source. Defaults to a fixed instant. */
  now?: () => string
}

export const FAKE_NOW = '2026-01-01T00:00:00.000Z'

interface Resource {
  execution: AdapterExecution
  terminated: boolean
}

const abortError = (signal?: AbortSignal): Error => {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  return new Error('The operation was aborted')
}

/** Wait until abort. A block scenario without a signal is a test mistake, not a hang. */
function waitForAbort(signal?: AbortSignal): Promise<never> {
  if (!signal) return Promise.reject(new Error('A block scenario requires an AbortSignal'))
  if (signal.aborted) return Promise.reject(abortError(signal))
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(abortError(signal)), { once: true })
  })
}

/** A never-settling operation, used to prove the runner does not depend on cooperation. */
const never = (): Promise<never> => new Promise<never>(() => {})

export class FakeExecutionProvider implements ExecutionProvider {
  readonly name: string
  readonly capabilities: ProviderCapabilities
  readonly calls = { create: 0, exec: 0, collect: 0, terminate: 0, inspect: 0 }
  lastTerminateSignal?: AbortSignal
  lastExecSignal?: AbortSignal
  private readonly resources = new Map<string, Resource>()
  private readonly scenario: FakeProviderScenario
  private readonly now: () => string

  constructor(options: FakeProviderOptions = {}) {
    const id = options.id ?? 'fake'
    this.name = id
    this.scenario = options.scenario ?? {}
    this.now = options.now ?? (() => FAKE_NOW)
    this.capabilities = {
      id,
      termination: 'provider-status' as const,
      cost: this.scenario.costMicroUsd === undefined ? 'unavailable' as const : 'provider-reported' as const,
      recoverBy: 'unsupported' as const,
    }
  }

  private makeExecution(request: ExecutionRequest): AdapterExecution {
    const timestamp = this.now()
    const cost = this.scenario.costMicroUsd
    return {
      provider: this.capabilities.id,
      slug: `${this.capabilities.id}/2x4`,
      providerExecutionId: `${this.capabilities.id}-${request.executionId}`,
      request,
      createdAt: timestamp,
      startedAt: timestamp,
      egress: this.scenario.create === 'widened-egress' ? { mode: 'allow_all' } : request.egress,
      ...(cost === undefined ? {} : { cost: { estimatedMicroUsd: cost } }),
    }
  }

  async create(request: ExecutionRequest, store: ArtifactStore): Promise<AdapterExecution> {
    this.calls.create += 1
    if (this.scenario.create === 'fail') throw new Error('fake create failed')
    for (const input of request.inputs) {
      const bytes = await store.read(input.id)
      if (bytes.length !== input.bytes || sha256Digest(bytes) !== input.digest) {
        throw new Error(`input ${input.id} does not match its declared bytes/digest`)
      }
    }
    const execution = this.makeExecution(request)
    this.resources.set(request.executionId, { execution, terminated: false })
    if (this.scenario.create === 'ambiguous') {
      throw new AmbiguousCreateError('fake create response was lost', request.executionId)
    }
    if (this.scenario.create === 'ignore-signal') return never()
    return execution
  }

  async inspect(_execution: AdapterExecution): Promise<AdapterStatus> {
    this.calls.inspect += 1
    const timestamp = this.now()
    return { state: 'completed', startedAt: timestamp, endedAt: timestamp }
  }

  async exec(
    _execution: AdapterExecution,
    _command: string,
    _timeoutSeconds: number,
    signal?: AbortSignal,
  ): Promise<ExecResult> {
    this.calls.exec += 1
    this.lastExecSignal = signal
    const scenario = this.scenario.exec ?? { kind: 'return' }
    if (scenario.kind === 'throw') throw new Error(scenario.message ?? 'fake exec failed')
    if (scenario.kind === 'block') {
      await waitForAbort(signal)
      throw abortError(signal)
    }
    if (scenario.kind === 'ignore-signal') return never()
    return {
      exitCode: scenario.exitCode ?? 0,
      stdout: scenario.stdout ?? 'ok\n',
      stderr: scenario.stderr ?? '',
      durationMs: scenario.durationMs ?? 5,
    }
  }

  async collect(
    _execution: AdapterExecution,
    paths: string[],
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<CollectedArtifact[]> {
    this.calls.collect += 1
    const scenario = this.scenario.collect ?? 'default'
    if (scenario === 'throw') throw new Error('fake collect failed')
    if (scenario === 'ignore-signal') return never()
    const artifacts: CollectedArtifact[] = []
    for (const path of paths) {
      if (signal?.aborted) throw abortError(signal)
      const data = scenario === 'oversize'
        ? new Uint8Array(maxBytes + 1)
        : utf8(`artifact:${path}\n`)
      let declaredBytes = data.length
      let declaredDigest = sha256Digest(data)
      let transported = data
      if (scenario === 'tamper-digest') declaredDigest = sha256Digest(utf8('tampered'))
      if (scenario === 'tamper-bytes') declaredBytes += 1
      if (scenario === 'tamper-data') {
        transported = new Uint8Array(data.length + 1)
        transported.set(data)
        transported[data.length] = 0x21
      }
      artifacts.push({
        id: `output:${path}`,
        path,
        mediaType: 'text/plain',
        bytes: declaredBytes,
        digest: declaredDigest,
        data: transported,
      })
    }
    return artifacts
  }

  async terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<TerminationResult> {
    this.calls.terminate += 1
    this.lastTerminateSignal = signal
    const scenario = this.scenario.terminate ?? 'confirmed'
    if (scenario === 'block') {
      await waitForAbort(signal)
      throw abortError(signal)
    }
    if (scenario === 'throw') throw new Error('fake terminate failed')
    if (scenario === 'ambiguous-404') {
      return { cleanup: 'unknown', basis: 'ambiguous-404', detail: 'HTTP 404' }
    }
    if (scenario === 'no-response') {
      return { cleanup: 'unknown', basis: 'no-response', detail: 'no usable provider response' }
    }
    if (scenario === 'failed') {
      return { cleanup: 'failed', basis: 'provider-refused', detail: 'delete is not permitted' }
    }
    const resource = this.resources.get(execution.request.executionId)
    if (resource) resource.terminated = true
    const timestamp = this.now()
    return {
      cleanup: 'confirmed',
      basis: 'provider-destroyed',
      providerState: {
        state: 'completed',
        startedAt: timestamp,
        endedAt: timestamp,
        endReason: 'destroyed',
        ...(execution.cost ? { cost: execution.cost } : {}),
      },
    }
  }

  /** Provider resources that are still live; used by tests to prove cleanup. */
  liveResources(): string[] {
    return [...this.resources.values()]
      .filter(resource => !resource.terminated)
      .map(resource => resource.execution.providerExecutionId)
  }
}
