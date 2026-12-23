/**
 * EXPERIMENTAL / NON-NORMATIVE: FER v0.2 vocabulary for the experimental evaluator.
 *
 * Mirrors the check inventory and closed value sets of the pinned FER execution
 * contract v0.2.3.3.11 (§10, §11). This is a reference prototype, not a
 * normative FER implementation and not a PAP component.
 */

/** The 11 execution-scope checks of §11, in contract inventory order. */
export const EXECUTION_CHECK_IDS = [
  'fer.check.contract/1',
  'fer.check.request-binding/1',
  'fer.check.task-binding/1',
  'fer.check.placement/1',
  'fer.check.input-digest/1',
  'fer.check.output-digest/1',
  'fer.check.output-limit/1',
  'fer.check.egress-policy/1',
  'fer.check.lifecycle/1',
  'fer.check.producer-claims/1',
  'fer.check.capabilities/1',
] as const
export type ExecutionCheckId = (typeof EXECUTION_CHECK_IDS)[number]

/** The cleanup-scope check of §11. It never changes the execution verdict. */
export const CLEANUP_CHECK_ID = 'fer.check.cleanup/1' as const
export type CleanupCheckId = typeof CLEANUP_CHECK_ID

export type CheckId = ExecutionCheckId | CleanupCheckId

/** The complete inventory: exactly one of each row is required in a report. */
export const CHECK_IDS: readonly CheckId[] = Object.freeze([...EXECUTION_CHECK_IDS, CLEANUP_CHECK_ID])

export type CheckScope = 'execution' | 'cleanup'

export const CHECK_SCOPES: Readonly<Record<CheckId, CheckScope>> = Object.freeze(
  Object.fromEntries(CHECK_IDS.map(id => [id, id === CLEANUP_CHECK_ID ? 'cleanup' : 'execution'])),
) as Readonly<Record<CheckId, CheckScope>>

export function isExecutionCheckId(id: string): id is ExecutionCheckId {
  return (EXECUTION_CHECK_IDS as readonly string[]).includes(id)
}

export function isKnownCheckId(id: string): id is CheckId {
  return id === CLEANUP_CHECK_ID || isExecutionCheckId(id)
}

export function scopeOfCheck(id: CheckId): CheckScope {
  return CHECK_SCOPES[id]
}

export const CHECK_OUTCOMES = [
  'PASS',
  'FAIL',
  'INCOMPLETE',
  'UNSUPPORTED',
  'NOT_EVALUATED',
  'NOT_APPLICABLE',
] as const
export type CheckOutcome = (typeof CHECK_OUTCOMES)[number]

export function isCheckOutcome(value: unknown): value is CheckOutcome {
  return typeof value === 'string' && (CHECK_OUTCOMES as readonly string[]).includes(value)
}

export const EXECUTION_VERDICTS = ['PASS', 'FAIL', 'INCOMPLETE'] as const
export type ExecutionVerdict = (typeof EXECUTION_VERDICTS)[number]

export function isExecutionVerdict(value: unknown): value is ExecutionVerdict {
  return typeof value === 'string' && (EXECUTION_VERDICTS as readonly string[]).includes(value)
}

/** v0.2 cleanup verdicts. `not_attempted` is a legacy-only value and is not valid here. */
export const CLEANUP_VERDICTS = ['confirmed', 'unknown', 'failed'] as const
export type CleanupVerdict = (typeof CLEANUP_VERDICTS)[number]

export function isCleanupVerdict(value: unknown): value is CleanupVerdict {
  return typeof value === 'string' && (CLEANUP_VERDICTS as readonly string[]).includes(value)
}

export const ADMISSION_STATUSES = ['ADMITTED', 'ADMISSION_INCOMPLETE', 'ADMISSION_FAIL'] as const
export type AdmissionStatus = (typeof ADMISSION_STATUSES)[number]

/**
 * Checks with both context-independent and context-dependent predicates
 * (§11.0). `cleanup/1` is handled separately.
 */
export const MIXED_CHECK_IDS = [
  'fer.check.output-digest/1',
  'fer.check.output-limit/1',
  'fer.check.capabilities/1',
] as const
export type MixedCheckId = (typeof MIXED_CHECK_IDS)[number]

export function isMixedCheck(id: ExecutionCheckId): id is MixedCheckId {
  return (MIXED_CHECK_IDS as readonly string[]).includes(id)
}

/** An open-registry limitation (§14): known codes are stable, unknown codes are surfaced. */
export type Limitation = { code: string; detail?: string }

export type VerificationCheck = {
  id: CheckId
  scope: CheckScope
  outcome: CheckOutcome
  detail?: string
}

/**
 * Experimental subset of the §10 `VerificationReport`.
 *
 * Omitted on purpose (not implemented in this slice): `ferVersion`,
 * `requestDigest`, `receiptDigest` and `reportDigest`. `verdict` is optional
 * only so that an invalid no-branch report can be represented and rejected;
 * a valid report always carries it.
 */
export type VerificationReport = {
  contractVersion: '0.2'
  executionId: string
  verdict?: ExecutionVerdict
  cleanupVerdict: CleanupVerdict
  checks: VerificationCheck[]
  limitations: Limitation[]
}

/** The experimental label carried by documentation and result metadata, never by the wire report. */
export const EXPERIMENTAL_LABEL = 'EXPERIMENTAL / NON-NORMATIVE' as const
