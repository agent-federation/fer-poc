/**
 * Provider-neutral execution adapter boundary.
 *
 * An adapter owns provisioning, command execution, file transfer and teardown.
 * It does not decide whether the result is trustworthy.
 */
import type { ArtifactRef, EgressPolicy, ExecutionCost, ExecutionLimits, ExecutionRequest } from './contract.ts'

/** Resolves content-addressed inputs to bytes. The adapter never receives ambient credentials. */
export interface ArtifactStore {
  read(id: string): Promise<Uint8Array>
}

/** A created provider-side execution. */
export interface AdapterExecution {
  provider: string
  slug: string
  providerExecutionId: string
  request: ExecutionRequest
  createdAt: string
  startedAt?: string
  expiresAt?: string
  egress: EgressPolicy
  cost?: ExecutionCost
  attempts?: unknown[]
}

export const ADAPTER_STATES = ['provisioning', 'running', 'completed', 'failed', 'timed_out', 'cancelled'] as const
export type AdapterState = typeof ADAPTER_STATES[number]

export interface AdapterStatus {
  state: AdapterState
  startedAt?: string
  endedAt?: string
  endReason?: string
  cost?: ExecutionCost
  attempts?: unknown[]
}

export interface ExecResult {
  exitCode: number
  stdout: string
  stderr: string
  durationMs: number
}

/** An output artifact together with its bytes, bounded by the request's `maxOutputBytes`. */
export interface CollectedArtifact extends ArtifactRef {
  data: Uint8Array
}

export interface ExecutionAdapter {
  readonly name: string
  /**
   * Create the execution and upload every declared input. Returns once the execution can run.
   * Throw `AmbiguousCreateError` when the provider may have created a resource but no usable id
   * reached the adapter; a plain error asserts that no resource was created.
   */
  create(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution>
  inspect(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus>
  /** Run the declared command. A non-zero exit code is a result, not an adapter failure. */
  exec(execution: AdapterExecution, command: string, timeoutSeconds: number, signal?: AbortSignal): Promise<ExecResult>
  /** Collect the declared output paths, refusing to exceed `maxBytes`. */
  collect(execution: AdapterExecution, paths: string[], maxBytes: number, signal?: AbortSignal): Promise<CollectedArtifact[]>
  terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus>
}

/**
 * An adapter that can recover an execution by its idempotency key after an ambiguous create.
 *
 * `undefined` means the provider cannot establish whether the resource exists. It must not be
 * treated as proof that nothing was created.
 */
export interface ReconciliationAdapter extends ExecutionAdapter {
  recover(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution | undefined>
}

/** Narrow an adapter to one that supports lifecycle recovery. */
export const canReconcile = (adapter: ExecutionAdapter): adapter is ReconciliationAdapter =>
  typeof (adapter as Partial<ReconciliationAdapter>).recover === 'function'

/** Limits the adapter may apply on its own; the request remains authoritative. */
export type AdapterLimits = Pick<ExecutionLimits, 'ttlSeconds' | 'commandTimeoutSeconds' | 'maxOutputBytes'>