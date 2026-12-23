/**
 * EXPERIMENTAL / NON-NORMATIVE: B2 `capabilities/1` independent predicates
 * CA-02..CA-05, CA-07..CA-09 over a raw, A-validated `ProviderCapabilities`
 * descriptor (D1/D2/D3/D4). CA-06 (B3) and CA-10..CA-12 (C) remain deferred.
 *
 * Without a descriptor (the B1 entry point) this keeps the B1 placeholder:
 * INCOMPLETE + `fer.integrity.capability-descriptor-unbound`.
 */
import type { Limitation } from '../fer-types.ts'
import type { ProviderCapabilities } from './b2-ingress.ts'
import { combinePredicates, predicate } from './combine.ts'
import type { IndependentCheckResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const CAPABILITIES = 'fer.check.capabilities/1'

/**
 * B1 deferred list. CA-01 (descriptor schema) is A in B2 and CA-02..CA-09 are
 * evaluated when the B2 ingress is present; CA-10..CA-12 are context-dependent.
 */
export const DEFERRED_CAPABILITY_PREDICATES = [
  'CA-01', 'CA-02', 'CA-03', 'CA-04', 'CA-05', 'CA-06', 'CA-07', 'CA-08', 'CA-09',
] as const

function placeholder(): IndependentCheckResult {
  return {
    id: CAPABILITIES,
    independent: 'INCOMPLETE',
    independentLimitations: [{ code: 'fer.integrity.capability-descriptor-unbound' }],
    predicates: [],
    deferred: [...DEFERRED_CAPABILITY_PREDICATES],
  }
}

export function evaluateCapabilities(
  input?: IndependentEvaluationInput,
  capabilities?: ProviderCapabilities,
): IndependentCheckResult {
  if (input === undefined || capabilities === undefined) return placeholder()

  const { request, receipt } = input
  const configuration = capabilities.configuration
  const actual = receipt.actualPlacement
  const predicates: PredicateResult[] = []
  const deferred: string[] = ['CA-06']

  const compare = (id: string, left: string, right: string, field: string): void => {
    if (left === right) {
      predicates.push(predicate(CAPABILITIES, id, 'PASS', []))
    } else {
      predicates.push(predicate(CAPABILITIES, id, 'FAIL', [], `${field} ${JSON.stringify(left)} differs from actual placement ${JSON.stringify(right)}`))
    }
  }

  compare('CA-02', configuration.provider, actual.provider, 'configuration.provider')
  compare('CA-03', configuration.slug, actual.slug, 'configuration.slug')
  compare('CA-04', configuration.providerApiVersion, actual.providerApiVersion, 'configuration.providerApiVersion')

  if (configuration.configurationDigest !== undefined) {
    if (actual.configurationDigest === undefined) {
      predicates.push(predicate(CAPABILITIES, 'CA-05', 'FAIL', [], 'descriptor configurationDigest is present but actual placement has none'))
    } else {
      compare('CA-05', configuration.configurationDigest, actual.configurationDigest, 'configuration.configurationDigest')
    }
  }

  const egress = capabilities.technical.egress.value
  if (request.egress.mode === 'allow_all') {
    if (egress === 'enforced') {
      predicates.push(predicate(CAPABILITIES, 'CA-08', 'PASS', []))
    } else {
      const limitation: Limitation = { code: 'fer.trust.egress-not-enforced' }
      predicates.push(predicate(CAPABILITIES, 'CA-08', 'PASS', [limitation], `allow_all egress is ${egress}`))
    }
  } else if (egress === 'enforced') {
    predicates.push(predicate(CAPABILITIES, 'CA-07', 'PASS', []))
  } else if (egress === 'reported_only') {
    predicates.push(predicate(
      CAPABILITIES,
      'CA-07',
      'INCOMPLETE',
      [{ code: 'fer.trust.egress-not-enforced' }],
      `egress is reported_only under ${request.egress.mode}`,
    ))
  } else {
    predicates.push(predicate(CAPABILITIES, 'CA-07', 'FAIL', [], `egress is unsupported under ${request.egress.mode}`))
  }

  const ttl = capabilities.technical.ttl.value
  if (ttl === 'unsupported') {
    predicates.push(predicate(CAPABILITIES, 'CA-09', 'FAIL', [], 'ttl unsupported cannot establish the requested bound'))
  } else {
    // D4: other TTL values do not prove deadline enforcement; deadline
    // enforcement remains deferred to C. CA-06 (B3) also remains deferred.
    deferred.push('CA-09')
    predicates.push(predicate(CAPABILITIES, 'CA-09', 'DEFERRED', [], `deadline enforcement for ${ttl} is C (D4)`))
  }

  const combined = combinePredicates(predicates, deferred)
  return {
    id: CAPABILITIES,
    independent: combined.outcome,
    independentLimitations: combined.limitations,
    predicates,
    deferred,
  }
}
