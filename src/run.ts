/** Lifecycle driver: create, execute, collect, terminate, build a receipt and verify it. */
import type { AdapterExecution, AdapterStatus, ArtifactStore, CollectedArtifact, ExecutionAdapter } from './adapter.ts'
import type { ArtifactRef, ExecutionReceipt, ExecutionRequest } from './contract.ts'
import { FER_VERSION } from './contract.ts'
import { AmbiguousCreateError, CleanupFailedError } from './errors.ts'
import type { JsonLifecycleStore } from './lifecycle.ts'
import { verifyExecution, type VerificationReport } from './verifier.ts'

const CLEANUP_TIMEOUT_MS = 30_000

export interface RunOptions {
  signal?: AbortSignal
  /** Persist lifecycle state for ambiguous-create and teardown reconciliation. */
  lifecycle?: JsonLifecycleStore
  /** Absolute deadline for lifecycle reconciliation; default 10 minutes. */
  lifecycleDeadlineMs?: number
}

export interface RunResult {
  receipt: ExecutionReceipt
  report: VerificationReport
  artifacts: CollectedArtifact[]
}

const TERMINAL: ReadonlySet<string> = new Set(['completed', 'failed', 'timed_out', 'cancelled'])

const errorText = (error: unknown): string => String(error instanceof Error ? error.message : error).slice(0, 1000)

function terminalStatus(final: AdapterStatus): ExecutionReceipt['status'] {
  return TERMINAL.has(final.state) ? final.state as ExecutionReceipt['status'] : 'failed'
}

function publicArtifact(artifact: CollectedArtifact): ArtifactRef {
  const { data: _data, ...ref } = artifact
  return ref
}

function sameEgress(left: ExecutionRequest['egress'], right: ExecutionRequest['egress']): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

/** Run one request through an adapter and return the receipt, verifier report and collected bytes. */
export async function runExecution(
  adapter: ExecutionAdapter,
  request: ExecutionRequest,
  store: ArtifactStore,
  options: RunOptions = {},
): Promise<RunResult> {
  const { signal, lifecycle } = options
  let begun = false
  let cleanup: AdapterExecution | undefined
  try {
    if (lifecycle) {
      await lifecycle.begin(request, options.lifecycleDeadlineMs)
      begun = true
    }
    const execution: AdapterExecution = await adapter.create(request, store, signal)
    cleanup = execution
    if (lifecycle) {
      await lifecycle.update(request.executionId, { phase: 'created', cleanup: 'cleanup_pending',
        providerExecutionId: execution.providerExecutionId })
    }
    const exec = await adapter.exec(execution, request.command, request.limits.commandTimeoutSeconds, signal)
    const expectedPaths = request.expectedOutput?.paths ?? []
    const artifacts = await adapter.collect(execution, expectedPaths, request.limits.maxOutputBytes, signal)
    const final = await adapter.terminate(execution, signal)
    if (lifecycle) {
      await lifecycle.update(request.executionId, {
        phase: final.state === 'completed' ? 'completed' : 'failed',
        cleanup: final.state === 'completed' ? 'cleanup_confirmed' : 'cleanup_failed',
        ...(final.endReason ? { lastError: final.endReason } : {}),
      })
    }

    const outputs = artifacts.map(publicArtifact)
    const startedAt = final.startedAt ?? execution.startedAt
    const cost = final.cost ?? execution.cost
    const attempts = final.attempts ?? execution.attempts
    const producerClaims = {
      checkerId: 'fer-poc.runner',
      checkerVersion: '0.1.0',
      claims: [
        { checkId: 'fer.claim.exit-code', outcome: exec.exitCode === 0 ? 'PASS' as const : 'FAIL' as const },
        { checkId: 'fer.claim.egress-policy', outcome: sameEgress(request.egress, execution.egress) ? 'PASS' as const : 'FAIL' as const },
        { checkId: 'fer.claim.outputs', outcome: expectedPaths.every(path => outputs.some(output => output.path === path)) ? 'PASS' as const : 'FAIL' as const },
      ],
    }

    const receipt: ExecutionReceipt = {
      ferVersion: FER_VERSION,
      executionId: request.executionId,
      taskId: request.taskId,
      status: terminalStatus(final),
      provider: execution.provider,
      slug: execution.slug,
      providerExecutionId: execution.providerExecutionId,
      createdAt: execution.createdAt,
      ...(startedAt ? { startedAt } : {}),
      ...(final.endedAt ? { endedAt: final.endedAt } : {}),
      ...(final.endReason ? { endReason: final.endReason } : {}),
      exitCode: exec.exitCode,
      durationMs: exec.durationMs,
      egress: execution.egress,
      inputDigests: Object.fromEntries(request.inputs.map(input => [input.id, input.digest])),
      outputs,
      ...(cost ? { cost } : {}),
      ...(attempts ? { attempts } : {}),
      producerClaims,
    }
    const report = verifyExecution(request, receipt, artifacts)
    return { receipt, report, artifacts }
  } catch (error) {
    if (error instanceof CleanupFailedError) {
      if (lifecycle && begun) {
        await lifecycle.update(request.executionId, { phase: 'cleanup_unknown', cleanup: 'cleanup_failed',
          lastError: errorText(error) }).catch(() => { /* preserve the original failure */ })
      }
      throw error
    }
    if (error instanceof AmbiguousCreateError) {
      if (lifecycle && begun) {
        await lifecycle.update(request.executionId, {
          phase: 'cleanup_unknown', cleanup: 'cleanup_unknown', lastError: error.message,
          lastAttemptAt: new Date().toISOString(),
        }).catch(() => { /* preserve the original ambiguity */ })
      }
      throw error
    }
    if (cleanup) {
      let cleanupError: unknown
      try {
        // The caller's signal may already be aborted. Teardown gets its own bounded
        // signal so cancellation cannot turn TTL into the only cleanup mechanism.
        const termination = await adapter.terminate(cleanup, AbortSignal.timeout(CLEANUP_TIMEOUT_MS))
        if (termination.state !== 'completed') {
          cleanupError = new Error(`Teardown reported ${termination.state}${termination.endReason ? `: ${termination.endReason}` : ''}`)
        } else if (lifecycle && begun) {
          await lifecycle.update(request.executionId, { phase: 'failed', cleanup: 'cleanup_confirmed',
            lastError: errorText(error) })
        }
      } catch (failure) {
        cleanupError = failure
      }
      if (cleanupError) {
        if (lifecycle && begun) {
          await lifecycle.update(request.executionId, { phase: 'cleanup_unknown', cleanup: 'cleanup_failed',
            lastError: errorText(cleanupError) }).catch(() => { /* preserve the cleanup failure */ })
        }
        throw new CleanupFailedError([error, cleanupError], 'Execution failed and cleanup was not confirmed')
      }
    } else if (lifecycle && begun) {
      // A non-ambiguous create error means the adapter did not produce a known resource.
      await lifecycle.update(request.executionId, { phase: 'failed', cleanup: 'cleanup_confirmed',
        lastError: errorText(error) }).catch(() => { /* preserve the original error */ })
    }
    throw error
  }
}