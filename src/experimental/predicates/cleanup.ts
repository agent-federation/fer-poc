/**
 * EXPERIMENTAL / NON-NORMATIVE: B1 `cleanup/1` independent predicates CL-01..CL-03.
 *
 * SOURCE: §8.1 (evidence inventory, SA-03, R7-05), §10.1 steps 5-6, §11.0
 * cleanup row, §11.1 cleanup/1. Only predicates determinable from the receipt
 * are evaluated. Trusted registry resolution (CL-07) and digest recomputation
 * (CL-05/CL-08) are not evaluated here.
 */
import type { CleanupEvidenceOutcome } from '../fer-evaluator.ts'
import { EVIDENCE_FAMILY } from '../wire/receipt.ts'
import { combinePredicates, predicate } from './combine.ts'
import type { IndependentCleanupResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const CLEANUP = 'fer.check.cleanup/1'

export function evaluateCleanup(input: IndependentEvaluationInput): IndependentCleanupResult {
  const { receipt } = input
  const claim = receipt.cleanup.cleanup
  const evidence = receipt.cleanup.evidence
  const family = EVIDENCE_FAMILY[evidence.kind]
  const predicates: PredicateResult[] = []
  const deferred: string[] = []
  let evidenceOutcome: CleanupEvidenceOutcome | undefined

  if (family === 'confirmed') {
    // CL-01: a confirmed absence subject must be provider_resource in a receipt.
    if ('subject' in evidence && evidence.subject.kind === 'execution_lookup') {
      predicates.push(predicate(CLEANUP, 'CL-01', 'FAIL', [], 'confirmed evidence uses an execution_lookup subject in a receipt (§7, §8.1)'))
    }
    if (evidence.kind === 'provider_confirmed_destruction') {
      // CL-05: carried destructionObservationDigest recomputation is B3.
      deferred.push('CL-05')
    } else {
      // CL-06 (providerResponsesOnly) is B2; CL-08 responseDigest integrity is B3.
      deferred.push('CL-06', 'CL-08')
    }
  } else if (family === 'unknown') {
    // CL-03: a valid UnknownEvidence is non-confirmation.
    predicates.push(predicate(CLEANUP, 'CL-03', 'PASS', [], `unknown evidence ${evidence.kind}`))
    evidenceOutcome = 'unknown'
  } else if (family === 'failed') {
    // CL-02: valid FailedEvidence always dominates.
    predicates.push(predicate(CLEANUP, 'CL-02', 'FAIL', [], 'teardown_failed'))
    evidenceOutcome = 'failed'
  }

  const combined = combinePredicates(predicates, deferred)
  return {
    independent: combined.outcome,
    independentLimitations: combined.limitations,
    ...(evidenceOutcome !== undefined ? { evidence: evidenceOutcome } : {}),
    receiptClaim: claim,
    predicates,
    deferred,
  }
}
