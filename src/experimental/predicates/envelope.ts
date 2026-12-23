/**
 * EXPERIMENTAL / NON-NORMATIVE: B1 envelope, binding, placement, input-digest,
 * egress, lifecycle and producer-claim predicates.
 *
 * SOURCE: §11.1 predicate details; §3.1/§3.3/§4/§5/§7/§9/§11.0; the merged E1c
 * design audit (CT-02..04, RB-02, TB-01..03/05/06, PL-01..04, ID-01/02,
 * EP-01/02, LC-01..04, PC-01..04). Q3-Q8 conservative readings are recorded
 * inline. No digest is computed and no A stage is re-run.
 */
import type { Limitation } from '../fer-types.ts'
import {
  combinePredicates,
  egressEquals,
  instantOf,
  isIsoTimestampWithOffset,
  predicate,
} from './combine.ts'
import type { IndependentCheckResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const CONTRACT = 'fer.check.contract/1'
const REQUEST_BINDING = 'fer.check.request-binding/1'
const TASK_BINDING = 'fer.check.task-binding/1'
const PLACEMENT = 'fer.check.placement/1'
const INPUT_DIGEST = 'fer.check.input-digest/1'
const EGRESS = 'fer.check.egress-policy/1'
const LIFECYCLE = 'fer.check.lifecycle/1'
const PRODUCER_CLAIMS = 'fer.check.producer-claims/1'

const SEMVER = /^\d+\.\d+\.\d+$/

function checkResult(
  id: IndependentCheckResult['id'],
  predicates: readonly PredicateResult[],
  deferred: readonly string[] = [],
): IndependentCheckResult {
  const combined = combinePredicates(predicates, deferred)
  return {
    id,
    independent: combined.outcome,
    independentLimitations: combined.limitations,
    predicates,
    deferred,
  }
}

/**
 * contract/1: CT-02..04. CT-05 (capability descriptor strict schema) is
 * deferred because no descriptor ingress exists; the check stays INCOMPLETE.
 */
export function evaluateContract(input: IndependentEvaluationInput): IndependentCheckResult {
  const { receipt } = input
  const predicates: PredicateResult[] = []

  if (receipt.contractVersion !== '0.2') {
    predicates.push(predicate(CONTRACT, 'CT-02', 'FAIL', [], `contractVersion must be '0.2', got ${JSON.stringify(receipt.contractVersion)}`))
  }
  if (!SEMVER.test(receipt.ferVersion)) {
    predicates.push(predicate(CONTRACT, 'CT-03', 'FAIL', [], `ferVersion must be semver, got ${JSON.stringify(receipt.ferVersion)}`))
  }
  const emptyIds = (['executionId', 'taskId', 'policyVersion'] as const).filter(key => receipt[key].length === 0)
  if (emptyIds.length > 0) {
    predicates.push(predicate(CONTRACT, 'CT-04', 'FAIL', [], `non-empty IDs required: ${emptyIds.join(', ')}`))
  }

  return checkResult(CONTRACT, predicates, ['CT-05'])
}

/** request-binding/1: RB-02. RB-01 needs the §5 canonical intent digest (B3). */
export function evaluateRequestBinding(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const predicates: PredicateResult[] = []
  if (receipt.policyVersion !== request.policyVersion) {
    predicates.push(predicate(REQUEST_BINDING, 'RB-02', 'FAIL', [], `receipt.policyVersion ${JSON.stringify(receipt.policyVersion)} differs from request ${JSON.stringify(request.policyVersion)}`))
  }
  return checkResult(REQUEST_BINDING, predicates, ['RB-01'])
}

/**
 * task-binding/1: TB-01..03, TB-05, TB-06.
 * TB-04 (providerExecutionId non-empty) is A-shadowed: E1b rejects an empty
 * value under owner decision B-1, so no B outcome is observable.
 */
export function evaluateTaskBinding(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const predicates: PredicateResult[] = []
  for (const [id, requestValue, receiptValue] of [
    ['TB-01', request.executionId, receipt.executionId],
    ['TB-02', request.taskId, receipt.taskId],
    ['TB-03', request.policyVersion, receipt.policyVersion],
  ] as const) {
    if (requestValue !== receiptValue) {
      predicates.push(predicate(TASK_BINDING, id, 'FAIL', [], `${receiptValue} differs from request ${requestValue}`))
    }
  }
  if (receipt.actualPlacement.provider.length === 0) {
    predicates.push(predicate(TASK_BINDING, 'TB-05', 'FAIL', [], 'actualPlacement.provider must be non-empty (§11.1)'))
  }
  if (receipt.actualPlacement.slug.length === 0) {
    predicates.push(predicate(TASK_BINDING, 'TB-06', 'FAIL', [], 'actualPlacement.slug must be non-empty (§11.1)'))
  }
  return checkResult(TASK_BINDING, predicates)
}

/** placement/1: PL-01..PL-04 (§3.3, §11.1). */
export function evaluatePlacement(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const placement = request.placement
  const actual = receipt.actualPlacement
  const predicates: PredicateResult[] = []

  if (placement?.providers !== undefined && placement.providers.length > 0 && !placement.providers.includes(actual.provider)) {
    predicates.push(predicate(PLACEMENT, 'PL-01', 'FAIL', [], `actual provider ${JSON.stringify(actual.provider)} is not in the requested set`))
  }
  if (placement?.slug !== undefined && actual.slug !== placement.slug) {
    predicates.push(predicate(PLACEMENT, 'PL-02', 'FAIL', [], `actual slug ${JSON.stringify(actual.slug)} differs from ${JSON.stringify(placement.slug)}`))
  }
  if (placement?.configurationDigest !== undefined) {
    if (actual.configurationDigest === undefined) {
      predicates.push(predicate(PLACEMENT, 'PL-03', 'FAIL', [], 'request constrains configurationDigest but actual placement has none'))
    } else if (actual.configurationDigest !== placement.configurationDigest) {
      predicates.push(predicate(PLACEMENT, 'PL-03', 'FAIL', [], 'actual configurationDigest differs from the request constraint'))
    }
  }
  if (actual.configurationDigest === undefined && placement?.configurationDigest === undefined) {
    predicates.push(predicate(PLACEMENT, 'PL-04', 'PASS', [{ code: 'fer.integrity.configuration-unbound' }]))
  }
  return checkResult(PLACEMENT, predicates)
}

/** input-digest/1: ID-01, ID-02. The request already carries each digest. */
export function evaluateInputDigest(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const predicates: PredicateResult[] = []
  const requestIds = new Set(request.inputs.map(item => item.id))
  const receiptIds = Object.keys(receipt.inputDigests)
  const extra = receiptIds.filter(id => !requestIds.has(id))
  const missing = [...requestIds].filter(id => !Object.hasOwn(receipt.inputDigests, id))
  if (extra.length > 0 || missing.length > 0) {
    predicates.push(predicate(INPUT_DIGEST, 'ID-01', 'FAIL', [], `input digests key set differs (extra: ${extra.join(', ') || 'none'}; missing: ${missing.join(', ') || 'none'})`))
  }
  for (const item of request.inputs) {
    const carried = receipt.inputDigests[item.id]
    if (carried !== undefined && carried !== item.digest) {
      predicates.push(predicate(INPUT_DIGEST, 'ID-02', 'FAIL', [], `input ${item.id} digest differs from the request`))
    }
  }
  return checkResult(INPUT_DIGEST, predicates)
}

/** egress-policy/1: EP-01 mode equality, EP-02 allowlist set equality. */
export function evaluateEgressPolicy(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const predicates: PredicateResult[] = []
  if (request.egress.mode !== receipt.egress.mode) {
    predicates.push(predicate(EGRESS, 'EP-01', 'FAIL', [], `egress mode ${receipt.egress.mode} differs from request ${request.egress.mode}`))
  } else if (!egressEquals(request.egress, receipt.egress)) {
    predicates.push(predicate(EGRESS, 'EP-02', 'FAIL', [], 'allowlist destination sets differ'))
  }
  return checkResult(EGRESS, predicates)
}

/**
 * lifecycle/1: LC-01..04.
 * Q3: only the contract-named startedAt/endedAt are validated; createdAt is
 * not, and ordering pairs with an unparseable createdAt are skipped.
 * Q4: endReason has no predicate.
 */
export function evaluateLifecycle(input: IndependentEvaluationInput): IndependentCheckResult {
  const { receipt } = input
  const predicates: PredicateResult[] = []

  // All four receipt statuses are terminal (§3.1), so endedAt is required.
  if (receipt.endedAt === undefined) {
    predicates.push(predicate(LIFECYCLE, 'LC-01', 'FAIL', [], `terminal status ${receipt.status} requires endedAt`))
  }
  if (receipt.status === 'completed' && receipt.exitCode === undefined) {
    predicates.push(predicate(LIFECYCLE, 'LC-03', 'FAIL', [], 'completed status requires exitCode'))
  }
  for (const [name, value] of [['startedAt', receipt.startedAt], ['endedAt', receipt.endedAt]] as const) {
    if (value !== undefined && !isIsoTimestampWithOffset(value)) {
      predicates.push(predicate(LIFECYCLE, 'LC-04', 'FAIL', [], `${name} is not ISO-8601 with an offset`))
    }
  }

  const pairs = [
    [receipt.createdAt, receipt.startedAt],
    [receipt.startedAt, receipt.endedAt],
    [receipt.createdAt, receipt.endedAt],
  ] as const
  for (const [earlier, later] of pairs) {
    if (earlier === undefined || later === undefined) continue
    const a = instantOf(earlier)
    const b = instantOf(later)
    if (a === undefined || b === undefined) continue
    if (a > b) {
      predicates.push(predicate(LIFECYCLE, 'LC-02', 'FAIL', [], `${earlier} is after ${later}`))
      break
    }
  }
  return checkResult(LIFECYCLE, predicates)
}

/**
 * producer-claims/1: PC-01..04.
 * Q7: any non-PASS claim outcome fails the consistency predicate.
 * PC-04 marks the exit claim as consistency-only even on PASS (§11.1).
 */
export function evaluateProducerClaims(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt } = input
  const claims = receipt.producerClaims.claims
  const predicates: PredicateResult[] = []
  const ids = claims.map(claim => claim.checkId)
  const exitClaims = claims.filter(claim => claim.checkId === 'fer.claim.exit-code')
  const egressClaims = claims.filter(claim => claim.checkId === 'fer.claim.egress-policy')

  if (claims.length !== 2 || new Set(ids).size !== ids.length || exitClaims.length !== 1 || egressClaims.length !== 1) {
    predicates.push(predicate(PRODUCER_CLAIMS, 'PC-01', 'FAIL', [], 'exactly one exit-code and one egress-policy claim are required'))
  }

  const exitClaim = exitClaims[0]
  if (exitClaims.length === 1 && exitClaim !== undefined) {
    const ok = receipt.exitCode === undefined
      ? exitClaim.outcome === 'NOT_EVALUATED'
      : exitClaim.outcome === (receipt.exitCode === 0 ? 'PASS' : 'FAIL')
    if (!ok) {
      predicates.push(predicate(PRODUCER_CLAIMS, 'PC-02', 'FAIL', [], `exit claim ${exitClaim.outcome} is inconsistent with exitCode ${String(receipt.exitCode)}`))
    }
  } else if (exitClaims.length !== 1) {
    predicates.push(predicate(PRODUCER_CLAIMS, 'PC-02', 'FAIL', [], 'no unique exit claim to evaluate'))
  }

  const egressClaim = egressClaims[0]
  if (egressClaims.length === 1 && egressClaim !== undefined) {
    if (egressClaim.outcome !== 'PASS' || !egressEquals(receipt.egress, request.egress)) {
      predicates.push(predicate(PRODUCER_CLAIMS, 'PC-03', 'FAIL', [], 'egress claim does not match the normalized request policy'))
    }
  } else if (egressClaims.length !== 1) {
    predicates.push(predicate(PRODUCER_CLAIMS, 'PC-03', 'FAIL', [], 'no unique egress claim to evaluate'))
  }

  if (exitClaims.length === 1) {
    predicates.push(predicate(PRODUCER_CLAIMS, 'PC-04', 'PASS', [{ code: 'fer.trust.producer-claims-consistency-only' }]))
  }

  return checkResult(PRODUCER_CLAIMS, predicates)
}

export type EnvelopePredicates = {
  contract: IndependentCheckResult
  requestBinding: IndependentCheckResult
  taskBinding: IndependentCheckResult
  placement: IndependentCheckResult
  inputDigest: IndependentCheckResult
  egressPolicy: IndependentCheckResult
  lifecycle: IndependentCheckResult
  producerClaims: IndependentCheckResult
}

export function evaluateEnvelope(input: IndependentEvaluationInput): EnvelopePredicates {
  return {
    contract: evaluateContract(input),
    requestBinding: evaluateRequestBinding(input),
    taskBinding: evaluateTaskBinding(input),
    placement: evaluatePlacement(input),
    inputDigest: evaluateInputDigest(input),
    egressPolicy: evaluateEgressPolicy(input),
    lifecycle: evaluateLifecycle(input),
    producerClaims: evaluateProducerClaims(input),
  }
}
