/**
 * EXPERIMENTAL / NON-NORMATIVE: deterministic evaluator for the FER v0.2
 * execution inventory, admission semantics, aggregation, cleanup separation
 * and mid-verification mutation abort.
 *
 * Source-derived rules follow the pinned FER contract v0.2.3.3.11. The only
 * owner-selected overlay is D7-A2 (`owner-d7a2`), which is always labeled and
 * never promoted into normative contract text.
 */
import {
  CHECK_IDS,
  CHECK_SCOPES,
  CLEANUP_CHECK_ID,
  EXECUTION_CHECK_IDS,
  isCheckOutcome,
  isExecutionCheckId,
  isMixedCheck,
  type AdmissionStatus,
  type CheckId,
  type CheckOutcome,
  type CheckScope,
  type CleanupVerdict,
  type ExecutionCheckId,
  type ExecutionVerdict,
  type Limitation,
  type VerificationCheck,
  type VerificationReport,
} from './fer-types.ts'

// ---------------------------------------------------------------------------
// Admission classification (§2.1 SA-08 matrix)
// ---------------------------------------------------------------------------

/**
 * Verifier-context conditions observable before evidence evaluation. These are
 * deployment-owned configuration facts, not producer input.
 */
export const ADMISSION_CONDITIONS = [
  'context-missing',
  'snapshot-ambiguous',
  'context-invalid',
  'trust-anchor-invalid',
  'registry-integrity-failure',
] as const
export type AdmissionCondition = (typeof ADMISSION_CONDITIONS)[number]

type AdmissionRule = { status: Exclude<AdmissionStatus, 'ADMITTED'>; limitation: string }

/**
 * SOURCE: §2.1 SA-08 context-admission matrix. FAIL admission conditions
 * dominate INCOMPLETE admission conditions; all applicable limitations are
 * collected.
 */
const ADMISSION_RULES: Readonly<Record<AdmissionCondition, AdmissionRule>> = {
  'context-missing': { status: 'ADMISSION_INCOMPLETE', limitation: 'fer.trust.verifier-context-missing' },
  'snapshot-ambiguous': { status: 'ADMISSION_INCOMPLETE', limitation: 'fer.integrity.registry-snapshot-ambiguous' },
  'context-invalid': { status: 'ADMISSION_FAIL', limitation: 'fer.trust.verifier-context-invalid' },
  'trust-anchor-invalid': { status: 'ADMISSION_FAIL', limitation: 'fer.trust.trust-anchor-invalid' },
  'registry-integrity-failure': { status: 'ADMISSION_FAIL', limitation: 'fer.trust.registry-integrity-failure' },
}

export type AdmissionClassification = {
  status: AdmissionStatus
  conditions: AdmissionCondition[]
  limitations: Limitation[]
}

export function classifyAdmission(conditions: readonly AdmissionCondition[]): AdmissionClassification {
  const observed = ADMISSION_CONDITIONS.filter(condition => conditions.includes(condition))
  const known = new Set<string>(ADMISSION_CONDITIONS)
  // Unknown runtime values fail closed: they are never ignored into ADMITTED.
  const unknown = conditions.filter(condition => !known.has(condition))
  const status: AdmissionStatus = unknown.length > 0 || observed.some(condition => ADMISSION_RULES[condition].status === 'ADMISSION_FAIL')
    ? 'ADMISSION_FAIL'
    : observed.length > 0
      ? 'ADMISSION_INCOMPLETE'
      : 'ADMITTED'
  const limitations: Limitation[] = observed.map(condition => ({ code: ADMISSION_RULES[condition].limitation }))
  if (unknown.length > 0) limitations.push({ code: 'fer.trust.verifier-context-invalid' })
  return {
    status,
    conditions: observed,
    limitations: limitations.filter((limitation, index) => limitations.findIndex(item => item.code === limitation.code) === index),
  }
}

// ---------------------------------------------------------------------------
// Predicate-level input
// ---------------------------------------------------------------------------

/**
 * Context-dependent predicate slot for one check.
 *
 * - `not-applicable`: no context-dependent predicate applies to this input
 *   (for example no schema obligation on `output-digest/1`).
 * - `required-unavailable`: a context-dependent predicate applies but cannot
 *   be evaluated without admitted trusted context.
 * - `evaluated`: the predicate was evaluated (admitted context only) and
 *   produced this outcome.
 *
 * Under non-admitted admission the evaluator never reads `evaluated` as
 * trusted success; it is retained only as recorded input.
 */
export type PredicateEvaluation =
  | { kind: 'not-applicable' }
  | { kind: 'required-unavailable' }
  | { kind: 'evaluated'; outcome: CheckOutcome; limitations?: readonly Limitation[] }

/**
 * One execution check's predicate outcomes. The evaluator does not compute
 * individual predicates from wire bytes in this slice; it aggregates the
 * outcomes supplied by a verifier front end.
 */
export type ExecutionCheckInput = {
  id: ExecutionCheckId
  /** Outcome of the context-independent mandatory predicates. */
  independent: CheckOutcome
  independentLimitations?: readonly Limitation[]
  context: PredicateEvaluation
}

export type CleanupEvidenceOutcome = 'confirmed' | 'unknown' | 'failed'

/**
 * Cleanup predicate outcomes. `structural` mirrors §10.1 step 1: an invalid
 * receipt cleanup/evidence pair rejects the producer input entirely, so no
 * report is emitted.
 */
export type CleanupEvaluationInput = {
  structural: 'valid' | { invalid: string }
  /** Context-independent cleanup predicates: PASS, FAIL or INCOMPLETE. */
  independent: CheckOutcome
  independentLimitations?: readonly Limitation[]
  /** Evaluated evidence outcome on the admitted path. */
  evidence?: CleanupEvidenceOutcome
  evidenceLimitations?: readonly Limitation[]
  /** R7-05 condition: confirmation is based solely on caller-supplied provider responses. */
  providerResponsesOnly?: boolean
  /** Producer-controlled `receipt.cleanup.cleanup` claim. */
  receiptClaim: CleanupEvidenceOutcome
}

export type D7A2Semantics = 'literal' | 'owner-d7a2'

export type EvaluationInput = {
  executionId: string
  admission: readonly AdmissionCondition[]
  checks: readonly ExecutionCheckInput[]
  cleanup: CleanupEvaluationInput
  /** Mid-verification private-snapshot mutation was detected. */
  mutationOccurred?: boolean
  /** Defaults to the labeled owner overlay `owner-d7a2`. */
  semantics?: D7A2Semantics
}

export type EvaluationProblem = { code: string; detail: string }

export type Step7Verdict = ExecutionVerdict | 'UNDEFINED'
export type Section110Aggregate = ExecutionVerdict | 'NOT_DEFINED'

export type Step7Result = {
  literal: Step7Verdict
  section110: Section110Aggregate
  ownerD7A2: Step7Verdict
  semantics: D7A2Semantics
  verdict: Step7Verdict
}

export type EvaluationResult =
  | { kind: 'rejected'; problems: EvaluationProblem[] }
  | {
      kind: 'report'
      report: VerificationReport
      admission: AdmissionClassification
      step7: Step7Result
      cleanupVerdict: CleanupVerdict
    }

// ---------------------------------------------------------------------------
// Input validation (fail closed)
// ---------------------------------------------------------------------------

const OUTCOME_RANK: Readonly<Record<Exclude<CheckOutcome, 'NOT_APPLICABLE'>, number>> = {
  PASS: 0,
  NOT_EVALUATED: 1,
  UNSUPPORTED: 2,
  INCOMPLETE: 3,
  FAIL: 4,
}

/**
 * Deterministic combine for predicate outcomes. FAIL dominates INCOMPLETE,
 * which dominates UNSUPPORTED, NOT_EVALUATED and PASS. `NOT_APPLICABLE` is
 * excluded by the caller; it is not a success value.
 *
 * The ranking among INCOMPLETE/UNSUPPORTED/NOT_EVALUATED is an experimental
 * tie-break: §11 treats them identically for verdict purposes.
 */
function combineOutcomes(outcomes: readonly CheckOutcome[]): CheckOutcome {
  let winner: CheckOutcome = 'PASS'
  for (const outcome of outcomes) {
    if (outcome === 'NOT_APPLICABLE') continue
    if (OUTCOME_RANK[outcome] > OUTCOME_RANK[winner]) winner = outcome
  }
  return winner
}

function isCleanupEvidenceOutcome(value: string): value is CleanupEvidenceOutcome {
  return value === 'confirmed' || value === 'unknown' || value === 'failed'
}

function isLimitation(value: unknown): value is Limitation {
  if (value === null || typeof value !== 'object') return false
  const limitation = value as { code?: unknown; detail?: unknown }
  return typeof limitation.code === 'string'
    && /^fer\.[a-z0-9.-]+$/.test(limitation.code)
    && (limitation.detail === undefined || typeof limitation.detail === 'string')
}

/**
 * Runtime guard for the complete context-dependent predicate union. The static
 * type is closed, but input must still be checked at runtime: not only the
 * discriminant but also the payload (`evaluated.outcome` and `limitations`).
 * An unknown shape is a rejection, never a silent PASS.
 */
export function isPredicateEvaluation(value: unknown): value is PredicateEvaluation {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as { kind?: unknown; outcome?: unknown; limitations?: unknown }
  const keys = Object.keys(candidate)
  if (candidate.kind === 'not-applicable' || candidate.kind === 'required-unavailable') {
    return keys.length === 1 && keys[0] === 'kind'
  }
  if (candidate.kind !== 'evaluated') return false
  if (!keys.every(key => key === 'kind' || key === 'outcome' || key === 'limitations')) return false
  if (!isCheckOutcome(candidate.outcome) || candidate.outcome === 'NOT_APPLICABLE') return false
  if (candidate.limitations === undefined) return true
  return Array.isArray(candidate.limitations) && candidate.limitations.every(isLimitation)
}

/** Validate the predicate-level input before any aggregation. */
export function validateEvaluationInput(input: EvaluationInput): EvaluationProblem[] {
  const problems: EvaluationProblem[] = []
  if (typeof input.executionId !== 'string' || input.executionId.trim().length === 0) {
    problems.push({ code: 'execution-id-invalid', detail: 'executionId must be a non-empty string' })
  }

  const seen = new Set<string>()
  for (const check of input.checks) {
    if (!isExecutionCheckId(check.id)) {
      problems.push({ code: 'inventory-unknown-check', detail: `unknown execution check id: ${String(check.id)}` })
      continue
    }
    if (seen.has(check.id)) {
      problems.push({ code: 'inventory-duplicate-check', detail: `duplicate execution check id: ${check.id}` })
    }
    seen.add(check.id)

    if (!isCheckOutcome(check.independent)) {
      problems.push({ code: 'inventory-invalid-outcome', detail: `${check.id}: invalid independent outcome` })
      continue
    }
    if (check.independent === 'NOT_APPLICABLE' && check.id !== 'fer.check.output-digest/1') {
      problems.push({
        code: 'inventory-not-applicable',
        detail: `${check.id}: NOT_APPLICABLE is permitted only for output-digest/1 under O-01`,
      })
    }
    if (!isPredicateEvaluation(check.context)) {
      problems.push({
        code: 'inventory-context-invalid',
        detail: `${check.id}: context discriminant must be not-applicable, required-unavailable or evaluated`,
      })
      continue
    }
    if (!isMixedCheck(check.id) && check.context.kind !== 'not-applicable') {
      problems.push({
        code: 'inventory-context-mismatch',
        detail: `${check.id}: a context-independent check cannot declare a context-dependent predicate`,
      })
    }
    if (check.context.kind === 'evaluated' && !isCheckOutcome(check.context.outcome)) {
      problems.push({ code: 'inventory-invalid-outcome', detail: `${check.id}: invalid context outcome` })
    }
    if (check.id === 'fer.check.output-digest/1' && check.independent === 'NOT_APPLICABLE' && check.context.kind !== 'not-applicable') {
      problems.push({
        code: 'inventory-context-mismatch',
        detail: 'output-digest/1: O-01 means no obligation, so no schema predicate can apply',
      })
    }
  }

  if (input.checks.length === 0) {
    problems.push({ code: 'inventory-empty', detail: 'the execution inventory must not be empty' })
  }
  for (const id of EXECUTION_CHECK_IDS) {
    if (!seen.has(id)) problems.push({ code: 'inventory-missing-check', detail: `missing execution check: ${id}` })
  }

  if (input.cleanup.structural !== 'valid') {
    problems.push({
      code: 'producer-input-rejected',
      detail: `invalid receipt cleanup/evidence pair (no report is permitted): ${input.cleanup.structural.invalid}`,
    })
  }
  if (!isCheckOutcome(input.cleanup.independent)) {
    problems.push({ code: 'cleanup-invalid-outcome', detail: 'cleanup independent outcome is invalid' })
  } else if (input.cleanup.independent === 'NOT_APPLICABLE') {
    problems.push({ code: 'cleanup-invalid-outcome', detail: 'cleanup/1 can never be NOT_APPLICABLE' })
  }
  if (!isCleanupEvidenceOutcome(input.cleanup.receiptClaim)) {
    problems.push({ code: 'cleanup-invalid-claim', detail: 'receipt cleanup claim is invalid' })
  }
  if (input.cleanup.evidence !== undefined && !isCleanupEvidenceOutcome(input.cleanup.evidence)) {
    problems.push({ code: 'cleanup-invalid-evidence', detail: 'cleanup evidence outcome is invalid' })
  }
  if (!input.mutationOccurred && classifyAdmission(input.admission).status === 'ADMITTED' && input.cleanup.independent === 'PASS' && input.cleanup.evidence === undefined) {
    problems.push({ code: 'cleanup-evidence-missing', detail: 'admitted context requires an evaluated cleanup evidence outcome' })
  }
  return problems
}

// ---------------------------------------------------------------------------
// Per-check aggregation (§11.0)
// ---------------------------------------------------------------------------

type AggregatedCheck = { check: VerificationCheck; limitations: Limitation[] }

const passOrFailLimitations = (input: ExecutionCheckInput): Limitation[] =>
  input.independentLimitations ? [...input.independentLimitations] : []

const contextLimitations = (context: PredicateEvaluation): Limitation[] =>
  context.kind === 'evaluated' && context.limitations ? [...context.limitations] : []

function executionCheck(
  id: ExecutionCheckId,
  outcome: CheckOutcome,
  limitations: readonly Limitation[] = [],
  detail?: string,
): AggregatedCheck {
  return {
    check: { id, scope: 'execution', outcome, ...(detail ? { detail } : {}) },
    limitations: [...limitations],
  }
}

/**
 * Aggregate one execution check's predicates for the given admission status.
 *
 * SOURCE: §11.0 dependency matrix and aggregation bullets, §10.1 step 5.
 * OWNER overlay: D7-A2 is applied only by `aggregateExecutionVerdict`, never here,
 * and it never changes a check outcome.
 */
export function aggregateExecutionCheck(
  input: ExecutionCheckInput,
  admission: AdmissionClassification,
): AggregatedCheck {
  const mixed = isMixedCheck(input.id)
  const admitted = admission.status === 'ADMITTED'
  // Defensive normalization for direct callers: an unrecognized discriminant
  // behaves like an unavailable context predicate (INCOMPLETE / forced FAIL),
  // never like a passing one.
  const context: PredicateEvaluation = isPredicateEvaluation(input.context)
    ? input.context
    : { kind: 'required-unavailable' }

  if (admitted) {
    if (input.independent === 'NOT_APPLICABLE') {
      // O-01 is the first matching §11.3 row; it stays NOT_APPLICABLE.
      return executionCheck(input.id, 'NOT_APPLICABLE', [])
    }
    if (context.kind === 'required-unavailable') {
      const outcome: CheckOutcome = input.independent === 'FAIL' ? 'FAIL' : 'INCOMPLETE'
      return executionCheck(input.id, outcome, [...passOrFailLimitations(input), ...contextLimitations(context)], 'context-dependent predicate requires admitted context')
    }
    const outcomes: CheckOutcome[] = [input.independent]
    if (context.kind === 'evaluated') outcomes.push(context.outcome)
    const limitations = [...passOrFailLimitations(input), ...contextLimitations(context)]
    return executionCheck(input.id, combineOutcomes(outcomes), limitations)
  }

  if (admission.status === 'ADMISSION_INCOMPLETE') {
    if (!mixed) return executionCheck(input.id, input.independent, passOrFailLimitations(input))
    if (input.independent === 'FAIL') {
      return executionCheck(input.id, 'FAIL', [...passOrFailLimitations(input), ...admission.limitations], 'independent FAIL dominates admission INCOMPLETE')
    }
    if (input.id === 'fer.check.output-digest/1' && input.independent === 'NOT_APPLICABLE') {
      return executionCheck(input.id, 'NOT_APPLICABLE', [...admission.limitations])
    }
    return executionCheck(input.id, 'INCOMPLETE', [...admission.limitations], 'context-dependent success is unavailable under ADMISSION_INCOMPLETE')
  }

  // ADMISSION_FAIL: context-dependent predicates are forced FAIL. The single
  // narrow exception (D8-B2, §11.0 output-digest row) is when no
  // context-dependent predicate applies at all: the independent outcome is
  // retained. It is confined to output-digest/1 and never generalized.
  if (!mixed) return executionCheck(input.id, input.independent, passOrFailLimitations(input))
  if (input.id === 'fer.check.output-digest/1' && context.kind === 'not-applicable') {
    return executionCheck(input.id, input.independent, passOrFailLimitations(input), 'D8-B2: no context-dependent predicate applies')
  }
  return executionCheck(
    input.id,
    'FAIL',
    [...passOrFailLimitations(input), ...contextLimitations(context), ...admission.limitations],
    'context-dependent predicates forced FAIL under ADMISSION_FAIL',
  )
}

// ---------------------------------------------------------------------------
// Cleanup/1 evaluation (§8.1, §10.1 steps 5-6, §11.0)
// ---------------------------------------------------------------------------

type AggregatedCleanup = {
  check: VerificationCheck
  cleanupVerdict: CleanupVerdict
  limitations: Limitation[]
}

const CLEANUP_UNCONFIRMED: Limitation = { code: 'fer.integrity.cleanup-unconfirmed' }
const CLEANUP_FAILED: Limitation = { code: 'fer.integrity.cleanup-failed' }
const CLEANUP_CLAIM_MISMATCH: Limitation = { code: 'fer.integrity.cleanup-claim-mismatch' }
const PROVIDER_RESPONSE_UNAUTHENTICATED: Limitation = { code: 'fer.trust.provider-response-unauthenticated' }

function cleanupResult(
  outcome: 'PASS' | 'INCOMPLETE' | 'FAIL',
  limitations: readonly Limitation[],
  detail?: string,
): AggregatedCleanup {
  const cleanupVerdict: CleanupVerdict = outcome === 'PASS' ? 'confirmed' : outcome === 'INCOMPLETE' ? 'unknown' : 'failed'
  return {
    check: { id: CLEANUP_CHECK_ID, scope: 'cleanup', outcome, ...(detail ? { detail } : {}) },
    cleanupVerdict,
    limitations: [...limitations],
  }
}

/**
 * Evaluate `cleanup/1`. It is cleanup-scope only: its outcome never changes the
 * execution verdict.
 *
 * SOURCE: §10.1 step 5 condition table and step 6 claim-consistency table,
 * §11.0 cleanup row, §8.1 evidence inventory.
 */
export function aggregateCleanup(
  input: CleanupEvaluationInput,
  admission: AdmissionClassification,
): AggregatedCleanup {
  const independentLimitations = input.independentLimitations ? [...input.independentLimitations] : []
  const evidenceLimitations = input.evidenceLimitations ? [...input.evidenceLimitations] : []

  if (admission.status === 'ADMISSION_INCOMPLETE') {
    if (input.independent === 'FAIL') {
      return cleanupResult('FAIL', [...independentLimitations, ...admission.limitations, CLEANUP_FAILED], 'independent cleanup FAIL dominates admission INCOMPLETE')
    }
    const limitations = [...admission.limitations, CLEANUP_UNCONFIRMED]
    if (input.providerResponsesOnly) limitations.push(PROVIDER_RESPONSE_UNAUTHENTICATED)
    return cleanupResult('INCOMPLETE', limitations, 'cleanup cannot be confirmed under ADMISSION_INCOMPLETE')
  }

  if (admission.status === 'ADMISSION_FAIL') {
    return cleanupResult('FAIL', [...admission.limitations, CLEANUP_FAILED, ...(input.independent === 'FAIL' ? independentLimitations : [])], 'context-dependent cleanup forced FAIL under ADMISSION_FAIL')
  }

  // ADMITTED path.
  if (input.independent === 'FAIL') {
    return cleanupResult('FAIL', [...independentLimitations, CLEANUP_FAILED], 'independent cleanup predicate FAIL')
  }
  if (input.independent !== 'PASS') {
    // INCOMPLETE/UNSUPPORTED/NOT_EVALUATED can never confirm cleanup.
    return cleanupResult('INCOMPLETE', [...independentLimitations, CLEANUP_UNCONFIRMED], 'independent cleanup predicate cannot establish success')
  }

  let evidence = input.evidence ?? 'unknown'
  const extra = [...evidenceLimitations]
  if (input.providerResponsesOnly && evidence === 'confirmed') {
    // R7-05: caller-supplied provider response bytes are not authenticated.
    evidence = 'unknown'
    extra.push(PROVIDER_RESPONSE_UNAUTHENTICATED)
  }

  if (evidence === 'confirmed') {
    if (input.receiptClaim === 'confirmed') return cleanupResult('PASS', extra)
    if (input.receiptClaim === 'unknown') return cleanupResult('INCOMPLETE', [...extra, CLEANUP_UNCONFIRMED, CLEANUP_CLAIM_MISMATCH], 'receipt claim is weaker than evaluated evidence')
    return cleanupResult('FAIL', [...extra, CLEANUP_FAILED, CLEANUP_CLAIM_MISMATCH], 'receipt claims failure despite confirmed evidence')
  }
  if (evidence === 'unknown') {
    if (input.receiptClaim === 'confirmed') return cleanupResult('INCOMPLETE', [...extra, CLEANUP_UNCONFIRMED, CLEANUP_CLAIM_MISMATCH], 'receipt claim cannot upgrade unknown evidence')
    if (input.receiptClaim === 'unknown') return cleanupResult('INCOMPLETE', [...extra, CLEANUP_UNCONFIRMED])
    return cleanupResult('FAIL', [...extra, CLEANUP_FAILED, CLEANUP_CLAIM_MISMATCH], 'receipt claims failure')
  }
  // evidence === 'failed'
  return cleanupResult('FAIL', [...extra, CLEANUP_FAILED, ...(input.receiptClaim !== 'failed' ? [CLEANUP_CLAIM_MISMATCH] : [])])
}

// ---------------------------------------------------------------------------
// Step 7 verdict aggregation and the D7-A2 owner overlay
// ---------------------------------------------------------------------------

const EXECUTION_SCOPED = (checks: readonly VerificationCheck[]): VerificationCheck[] =>
  checks.filter(check => check.scope === 'execution')

/**
 * Compute the step-7 verdict three ways so the experimental overlay is visible:
 *
 * - `literal`: §10.1 step 7 read literally. With a NOT_APPLICABLE check and no
 *   FAIL/INCOMPLETE, no branch matches and the result is `UNDEFINED`.
 * - `section110`: §11.0's aggregation bullets. It defines no separate
 *   `ADMITTED` aggregate (`NOT_DEFINED`).
 * - `ownerD7A2`: OWNER-SELECTED experimental overlay D7-A2. NOT_APPLICABLE is
 *   neutral only in the all-applicable-checks-PASS condition, only for a
 *   complete non-empty inventory and only under admitted context. It never
 *   rewrites a check outcome and never turns an invalid inventory into PASS.
 */
export function aggregateExecutionVerdict(
  checks: readonly VerificationCheck[],
  admission: AdmissionStatus,
  semantics: D7A2Semantics = 'owner-d7a2',
): Step7Result {
  const execution = EXECUTION_SCOPED(checks)
  // A valid inventory has the exact 11 IDs and NOT_APPLICABLE only on
  // output-digest/1 (§11). D7-A2 must not rescue an invalid inventory.
  const validInventory =
    execution.length === EXECUTION_CHECK_IDS.length &&
    new Set(execution.map(check => check.id)).size === EXECUTION_CHECK_IDS.length &&
    execution.every(check => isExecutionCheckId(check.id)) &&
    execution.every(check => check.outcome !== 'NOT_APPLICABLE' || check.id === 'fer.check.output-digest/1')

  const hasFail = execution.some(check => check.outcome === 'FAIL')
  const hasProgress = execution.some(check => check.outcome === 'INCOMPLETE' || check.outcome === 'UNSUPPORTED' || check.outcome === 'NOT_EVALUATED')
  const hasNotApplicable = execution.some(check => check.outcome === 'NOT_APPLICABLE')
  const allApplicablePass = execution.every(check => check.outcome === 'PASS' || check.outcome === 'NOT_APPLICABLE')
  const admitted = admission === 'ADMITTED'

  const literal: Step7Verdict = hasFail
    ? 'FAIL'
    : hasProgress
      ? 'INCOMPLETE'
      : allApplicablePass && !hasNotApplicable && admitted
        ? 'PASS'
        : 'UNDEFINED'

  const section110: Section110Aggregate = hasFail
    ? 'FAIL'
    : hasProgress
      ? 'INCOMPLETE'
      : admitted
        ? 'NOT_DEFINED'
        : 'INCOMPLETE'

  const ownerD7A2: Step7Verdict = !validInventory
    ? literal === 'FAIL' || literal === 'INCOMPLETE'
      ? literal
      : 'UNDEFINED'
    : literal !== 'UNDEFINED'
      ? literal
      : section110 !== 'NOT_DEFINED'
        ? section110
        : allApplicablePass && admitted
          ? 'PASS'
          : 'UNDEFINED'

  return {
    literal,
    section110,
    ownerD7A2,
    semantics,
    verdict: semantics === 'owner-d7a2' ? ownerD7A2 : literal,
  }
}

// ---------------------------------------------------------------------------
// Mid-verification context mutation (§2.1, §10.1 step 4)
// ---------------------------------------------------------------------------

/**
 * Fail-closed context-mutation abort: ALL checks FAIL, verdict FAIL, cleanup
 * failed, and previously evaluated evidence is discarded. SOURCE: §2.1
 * "Mid-verification context mutation", §11.0 mutation bullet.
 */
export function contextMutationReport(executionId: string): VerificationReport {
  return {
    contractVersion: '0.2',
    executionId,
    verdict: 'FAIL',
    cleanupVerdict: 'failed',
    checks: CHECK_IDS.map(id => ({ id, scope: CHECK_SCOPES[id], outcome: 'FAIL' })),
    limitations: [{ code: 'fer.trust.context-mutation' }, { code: 'fer.integrity.cleanup-failed' }],
  }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

function dedupeLimitations(limitations: readonly Limitation[]): Limitation[] {
  const seen = new Set<string>()
  const result: Limitation[] = []
  for (const limitation of limitations) {
    const key = `${limitation.code}\u0000${limitation.detail ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...limitation })
  }
  return result
}

/**
 * Evaluate one verification input. Invalid inventories, invalid producer input
 * and any state with no defined report verdict are rejected rather than
 * completed into INCOMPLETE or a vacuous PASS.
 */
export function evaluate(input: EvaluationInput): EvaluationResult {
  const problems = validateEvaluationInput(input)
  if (problems.length > 0) return { kind: 'rejected', problems }

  const admission = classifyAdmission(input.admission)
  const semantics = input.semantics ?? 'owner-d7a2'

  if (input.mutationOccurred) {
    const report = contextMutationReport(input.executionId)
    const step7 = aggregateExecutionVerdict(report.checks, admission.status, semantics)
    return { kind: 'report', report, admission, step7, cleanupVerdict: 'failed' }
  }

  const aggregated = input.checks.map(check => aggregateExecutionCheck(check, admission))
  const cleanup = aggregateCleanup(input.cleanup, admission)
  const checks: VerificationCheck[] = [...aggregated.map(item => item.check), cleanup.check]

  const step7 = aggregateExecutionVerdict(checks, admission.status, semantics)
  if (step7.verdict === 'UNDEFINED') {
    return {
      kind: 'rejected',
      problems: [{
        code: 'step7-no-branch',
        detail: `no report verdict is defined (literal=${step7.literal}, §11.0=${step7.section110}); refusing to serialize an undefined verdict`,
      }],
    }
  }
  if (admission.status !== 'ADMITTED' && step7.verdict === 'PASS') {
    return {
      kind: 'rejected',
      problems: [{ code: 'pass-under-non-admitted-context', detail: 'PASS is not permitted without admitted trusted context' }],
    }
  }

  const report: VerificationReport = {
    contractVersion: '0.2',
    executionId: input.executionId,
    verdict: step7.verdict,
    cleanupVerdict: cleanup.cleanupVerdict,
    checks,
    limitations: dedupeLimitations([
      ...admission.limitations,
      ...aggregated.flatMap(item => item.limitations),
      ...cleanup.limitations,
    ]),
  }

  return { kind: 'report', report, admission, step7, cleanupVerdict: cleanup.cleanupVerdict }
}

/** Convenience re-export: the scope of an inventory check. */
export function checkScope(id: CheckId): CheckScope {
  return CHECK_SCOPES[id]
}
