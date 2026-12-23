/**
 * EXPERIMENTAL / NON-NORMATIVE: runtime mapping from B1 predicate results into
 * the existing M0 input slots.
 *
 * The M0 imports in this file are TYPE-ONLY. No runtime function of
 * `fer-evaluator.ts` is imported or reused.
 *
 * SOURCE: E1c design audit §7.1 and §7.3; E1c owner decisions Q9-B (design
 * direction only, not implemented). `required-unavailable` is set only when a
 * context-dependent predicate is identified as applicable from the available
 * inputs; otherwise `not-applicable`. When capabilities applicability is
 * undetermined the projection is rejected rather than misstated.
 */
import type { CleanupEvaluationInput, ExecutionCheckInput, PredicateEvaluation } from '../fer-evaluator.ts'
import type { EvaluatedIndependentResult, IndependentEvaluationInput, IndependentInputProblem } from './types.ts'

export type M0Projection =
  | {
      kind: 'projected'
      checks: readonly ExecutionCheckInput[]
      cleanup: CleanupEvaluationInput
    }
  | { kind: 'rejected'; problems: readonly IndependentInputProblem[] }

export function toM0Projection(
  input: IndependentEvaluationInput,
  result: EvaluatedIndependentResult,
): M0Projection {
  const problems: IndependentInputProblem[] = []
  const checks: ExecutionCheckInput[] = []

  for (const check of result.checks) {
    let context: PredicateEvaluation
    if (check.id === 'fer.check.output-digest/1') {
      if (check.independent === 'NOT_APPLICABLE') {
        context = { kind: 'not-applicable' }
      } else if (input.request.expectedOutput?.schema !== undefined) {
        context = { kind: 'required-unavailable' }
      } else {
        context = { kind: 'not-applicable' }
      }
    } else if (check.id === 'fer.check.output-limit/1') {
      const providerReported =
        input.receipt.outputLimits.stdout.completeness.kind === 'provider_reported'
        || input.receipt.outputLimits.stderr.completeness.kind === 'provider_reported'
      context = providerReported ? { kind: 'required-unavailable' } : { kind: 'not-applicable' }
    } else if (check.id === 'fer.check.capabilities/1') {
      if (input.receipt.cleanup.cleanup === 'confirmed') {
        context = { kind: 'required-unavailable' }
      } else {
        problems.push({
          code: 'capability-context-applicability-undetermined',
          detail: 'no descriptor ingress: attestation applicability cannot be determined for unconfirmed cleanup; M0 has no undetermined state (Q9)',
        })
        continue
      }
    } else {
      context = { kind: 'not-applicable' }
    }

    checks.push({
      id: check.id,
      independent: check.independent,
      independentLimitations: [...check.independentLimitations],
      context,
    })
  }

  if (problems.length > 0) return { kind: 'rejected', problems }

  return { kind: 'projected', checks, cleanup: toCleanupEvaluationInput(result) }
}

/** Pure cleanup projection; no context applicability is involved. */
export function toCleanupEvaluationInput(result: EvaluatedIndependentResult): CleanupEvaluationInput {
  return {
    structural: 'valid',
    independent: result.cleanup.independent,
    independentLimitations: [...result.cleanup.independentLimitations],
    ...(result.cleanup.evidence !== undefined ? { evidence: result.cleanup.evidence } : {}),
    ...(result.cleanup.evidenceLimitations !== undefined
      ? { evidenceLimitations: [...result.cleanup.evidenceLimitations] }
      : {}),
    ...(result.cleanup.providerResponsesOnly !== undefined
      ? { providerResponsesOnly: result.cleanup.providerResponsesOnly }
      : {}),
    receiptClaim: result.cleanup.receiptClaim,
  }
}
