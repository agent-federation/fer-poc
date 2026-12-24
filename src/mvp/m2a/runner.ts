/**
 * Bounded M2a experimental runner for `fer.mvp/0`.
 *
 * One execute frame per process, handled sequentially:
 *
 *   strict ingress -> trusted provider selection -> lifecycle -> create ->
 *   bounded exec -> bounded collect -> typed termination -> one terminal frame
 *
 * Workload outcome is produced by execution only. Teardown outcome is produced
 * by the provider's typed `terminate()` only. They never overwrite each other,
 * and an unconfirmed teardown is an error carrying whatever evidence exists.
 */
import { isDeepStrictEqual } from 'node:util'
import type { AdapterExecution, CollectedArtifact } from '../../adapter.ts'
import {
  ExecutionReceiptSchema,
  type Digest,
  type ExecutionReceipt,
  type ExecutionRequest,
} from '../../contract.ts'
import { FER_VERSION } from '../../contract.ts'
import { AmbiguousCreateError } from '../../errors.ts'
import {
  JsonLifecycleStore,
  type CleanupStatus,
  type LifecyclePatch,
  type LifecyclePhase,
} from '../../lifecycle.ts'
import { verifyExecution } from '../../verifier.ts'
import { MvpValidationError } from '../errors.ts'
import { executionIdentity } from '../identity.ts'
import { checkResponse, produceWorkloadResult, teardownError, type WorkloadOutcome } from '../predicates.ts'
import { prepareMvpRequest, type PreparedMvpRequest } from '../prepare.ts'
import { parseExecuteLine } from '../request.ts'
import {
  MvpReceiptSchema,
  type MvpArtifact,
  type MvpError,
  type MvpReceipt,
  type MvpResponse,
  type MvpResult,
  type MvpVerificationReport,
  type WorkloadResult,
} from '../response.ts'
import {
  classifyTermination,
  TerminationResultSchema,
  terminationToLifecycle,
  type ExecutionProvider,
  type ProviderRegistry,
  type TerminationResult,
} from '../termination.ts'
import { MVP_VERSION } from '../version.ts'
import { artifactRef, encodeArtifact } from './artifacts.ts'
import { systemClock, type RunnerClock } from './clock.ts'
import { buildMvpError, errorText, M2aError } from './errors.ts'
import { M2A_LIMITS, responseFrameCap } from './limits.ts'
import { assertSandboxPath } from './paths.ts'
import { encodeResponseFrame, M2A_EXIT_CODES, type M2aExitCode } from './transport.ts'

export interface M2aDiagnostics {
  write(text: string): void
}

export interface M2aRunnerOptions {
  /** The raw execute line, including at most one terminating LF. */
  frame: Uint8Array
  registry: ProviderRegistry
  /** From trusted configuration only. Request data never selects a provider. */
  adapterId: string
  lifecycle: JsonLifecycleStore
  /** External cancellation (SIGINT/SIGTERM). Teardown gets its own bounded signal. */
  signal?: AbortSignal
  clock?: RunnerClock
  teardownTimeoutMs?: number
  /** Test/ops cap on top of `request.limits.commandTimeoutSeconds`; never loosens it. */
  maxExecutionMs?: number
  /** Overrides the derived response frame cap. Used to exercise the no-truncation path. */
  maxResponseFrameBytes?: number
  lifecycleDeadlineMs?: number
  diagnostics?: M2aDiagnostics
}

export interface M2aRunOutcome {
  exitCode: M2aExitCode
  response?: MvpResponse
  /** Encoded NDJSON frame including its terminating LF. */
  frame?: Uint8Array
}

interface LifecycleSnapshot {
  phase: LifecyclePhase
  cleanup: CleanupStatus
}

/** Durable lifecycle evidence: only states whose write actually succeeded. */
interface LifecyclePersistenceState {
  lastPersisted?: LifecycleSnapshot
  failure?: { message: string }
}

const MAX_DETAIL_CHARS = 1000

const boundedDetail = (text: string): string =>
  text.length > MAX_DETAIL_CHARS ? `${text.slice(0, MAX_DETAIL_CHARS - 14)}...[truncated]` : text

async function withDeadline<T>(operation: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(onTimeout()), ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Call the typed termination producer under an independent deadline.
 *
 * A throw, an abort or an invalid result is "no usable response" and therefore
 * unknown, never confirmed and never failed: only an explicit typed result may
 * claim a definite outcome.
 */
export async function terminateBounded(
  provider: ExecutionProvider,
  execution: AdapterExecution,
  timeoutMs: number,
): Promise<TerminationResult> {
  const timeout = Math.max(1, timeoutMs)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new M2aError('cleanup_timeout', `Teardown exceeded ${timeout} ms`)), timeout)
  try {
    const raw = await withDeadline(
      provider.terminate(execution, controller.signal),
      timeout,
      () => new M2aError('cleanup_timeout', `Teardown exceeded ${timeout} ms`),
    )
    const parsed = TerminationResultSchema.safeParse(raw)
    if (!parsed.success) {
      return classifyTermination({
        outcome: 'no-response',
        detail: boundedDetail(`Provider returned an invalid termination result: ${parsed.error.issues.map(issue => issue.message).join('; ')}`),
      })
    }
    return parsed.data
  } catch (error) {
    return classifyTermination({ outcome: 'no-response', detail: boundedDetail(`Teardown call failed: ${errorText(error)}`) })
  } finally {
    clearTimeout(timer)
  }
}

/** Recover binding fields for an error frame when the request itself parsed. */
function ingressContext(frame: Uint8Array): { executionId?: string; requestDigest?: Digest } {
  try {
    const parsed = parseExecuteLine(frame)
    return { executionId: parsed.request.request.executionId, requestDigest: parsed.requestDigest }
  } catch {
    return {}
  }
}

function workloadEndReason(workload: WorkloadResult): string {
  switch (workload.status) {
    case 'timed_out': return 'command timed out'
    case 'cancelled': return 'cancelled by signal'
    case 'failed': return 'command execution failed'
    case 'completed': return 'command completed'
  }
}

function buildExecutionReceipt(input: {
  request: ExecutionRequest
  execution: AdapterExecution
  workload: WorkloadResult
  artifacts: MvpArtifact[]
  endReason?: string
}): ExecutionReceipt {
  const { request, execution, workload, artifacts } = input
  const outputs = artifacts.map(artifactRef)
  const expectedPaths = request.expectedOutput?.paths ?? []
  const exitClaim = workload.exitCode === 0 ? 'PASS' as const : 'FAIL' as const
  const egressClaim = isDeepStrictEqual(execution.egress, request.egress) ? 'PASS' as const : 'FAIL' as const
  const outputsClaim = expectedPaths.every(path => outputs.some(output => output.path === path))
    ? 'PASS' as const
    : expectedPaths.length === 0 ? 'PASS' as const : 'FAIL' as const
  const endReason = input.endReason ?? (workload.status === 'completed' ? undefined : workloadEndReason(workload))
  return ExecutionReceiptSchema.parse({
    ferVersion: FER_VERSION,
    executionId: request.executionId,
    taskId: request.taskId,
    status: workload.status,
    provider: execution.provider,
    slug: execution.slug,
    providerExecutionId: execution.providerExecutionId,
    createdAt: execution.createdAt,
    ...(workload.startedAt ? { startedAt: workload.startedAt } : {}),
    ...(workload.endedAt ? { endedAt: workload.endedAt } : {}),
    ...(endReason ? { endReason: boundedDetail(endReason) } : {}),
    ...(workload.exitCode !== undefined ? { exitCode: workload.exitCode } : {}),
    durationMs: workload.durationMs,
    egress: execution.egress,
    inputDigests: Object.fromEntries(request.inputs.map(item => [item.id, item.digest])),
    outputs,
    ...(execution.cost ? { cost: execution.cost } : {}),
    ...(execution.attempts ? { attempts: execution.attempts } : {}),
    producerClaims: {
      checkerId: 'fer-poc.m2a-runner',
      checkerVersion: '0.1.0',
      claims: [
        { checkId: 'fer.claim.exit-code', outcome: exitClaim },
        { checkId: 'fer.claim.egress-policy', outcome: egressClaim },
        { checkId: 'fer.claim.outputs', outcome: outputsClaim },
      ],
    },
  })
}

/**
 * Execute one prepared request. Always resolves to an outcome; internal
 * failures are classified rather than thrown.
 */
export async function runM2a(options: M2aRunnerOptions): Promise<M2aRunOutcome> {
  const clock = options.clock ?? systemClock
  const diagnostics = options.diagnostics ?? { write: () => {} }
  const runStartedMs = clock.monotonicMs()

  const ingress = ingressContext(options.frame)
  const emitIngress = (response: MvpResponse, exitCode: M2aExitCode): M2aRunOutcome => {
    const encoded = encodeResponseFrame(response, responseFrameCap(0))
    return encoded ? { exitCode, response: encoded.response, frame: encoded.bytes } : { exitCode: M2A_EXIT_CODES.FATAL }
  }

  // ---- Ingress. Nothing below runs (no lifecycle, no provider call) until this passes.
  let prepared: PreparedMvpRequest
  try {
    prepared = prepareMvpRequest(options.frame, { adapterId: options.adapterId })
  } catch (error) {
    const response = error instanceof MvpValidationError
      ? buildMvpError({ code: error.code, message: `${error.message}${error.path ? ` (at ${error.path})` : ''}`, ...ingress })
      : buildMvpError({ code: 'internal_error', message: `Unexpected ingress failure: ${errorText(error)}`, ...ingress })
    return emitIngress(response, error instanceof MvpValidationError ? M2A_EXIT_CODES.PROTOCOL : M2A_EXIT_CODES.FATAL)
  }

  let provider: ExecutionProvider
  try {
    for (const path of prepared.request.request.expectedOutput?.paths ?? []) {
      assertSandboxPath(path, 'request.expectedOutput.paths')
    }
  } catch (error) {
    return emitIngress(buildMvpError({
      code: error instanceof M2aError ? error.code : 'internal_error',
      message: errorText(error),
      executionId: prepared.request.request.executionId,
      requestDigest: prepared.requestDigest,
    }), M2A_EXIT_CODES.PROTOCOL)
  }

  try {
    provider = options.registry.select(prepared.adapterId)
  } catch (error) {
    const response = buildMvpError({
      code: 'provider_selection_failed',
      message: `Configured adapter "${prepared.adapterId}" is not available: ${errorText(error)}`,
      executionId: prepared.request.request.executionId,
      requestDigest: prepared.requestDigest,
    })
    return emitIngress(response, M2A_EXIT_CODES.FATAL)
  }

  const request = prepared.request.request
  const requestDigest = prepared.requestDigest
  const executionId = request.executionId
  const frameCap = options.maxResponseFrameBytes ?? responseFrameCap(request.limits.maxOutputBytes)
  const emitWithRequestCap = (response: MvpResponse, exitCode: M2aExitCode): M2aRunOutcome => {
    const encoded = encodeResponseFrame(response, frameCap)
    if (encoded) return { exitCode, response: encoded.response, frame: encoded.bytes }
    if (response.kind === 'error' && response.code === 'response_too_large') {
      return { exitCode: M2A_EXIT_CODES.FATAL }
    }
    const fallback = buildMvpError({
      code: 'response_too_large',
      message: 'The response exceeds the transport frame cap and was not truncated',
      executionId,
      requestDigest,
    })
    const fallbackFrame = encodeResponseFrame(fallback, frameCap)
    return fallbackFrame
      ? { exitCode: M2A_EXIT_CODES.FATAL, response: fallbackFrame.response, frame: fallbackFrame.bytes }
      : { exitCode: M2A_EXIT_CODES.FATAL }
  }

  // ---- Lifecycle persistence happens only after ingress validated the request.
  const lifecyclePersistence: LifecyclePersistenceState = {}
  try {
    const begun = await options.lifecycle.begin(request, options.lifecycleDeadlineMs)
    lifecyclePersistence.lastPersisted = { phase: begun.phase, cleanup: begun.cleanup }
  } catch (error) {
    return emitWithRequestCap(buildMvpError({
      code: 'lifecycle_failed',
      message: `Lifecycle persistence failed: ${errorText(error)}`,
      executionId,
      requestDigest,
    }), M2A_EXIT_CODES.FATAL)
  }

  /**
   * Persist one lifecycle transition and record whether it actually reached the durable file.
   *
   * `JsonLifecycleStore.update()` advances its in-memory record before persisting, so a failed
   * write must not be reported as success. The last durable snapshot is tracked separately and
   * the run is downgraded to an explicit persistence error at the end.
   */
  const persistLifecycle = async (patch: LifecyclePatch): Promise<boolean> => {
    try {
      const record = await options.lifecycle.update(executionId, patch)
      lifecyclePersistence.lastPersisted = { phase: record.phase, cleanup: record.cleanup }
      return true
    } catch (error) {
      lifecyclePersistence.failure ??= { message: errorText(error) }
      diagnostics.write(`lifecycle persistence failed for ${executionId}: ${errorText(error)}\n`)
      return false
    }
  }

  let execution: AdapterExecution | undefined
  let workload: WorkloadResult | undefined
  let termination: TerminationResult | undefined
  let lifecycleSnapshot: LifecycleSnapshot | undefined
  let ambiguousCreate = false
  let executionError: M2aError | undefined
  let commandDurationMs = 0
  const collected: CollectedArtifact[] = []
  const artifacts: MvpArtifact[] = []
  let collectedBytes = 0

  const executionController = new AbortController()
  const executionTimeoutMs = Math.max(1, Math.min(
    request.limits.commandTimeoutSeconds * 1000,
    options.maxExecutionMs ?? Number.POSITIVE_INFINITY,
  ))
  const timeoutTimer = setTimeout(() => {
    executionController.abort(new M2aError('execution_timed_out', `Execution exceeded ${executionTimeoutMs} ms`))
  }, executionTimeoutMs)
  const executionDeadlineMs = clock.monotonicMs() + executionTimeoutMs
  const remainingExecutionMs = (): number => Math.max(1, Math.round(executionDeadlineMs - clock.monotonicMs()))

  /**
   * Race one provider stage against the runner's remaining execution budget.
   *
   * The abort signal is still passed to the provider, but it is not the enforcement mechanism:
   * the race guarantees the runner proceeds even when the provider ignores cancellation. A
   * create timeout is ambiguous because the provider may already have allocated a resource.
   */
  const stageDeadline = <T>(operation: Promise<T>, stage: 'create' | 'exec' | 'collect'): Promise<T> =>
    withDeadline(operation, remainingExecutionMs(), () => {
      const error = stage === 'create'
        ? new M2aError('create_ambiguous',
            `Provider create exceeded the ${executionTimeoutMs} ms execution bound; allocation is ambiguous`)
        : stage === 'exec'
          ? new M2aError('execution_timed_out', `Command exceeded the ${executionTimeoutMs} ms execution bound`)
          : new M2aError('output_collection_timed_out',
              `Output collection exceeded the ${executionTimeoutMs} ms execution bound`)
      executionController.abort(error)
      return error
    })
  const onExternalAbort = (): void => {
    executionController.abort(new M2aError('execution_cancelled', 'Execution cancelled by signal'))
  }
  if (options.signal?.aborted) onExternalAbort()
  else options.signal?.addEventListener('abort', onExternalAbort, { once: true })

  try {
    execution = await stageDeadline(
      provider.create(request, prepared.inputData.store, executionController.signal), 'create')
    await persistLifecycle({
      phase: 'created',
      cleanup: 'cleanup_pending',
      providerExecutionId: execution.providerExecutionId,
    })
    if (!isDeepStrictEqual(execution.egress, request.egress)) {
      throw new M2aError('egress_mismatch',
        `Provider reported egress ${JSON.stringify(execution.egress)} but the request requires ${JSON.stringify(request.egress)}`)
    }

    const execStartedMs = clock.monotonicMs()
    const workloadStartedAt = clock.now().toISOString()
    try {
      const execResult = await stageDeadline(
        provider.exec(execution, request.command, request.limits.commandTimeoutSeconds, executionController.signal),
        'exec')
      commandDurationMs = Math.max(0, Math.round(clock.monotonicMs() - execStartedMs))
      workload = produceWorkloadResult(
        { kind: 'returned', exitCode: execResult.exitCode, durationMs: commandDurationMs },
        { startedAt: workloadStartedAt, endedAt: clock.now().toISOString() },
      )
    } catch (error) {
      commandDurationMs = Math.max(0, Math.round(clock.monotonicMs() - execStartedMs))
      const outcome: WorkloadOutcome = options.signal?.aborted
        ? { kind: 'cancelled', durationMs: commandDurationMs }
        : executionController.signal.aborted || (error instanceof M2aError && error.code === 'execution_timed_out')
          ? { kind: 'timed-out', durationMs: commandDurationMs }
          : { kind: 'failed', durationMs: commandDurationMs }
      workload = produceWorkloadResult(outcome, { startedAt: workloadStartedAt, endedAt: clock.now().toISOString() })
      executionError = new M2aError(
        outcome.kind === 'timed-out' ? 'execution_timed_out'
          : outcome.kind === 'cancelled' ? 'execution_cancelled' : 'execution_failed',
        `Command ${outcome.kind}: ${errorText(error)}`,
      )
    }

    if (workload.status === 'completed') {
      try {
        const items = await stageDeadline(
          provider.collect(
            execution, request.expectedOutput?.paths ?? [], request.limits.maxOutputBytes, executionController.signal),
          'collect')
        const allowedPaths = new Set(request.expectedOutput?.paths ?? [])
        const seenArtifactIds = new Set<string>()
        for (const item of items) {
          assertSandboxPath(item.path, 'collected artifact path')
          if (!allowedPaths.has(item.path)) {
            throw new M2aError('artifact_integrity_mismatch',
              `Provider returned an undeclared output path: ${item.path}`)
          }
          if (seenArtifactIds.has(item.id)) {
            throw new M2aError('artifact_integrity_mismatch',
              `Provider returned a duplicate artifact id: ${item.id}`)
          }
          seenArtifactIds.add(item.id)
          if (item.data.length > request.limits.maxOutputBytes
            || collectedBytes + item.data.length > request.limits.maxOutputBytes) {
            throw new M2aError('output_limit_exceeded',
              `Collected output exceeds the ${request.limits.maxOutputBytes}-byte request cap`)
          }
          const artifact = encodeArtifact(item)
          collectedBytes += item.data.length
          collected.push(item)
          artifacts.push(artifact)
        }
      } catch (error) {
        executionError ??= error instanceof M2aError
          ? error
          : new M2aError(
              workload?.status === 'completed' ? 'output_collection_failed' : 'execution_failed',
              `Output collection failed: ${errorText(error)}`)
      }
    }
  } catch (error) {
    if (!execution) {
      ambiguousCreate = error instanceof AmbiguousCreateError
        || (error instanceof M2aError && error.code === 'create_ambiguous')
        || executionController.signal.aborted
        || Boolean(options.signal?.aborted)
      executionError = ambiguousCreate
        ? new M2aError('create_ambiguous', `Create outcome is ambiguous: ${errorText(error)}`)
        : new M2aError('execution_failed', `Provider create failed: ${errorText(error)}`)
    } else {
      executionError ??= error instanceof M2aError
        ? error
        : new M2aError('internal_error', `Unexpected execution failure: ${errorText(error)}`)
    }
  } finally {
    clearTimeout(timeoutTimer)
    options.signal?.removeEventListener('abort', onExternalAbort)

    if (execution) {
      const phase: LifecyclePhase = workload?.status === 'completed' ? 'completed' : 'failed'
      await persistLifecycle({ phase })
      termination = await terminateBounded(
        provider, execution, options.teardownTimeoutMs ?? M2A_LIMITS.defaultTeardownTimeoutMs)
      const patch = terminationToLifecycle(termination)
      const persisted = await persistLifecycle({
        cleanup: patch.cleanup,
        ...(patch.phase ? { phase: patch.phase } : {}),
        ...(patch.lastError ? { lastError: patch.lastError } : {}),
      })
      lifecycleSnapshot = persisted
        ? { phase: patch.phase ?? phase, cleanup: patch.cleanup }
        : lifecyclePersistence.lastPersisted
    } else {
      const phase: LifecyclePhase = ambiguousCreate ? 'cleanup_unknown' : 'failed'
      const cleanup: CleanupStatus = ambiguousCreate ? 'cleanup_unknown' : 'cleanup_confirmed'
      const persisted = await persistLifecycle({
        phase, cleanup, ...(executionError ? { lastError: executionError.message } : {}),
      })
      lifecycleSnapshot = persisted ? { phase, cleanup } : lifecyclePersistence.lastPersisted
    }
  }

  try {
    const finalTermination = termination ?? classifyTermination({
      outcome: 'no-response',
      detail: 'No termination result was produced',
    })
    const wallMs = Math.max(commandDurationMs, Math.round(clock.monotonicMs() - runStartedMs))

    let receipt: MvpReceipt | undefined
    let report: MvpVerificationReport | undefined
    if (execution && workload) {
      const nested = buildExecutionReceipt({
        request, execution, workload, artifacts,
        ...(executionError && workload.status !== 'completed' ? { endReason: executionError.message } : {}),
      })
      report = verifyExecution(request, nested, collected)
      const cost = execution.cost
        ?? (finalTermination.cleanup === 'confirmed' ? finalTermination.providerState.cost : undefined)
      receipt = MvpReceiptSchema.parse({
        mvpVersion: MVP_VERSION,
        requestDigest,
        identity: executionIdentity({
          adapterId: prepared.adapterId,
          backendProvider: execution.provider,
          placement: request.placement,
        }),
        execution: nested,
        workload,
        termination: finalTermination,
        usage: cost
          ? {
              commandDurationMs,
              wallMs,
              outputBytes: collectedBytes,
              providerCostMicroUsd: cost.estimatedMicroUsd,
              costSource: 'provider',
            }
          : { commandDurationMs, wallMs, outputBytes: collectedBytes, costSource: 'unavailable' },
      })
    }

    // A lifecycle write that failed is never reported as a durable transition. Evidence is kept,
    // but the response lifecycle snapshot is the last state that actually persisted.
    if (lifecyclePersistence.failure) {
      const durable = lifecyclePersistence.lastPersisted
      const durableText = durable ? `${durable.phase}/${durable.cleanup}` : 'unknown'
      const response = buildMvpError({
        code: 'lifecycle_persistence_failed',
        message: `At least one lifecycle write failed: ${lifecyclePersistence.failure.message}. Last durable lifecycle state: ${durableText}; the in-memory record may be ahead and is not treated as durable. Provider termination: ${finalTermination.cleanup}.`,
        executionId,
        requestDigest,
        ...(receipt
          ? { partial: { receipt, ...(report ? { report } : {}), ...(artifacts.length ? { artifacts } : {}) } }
          : {}),
        ...(durable ? { lifecycle: durable } : {}),
      })
      return emitWithRequestCap(response, M2A_EXIT_CODES.FATAL)
    }

    // Unconfirmed teardown wins when a resource was actually torn down: the run is not a
    // clean success and evidence is preserved. A create that produced no execution keeps
    // its more specific create error and the lifecycle snapshot records the uncertainty.
    if (execution && finalTermination.cleanup !== 'confirmed') {
      const teardown = teardownError({
        termination: finalTermination,
        executionId,
        requestDigest,
        ...(receipt ? { receipt } : {}),
        ...(report ? { report } : {}),
        ...(artifacts.length ? { artifacts } : {}),
      })
      return emitWithRequestCap(teardown, M2A_EXIT_CODES.TERMINAL)
    }

    if (executionError) {
      const reconcile = executionError.code === 'output_collection_failed'
        ? {
            supported: false,
            reason: 'teardown completed before the collection error was returned; this runtime has no collect-only operation',
          }
        : undefined
      const partial = receipt
        ? {
            receipt,
            ...(report ? { report } : {}),
            ...(artifacts.length ? { artifacts } : {}),
            ...(reconcile ? { reconcile } : {}),
          }
        : undefined
      const response = buildMvpError({
        code: executionError.code,
        message: executionError.message,
        executionId,
        requestDigest,
        ...(partial ? { partial } : {}),
        ...(lifecycleSnapshot ? { lifecycle: lifecycleSnapshot } : {}),
      })
      return emitWithRequestCap(response, M2A_EXIT_CODES.TERMINAL)
    }

    if (!receipt || !report) {
      return emitWithRequestCap(buildMvpError({
        code: 'internal_error',
        message: 'Execution finished without a receipt or verification report',
        executionId,
        requestDigest,
        ...(lifecycleSnapshot ? { lifecycle: lifecycleSnapshot } : {}),
      }), M2A_EXIT_CODES.FATAL)
    }

    const result: MvpResult = {
      mvpVersion: MVP_VERSION,
      kind: 'result',
      executionId,
      requestDigest,
      receipt,
      report,
      artifacts,
    }
    const consistency = checkResponse(result)
    if (consistency.verdict === 'FAIL') {
      const failures = consistency.predicates
        .filter(item => item.outcome === 'FAIL')
        .map(item => `${item.id}: ${item.detail ?? 'failed'}`)
        .join('; ')
      diagnostics.write(`response consistency failed: ${failures}\n`)
      return emitWithRequestCap(buildMvpError({
        code: 'usage_inconsistent',
        message: `The assembled response failed its consistency predicates: ${failures}`,
        executionId,
        requestDigest,
        ...(lifecycleSnapshot ? { lifecycle: lifecycleSnapshot } : {}),
      }), M2A_EXIT_CODES.FATAL)
    }
    return emitWithRequestCap(result, M2A_EXIT_CODES.TERMINAL)
  } catch (error) {
    // §4.6: a fatal internal failure is still classified, never an uncaught throw.
    diagnostics.write(`fatal internal failure: ${errorText(error)}\n`)
    return emitWithRequestCap(buildMvpError({
      code: 'internal_error',
      message: `Fatal internal failure while assembling the response: ${errorText(error)}`,
      executionId,
      requestDigest,
      ...(lifecycleSnapshot ? { lifecycle: lifecycleSnapshot } : {}),
    }), M2A_EXIT_CODES.FATAL)
  }
}

/** A schema-valid minimal error, exported for the CLI's pre-run framing failures. */
export function protocolError(code: string, message: string): MvpError {
  return buildMvpError({ code, message })
}
