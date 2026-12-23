/**
 * EXPERIMENTAL / NON-NORMATIVE: vocabulary for the FER v0.2 B1 predicate layer.
 *
 * SOURCE: pinned FER execution contract v0.2.3.3.11 §11.0/§11.1/§11.3 and the
 * merged E1c design audit (docs/experimental/e1c-independent-predicate-design.md).
 * This module produces predicate outcomes only. It constructs no
 * VerificationReport, verdict or cleanupVerdict.
 */
import type { CheckId, CheckOutcome, ExecutionCheckId, Limitation } from '../fer-types.ts'
import type { CleanupEvidenceOutcome } from '../fer-evaluator.ts'
import type { ArtifactRef, ValidatedExecutionRequest } from '../wire/execution-request.ts'
import type { ExecutionReceipt } from '../wire/receipt.ts'
import type { B2Ingress } from './b2-ingress.ts'

/** Stable B1 predicate ID from the E1c inventory (for example `CT-02`, `OD-12`). */
export type PredicateId = string

/**
 * Design-local predicate outcome. `DEFERRED` is not a FER `CheckOutcome`: it
 * records a mandatory predicate that this slice does not evaluate. It maps to
 * `INCOMPLETE` and never to `PASS`.
 */
export type PredicateOutcome = 'PASS' | 'FAIL' | 'INCOMPLETE' | 'NOT_EVALUATED' | 'NOT_APPLICABLE' | 'DEFERRED'

export type PredicateResult = {
  id: PredicateId
  check: CheckId
  outcome: PredicateOutcome
  limitations: readonly Limitation[]
  detail?: string
}

export type IndependentCheckResult = {
  id: ExecutionCheckId
  independent: CheckOutcome
  independentLimitations: readonly Limitation[]
  predicates: readonly PredicateResult[]
  /** Mandatory predicates not evaluated by this slice, kept visible. */
  deferred: readonly PredicateId[]
}

/** `CollectedArtifact` is an in-memory verification input, not a wire document. */
export type CollectedArtifact = ArtifactRef & { data: Uint8Array }
export type VerificationArtifacts = readonly CollectedArtifact[] | null

export type IndependentCleanupResult = {
  independent: CheckOutcome
  independentLimitations: readonly Limitation[]
  evidence?: CleanupEvidenceOutcome
  evidenceLimitations?: readonly Limitation[]
  providerResponsesOnly?: boolean
  receiptClaim: CleanupEvidenceOutcome
  predicates: readonly PredicateResult[]
  deferred: readonly PredicateId[]
}

export type IndependentEvaluationInput = {
  request: ValidatedExecutionRequest
  receipt: ExecutionReceipt
  artifacts: VerificationArtifacts
  /** B2-specific ingress; may also be passed as the second argument. */
  b2?: B2Ingress
}

/** Caller-contract problem, not a FER producer structural rejection. */
export type IndependentInputProblem = { code: string; detail: string }

export type EvaluatedIndependentResult = {
  checks: readonly IndependentCheckResult[]
  cleanup: IndependentCleanupResult
}

export type IndependentEvaluationResult =
  | { kind: 'rejected'; problems: readonly IndependentInputProblem[] }
  | ({ kind: 'evaluated' } & EvaluatedIndependentResult)
