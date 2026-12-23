/**
 * EXPERIMENTAL / NON-NORMATIVE: `cleanup/1` independent predicates.
 *
 * B1 evaluates CL-01..CL-03 over the receipt. With the B2 ingress it also
 * evaluates CL-04 (unconditional full-array observationId uniqueness, D5) and
 * CL-06 (conservative providerResponses-only absence handling, D6). CL-05/CL-08
 * (B3) and CL-07/CL-11 (C) remain deferred.
 *
 * SOURCE: §8.1 (evidence inventory, SA-03, R7-05), §10.1 steps 5-6, §11.0
 * cleanup row, §11.1 cleanup/1; readiness package §5.2/§5.4.
 */
import type { Limitation } from '../fer-types.ts'
import type { CleanupEvidenceOutcome } from '../fer-evaluator.ts'
import { EVIDENCE_FAMILY } from '../wire/receipt.ts'
import { duplicates } from './artifacts.ts'
import type { B2Ingress } from './b2-ingress.ts'
import { combinePredicates, dedupeLimitations, predicate } from './combine.ts'
import type { IndependentCleanupResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const CLEANUP = 'fer.check.cleanup/1'

export function evaluateCleanup(input: IndependentEvaluationInput, b2?: B2Ingress): IndependentCleanupResult {
  const { receipt } = input
  const claim = receipt.cleanup.cleanup
  const evidence = receipt.cleanup.evidence
  const family = EVIDENCE_FAMILY[evidence.kind]
  const predicates: PredicateResult[] = []
  const deferred: string[] = []
  const extraLimitations: Limitation[] = []
  let evidenceOutcome: CleanupEvidenceOutcome | undefined
  let providerResponsesOnly: boolean | undefined

  if (b2 !== undefined) {
    // CL-04: D5 — uniqueness applies to the full observations array,
    // independent of whether a cited observation is used by this evidence kind.
    const duplicateIds = duplicates(b2.destructionObservations.map(item => item.observationId))
    if (duplicateIds.length > 0) {
      predicates.push(predicate(
        CLEANUP,
        'CL-04',
        'FAIL',
        [{ code: 'fer.integrity.destruction-observation-invalid' }],
        `duplicate destruction observationId: ${duplicateIds.join(', ')}`,
      ))
    } else {
      predicates.push(predicate(CLEANUP, 'CL-04', 'PASS', []))
    }
  }

  if (family === 'confirmed') {
    // CL-01: a confirmed absence subject must be provider_resource in a receipt.
    if ('subject' in evidence && evidence.subject.kind === 'execution_lookup') {
      predicates.push(predicate(CLEANUP, 'CL-01', 'FAIL', [], 'confirmed evidence uses an execution_lookup subject in a receipt (§7, §8.1)'))
    }
    if (evidence.kind === 'provider_confirmed_destruction') {
      // CL-05: carried destructionObservationDigest recomputation is B3.
      deferred.push('CL-05')
    } else {
      if (b2 === undefined) {
        // CL-06 (providerResponsesOnly) is B2; CL-08 responseDigest integrity is B3.
        deferred.push('CL-06', 'CL-08')
      } else {
        // D6: B2 has no admitted context and cannot observe an independently
        // authenticated evidence source. Absence-kind confirmation remains
        // unknown with the mandatory trust limitation, and B3 CL-08 remains deferred.
        deferred.push('CL-08')
        providerResponsesOnly = true
        evidenceOutcome = 'unknown'
        extraLimitations.push({ code: 'fer.trust.provider-response-unauthenticated' })
      }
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
    independentLimitations: dedupeLimitations([...combined.limitations, ...extraLimitations]),
    ...(evidenceOutcome !== undefined ? { evidence: evidenceOutcome } : {}),
    ...(providerResponsesOnly !== undefined ? { providerResponsesOnly } : {}),
    receiptClaim: claim,
    predicates,
    deferred,
  }
}
