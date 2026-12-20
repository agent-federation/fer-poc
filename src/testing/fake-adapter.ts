/**
 * Provider-neutral fake adapter for lifecycle and reconciliation tests.
 *
 * It never touches the network. It can simulate a provider-side create whose response was lost,
 * which is the case the reconciliation state machine exists for.
 */
import { createHash } from 'node:crypto'
import type {
  AdapterExecution,
  AdapterStatus,
  ArtifactStore,
  CollectedArtifact,
  ExecResult,
  ReconciliationAdapter,
} from '../adapter.ts'
import type { ExecutionRequest } from '../contract.ts'
import { AmbiguousCreateError } from '../errors.ts'

export interface FakeAdapterOptions {
  create?: 'success' | 'lost_response' | 'fail'
  recover?: 'found' | 'not_found' | 'fail'
  exec?: 'success' | 'fail'
  terminate?: 'success' | 'fail' | 'failed_status'
}

interface Resource {
  execution: AdapterExecution
  terminated: boolean
}

const sha256 = (bytes: Uint8Array): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

export class FakeExecutionAdapter implements ReconciliationAdapter {
  readonly name = 'fake'
  readonly calls = { create: 0, recover: 0, exec: 0, collect: 0, terminate: 0, inspect: 0 }
  lastTerminateSignal?: AbortSignal
  private readonly resources = new Map<string, Resource>()

  constructor(private readonly options: FakeAdapterOptions = {}) {}

  private makeExecution(request: ExecutionRequest): AdapterExecution {
    const now = new Date().toISOString()
    return {
      provider: 'fake', slug: 'fake/2x4', providerExecutionId: `fake-${request.executionId}`,
      request, createdAt: now, startedAt: now, egress: request.egress,
    }
  }

  async create(request: ExecutionRequest, store: ArtifactStore): Promise<AdapterExecution> {
    this.calls.create += 1
    if (this.options.create === 'fail') throw new Error('fake create failed')
    for (const input of request.inputs) {
      const bytes = await store.read(input.id)
      if (bytes.length !== input.bytes) throw new Error(`input ${input.id} changed`)
    }
    const execution = this.makeExecution(request)
    this.resources.set(request.executionId, { execution, terminated: false })
    if (this.options.create === 'lost_response') throw new AmbiguousCreateError('fake create response lost', request.executionId)
    return execution
  }

  async recover(request: ExecutionRequest, _store?: ArtifactStore, _signal?: AbortSignal): Promise<AdapterExecution | undefined> {
    this.calls.recover += 1
    if (this.options.recover === 'fail') throw new Error('fake recover failed')
    if (this.options.recover === 'not_found') return undefined
    return this.resources.get(request.executionId)?.execution
  }

  async inspect(): Promise<AdapterStatus> {
    this.calls.inspect += 1
    return { state: 'completed', startedAt: new Date().toISOString(), endedAt: new Date().toISOString() }
  }

  async exec(): Promise<ExecResult> {
    this.calls.exec += 1
    if (this.options.exec === 'fail') throw new Error('fake exec failed')
    return { exitCode: 0, stdout: 'ok\n', stderr: '', durationMs: 1 }
  }

  async collect(_execution: AdapterExecution, paths: string[]): Promise<CollectedArtifact[]> {
    this.calls.collect += 1
    const data = new TextEncoder().encode('ok\n')
    return paths.map(path => ({
      id: `output:${path}`, path, mediaType: 'text/plain', bytes: data.length, digest: sha256(data), data,
    }))
  }

  async terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus> {
    this.calls.terminate += 1
    this.lastTerminateSignal = signal
    if (this.options.terminate === 'fail') throw new Error('fake terminate failed')
    if (this.options.terminate === 'failed_status') {
      return { state: 'failed', startedAt: new Date().toISOString(), endReason: 'provider refused teardown' }
    }
    const resource = this.resources.get(execution.request.executionId)
    if (resource) resource.terminated = true
    const now = new Date().toISOString()
    return { state: 'completed', startedAt: now, endedAt: now, endReason: 'destroyed' }
  }

  /** Provider resources that are still live; used by tests to prove cleanup. */
  liveResources(): string[] {
    return [...this.resources.values()].filter(resource => !resource.terminated).map(resource => resource.execution.providerExecutionId)
  }
}