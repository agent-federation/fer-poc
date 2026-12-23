/**
 * EXPERIMENTAL / NON-NORMATIVE: B1 `capabilities/1` placeholder.
 *
 * SOURCE: §7, §11.0/§11.1 capabilities row, §14 mandatory limitation
 * `fer.integrity.capability-descriptor-unbound`, E1c design audit §3.11.
 * The capability descriptor has no structural ingress in this slice, so no B1
 * capability predicate is evaluated. This is not a PASS and not a claim that a
 * descriptor is absent from a real verification input.
 */
import type { IndependentCheckResult } from './types.ts'

const CAPABILITIES = 'fer.check.capabilities/1'

/**
 * CA-01 (strict descriptor schema) and CA-02..CA-09 (independent descriptor
 * predicates) are deferred. CA-10..CA-12 are context-dependent and are not
 * listed here.
 */
export const DEFERRED_CAPABILITY_PREDICATES = [
  'CA-01', 'CA-02', 'CA-03', 'CA-04', 'CA-05', 'CA-06', 'CA-07', 'CA-08', 'CA-09',
] as const

export function evaluateCapabilities(): IndependentCheckResult {
  return {
    id: CAPABILITIES,
    independent: 'INCOMPLETE',
    independentLimitations: [{ code: 'fer.integrity.capability-descriptor-unbound' }],
    predicates: [],
    deferred: [...DEFERRED_CAPABILITY_PREDICATES],
  }
}
