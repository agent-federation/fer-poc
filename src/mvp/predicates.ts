/**
 * Workload versus teardown authority predicates (readiness assessment §4.8).
 *
 * The workload result is produced from the command execution only. The teardown
 * result is produced by the provider's typed termination and never changes the
 * workload outcome. An unconfirmed teardown is not a clean success, and its
 * evidence is carried in `MvpError.partial` rather than discarded.
 */
import { isDeepStrictEqual } from 'node:util'
import type { Digest } from '../contract.ts'
import {
  MvpErrorSchema,
  type MvpArtifact,
  type MvpError,
  type MvpReceipt,
  type MvpResponse,
  type MvpVerificationReport,
  type WorkloadResult,
} from './response.ts'
import { terminationToLifecycle, type TerminationResult } from './termination.ts'
import { MVP_VERSION } from './version.ts'

export interface WorkloadTiming {
  startedAt?: string
  endedAt?: string
}

/** What the command execution did. Teardown is deliberately absent. */
export type WorkloadOutcome =
  | { kind: 'returned'; exitCode: number; durationMs: number }
  | { kind: 'timed-out'; durationMs: number }
  | { kind: 'cancelled'; durationMs: number }
  | { kind: 'failed'; durationMs: number }

/**
 * Produce the authoritative workload result.
 *
 * A returned command is `completed` regardless of its exit code; a non-zero
 * exit code is a failed command, not a teardown failure. Timestamps can only
 * come from the workload side.
 */
export function produceWorkloadResult(outcome: WorkloadOutcome, timing: WorkloadTiming = {}): WorkloadResult {
  const common = { durationMs: outcome.durationMs, ...timing }
  switch (outcome.kind) {
    case 'returned':
      return { status: 'completed', exitCode: outcome.exitCode, ...common }
    case 'timed-out':
      return { status: 'timed_out', ...common }
    case 'cancelled':
      return { status: 'cancelled', ...common }
    case 'failed':
      return { status: 'failed', ...common }
  }
}

/** The command ran and succeeded. A non-zero exit code is never success. */
export const workloadSucceeded = (workload: WorkloadResult): boolean =>
  workload.status === 'completed' && workload.exitCode === 0

/** A clean success requires both a successful workload and confirmed teardown. */
export const isCleanSuccess = (receipt: MvpReceipt): boolean =>
  workloadSucceeded(receipt.workload) && receipt.termination.cleanup === 'confirmed'

export type MvpPredicateOutcome = 'PASS' | 'FAIL' | 'NOT_EVALUATED'

export interface MvpPredicate {
  id: string
  outcome: MvpPredicateOutcome
  detail?: string
}

export interface MvpPredicateReport {
  verdict: 'PASS' | 'FAIL' | 'INCOMPLETE'
  predicates: MvpPredicate[]
}

const predicate = (id: string, outcome: MvpPredicateOutcome, detail?: string): MvpPredicate =>
  ({ id, outcome, ...(detail ? { detail } : {}) })

const toReport = (predicates: MvpPredicate[]): MvpPredicateReport => ({
  verdict: predicates.some(item => item.outcome === 'FAIL') ? 'FAIL'
    : predicates.some(item => item.outcome === 'NOT_EVALUATED') ? 'INCOMPLETE'
    : 'PASS',
  predicates,
})

export interface ReceiptConsistencyOptions {
  artifacts?: MvpArtifact[]
}

/**
 * Check the §4.8 cross-field predicates on one receipt.
 *
 * These are consistency checks, not a DSH acceptance verdict.
 */
export function checkReceiptConsistency(
  receipt: MvpReceipt,
  options: ReceiptConsistencyOptions = {},
): MvpPredicateReport {
  const predicates: MvpPredicate[] = []
  const { workload, execution, termination, usage } = receipt

  const workloadProblems: string[] = []
  if (workload.status === 'completed' && workload.exitCode === undefined) workloadProblems.push('completed workload has no exitCode')
  if (workload.startedAt && workload.endedAt && Date.parse(workload.startedAt) > Date.parse(workload.endedAt)) {
    workloadProblems.push('workload endedAt precedes startedAt')
  }
  predicates.push(predicate('mvp.check.workload-fields/1',
    workloadProblems.length ? 'FAIL' : 'PASS', workloadProblems.join('; ') || undefined))

  predicates.push(execution.status === workload.status
    ? predicate('mvp.check.compat-status/1', 'PASS')
    : predicate('mvp.check.compat-status/1', 'FAIL',
      `execution.status ${execution.status} differs from workload.status ${workload.status}`))

  if (!workload.endedAt || !execution.endedAt) {
    predicates.push(predicate('mvp.check.compat-ended-at/1', 'NOT_EVALUATED', 'workload or compatibility endedAt is absent'))
  } else {
    predicates.push(execution.endedAt === workload.endedAt
      ? predicate('mvp.check.compat-ended-at/1', 'PASS')
      : predicate('mvp.check.compat-ended-at/1', 'FAIL',
        `execution.endedAt ${execution.endedAt} differs from workload.endedAt ${workload.endedAt}`))
  }

  const terminationProblems: string[] = []
  if (termination.cleanup === 'confirmed' && termination.providerState.state !== 'completed') {
    terminationProblems.push('confirmed termination carries a non-completed provider state')
  }
  predicates.push(predicate('mvp.check.termination-evidence/1',
    terminationProblems.length ? 'FAIL' : 'PASS', terminationProblems.join('; ') || undefined))

  if (options.artifacts) {
    const total = options.artifacts.reduce((sum, artifact) => sum + artifact.bytes, 0)
    predicates.push(total === usage.outputBytes
      ? predicate('mvp.check.usage-output-bytes/1', 'PASS')
      : predicate('mvp.check.usage-output-bytes/1', 'FAIL',
        `artifacts total ${total} differs from usage.outputBytes ${usage.outputBytes}`))
  } else {
    predicates.push(predicate('mvp.check.usage-output-bytes/1', 'NOT_EVALUATED', 'No transported artifacts supplied'))
  }

  predicates.push(usage.commandDurationMs <= usage.wallMs
    ? predicate('mvp.check.usage-durations/1', 'PASS')
    : predicate('mvp.check.usage-durations/1', 'FAIL',
      `commandDurationMs ${usage.commandDurationMs} exceeds wallMs ${usage.wallMs}`))

  const costConsistent = usage.costSource === 'provider'
    ? usage.providerCostMicroUsd !== undefined
    : usage.providerCostMicroUsd === undefined
  predicates.push(costConsistent
    ? predicate('mvp.check.usage-cost-source/1', 'PASS')
    : predicate('mvp.check.usage-cost-source/1', 'FAIL', 'costSource and providerCostMicroUsd disagree'))

  return toReport(predicates)
}

export interface ExpectedPartialEvidence {
  receipt?: MvpReceipt
  report?: MvpVerificationReport
  artifacts?: MvpArtifact[]
}

/** Assert that evidence which was available was not dropped from an error. */
export function checkPartialEvidence(error: MvpError, expected: ExpectedPartialEvidence = {}): MvpPredicate {
  const keys = (['receipt', 'report', 'artifacts'] as const).filter(key => expected[key] !== undefined)
  if (keys.length === 0) return predicate('mvp.check.partial-evidence/1', 'NOT_EVALUATED', 'No available evidence to expect')
  const missing = keys.filter(key => !isDeepStrictEqual(error.partial?.[key], expected[key]))
  return missing.length
    ? predicate('mvp.check.partial-evidence/1', 'FAIL', `Dropped available evidence: ${missing.join(', ')}`)
    : predicate('mvp.check.partial-evidence/1', 'PASS')
}

export interface TeardownErrorEvidence extends ExpectedPartialEvidence {
  termination: TerminationResult
  executionId?: string
  requestDigest?: Digest
}

/**
 * Build the error for an unconfirmed teardown without discarding evidence.
 *
 * `partial` contains only what is available. The lifecycle snapshot keeps
 * `cleanup_unknown` and `cleanup_failed` distinct while both stay in the
 * `cleanup_unknown` phase (the resource outcome is unresolved).
 */
export function teardownError(evidence: TeardownErrorEvidence): MvpError {
  const { termination } = evidence
  if (termination.cleanup === 'confirmed') {
    throw new Error('teardownError requires an unconfirmed termination')
  }
  const patch = terminationToLifecycle(termination)
  const partial: ExpectedPartialEvidence = {}
  if (evidence.receipt) partial.receipt = evidence.receipt
  if (evidence.report) partial.report = evidence.report
  if (evidence.artifacts) partial.artifacts = evidence.artifacts
  const error: MvpError = {
    mvpVersion: MVP_VERSION,
    kind: 'error',
    ...(evidence.executionId ? { executionId: evidence.executionId } : {}),
    ...(evidence.requestDigest ? { requestDigest: evidence.requestDigest } : {}),
    code: termination.cleanup === 'unknown' ? 'cleanup_unknown' : 'cleanup_failed',
    message: `Teardown ${termination.cleanup} (${termination.basis}): ${termination.detail}`,
    ...(Object.keys(partial).length ? { partial } : {}),
    lifecycle: { phase: patch.phase ?? 'cleanup_unknown', cleanup: patch.cleanup },
  }
  return MvpErrorSchema.parse(error)
}

/**
 * Check a response for the authority rules the schema cannot express:
 * a plain result must have confirmed teardown, a result must bind to its
 * request, and an unconfirmed teardown error must carry the available evidence.
 */
export function checkResponse(response: MvpResponse, expected: ExpectedPartialEvidence = {}): MvpPredicateReport {
  const predicates: MvpPredicate[] = []
  const receipt = response.kind === 'result' ? response.receipt : response.partial?.receipt
  const artifacts = response.kind === 'result' ? response.artifacts : response.partial?.artifacts
  if (receipt) {
    predicates.push(...checkReceiptConsistency(receipt, artifacts ? { artifacts } : {}).predicates)
  }

  if (response.kind === 'result') {
    predicates.push(response.receipt.termination.cleanup === 'confirmed'
      ? predicate('mvp.check.teardown-independence/1', 'PASS')
      : predicate('mvp.check.teardown-independence/1', 'FAIL',
        'An unconfirmed teardown must be an error with partial evidence, not a plain result'))
    const bindingProblems: string[] = []
    if (response.receipt.requestDigest !== response.requestDigest) {
      bindingProblems.push('receipt.requestDigest differs from response.requestDigest')
    }
    if (response.receipt.execution.executionId !== response.executionId) {
      bindingProblems.push('receipt.execution.executionId differs from response.executionId')
    }
    predicates.push(bindingProblems.length
      ? predicate('mvp.check.result-binding/1', 'FAIL', bindingProblems.join('; '))
      : predicate('mvp.check.result-binding/1', 'PASS'))
  } else if (response.lifecycle && response.lifecycle.cleanup !== 'cleanup_confirmed') {
    predicates.push(checkPartialEvidence(response, expected))
  } else {
    predicates.push(predicate('mvp.check.partial-evidence/1', 'NOT_EVALUATED', 'No unconfirmed teardown in the error'))
  }

  return toReport(predicates)
}
