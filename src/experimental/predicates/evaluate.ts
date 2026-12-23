/**
 * EXPERIMENTAL / NON-NORMATIVE: E1c predicate orchestration (B1 and the
 * authorized B2 nine-predicate slice).
 *
 * SOURCE: E1c design audit §8.1/§8.2, B2 readiness package §4/§5. This module
 * evaluates only context-independent predicates. It constructs no
 * VerificationReport, verdict or cleanupVerdict and never evaluates the
 * context-dependent `PredicateEvaluation` slot.
 */
import { EXECUTION_CHECK_IDS, type ExecutionCheckId } from '../fer-types.ts'
import { DIGEST_PATTERN, isRecord } from '../wire/primitives.ts'
import { canonicalizeB2Ingress } from './b2-canonical.ts'
import { validateB2Ingress, type B2Ingress } from './b2-ingress.ts'
import { evaluateCapabilities } from './capabilities.ts'
import { evaluateCleanup } from './cleanup.ts'
import { evaluateEnvelope } from './envelope.ts'
import { evaluateOutputDigest } from './output-digest.ts'
import { evaluateOutputLimit } from './output-limit.ts'
import type {
  IndependentCheckResult,
  IndependentEvaluationInput,
  IndependentEvaluationResult,
  IndependentInputProblem,
} from './types.ts'

/**
 * Caller-contract validation only, NOT the §10.1 step-1 producer structural
 * domain. It checks the shapes E1c reads and deliberately does not judge
 * duplicates, byte domains, digest correctness or receipt correspondence;
 * those are B predicates.
 */
function validateInput(input: IndependentEvaluationInput): IndependentInputProblem[] {
  const problems: IndependentInputProblem[] = []
  if (!isRecord(input) || !isRecord(input.request) || !isRecord(input.receipt)) {
    return [{ code: 'input-shape-invalid', detail: 'request and receipt must be objects' }]
  }
  if (input.artifacts !== null && !Array.isArray(input.artifacts)) {
    problems.push({ code: 'artifact-shape-invalid', detail: 'artifacts must be an array or null' })
    return problems
  }
  for (const [index, artifact] of (input.artifacts ?? []).entries()) {
    const path = `artifacts[${index}]`
    if (!isRecord(artifact)) {
      problems.push({ code: 'artifact-shape-invalid', detail: `${path} must be an object` })
      continue
    }
    if (typeof artifact.id !== 'string' || typeof artifact.path !== 'string' || typeof artifact.mediaType !== 'string') {
      problems.push({ code: 'artifact-shape-invalid', detail: `${path} id/path/mediaType must be strings` })
    }
    if (typeof artifact.digest !== 'string' || !DIGEST_PATTERN.test(artifact.digest)) {
      problems.push({ code: 'artifact-shape-invalid', detail: `${path} digest must match the §3.1 Digest syntax` })
    }
    if (typeof artifact.bytes !== 'number' || !Number.isFinite(artifact.bytes)) {
      problems.push({ code: 'artifact-shape-invalid', detail: `${path} bytes must be a finite number` })
    }
    if (!(artifact.data instanceof Uint8Array)) {
      problems.push({ code: 'artifact-shape-invalid', detail: `${path} data must be a Uint8Array` })
    }
  }
  return problems
}

export function evaluateIndependentPredicates(
  input: IndependentEvaluationInput,
  b2Ingress?: B2Ingress,
): IndependentEvaluationResult {
  const problems = validateInput(input)
  const rawB2 = b2Ingress ?? (isRecord(input) ? input.b2 : undefined)
  let b2: B2Ingress | undefined
  if (rawB2 !== undefined) {
    const validated = validateB2Ingress(rawB2)
    if (validated.ok) {
      // §4.8: non-rejecting deterministic ordering before B2 predicates run.
      b2 = canonicalizeB2Ingress(validated.ingress)
    } else {
      problems.push(...validated.problems)
    }
  }
  if (problems.length > 0) return { kind: 'rejected', problems }

  const envelope = evaluateEnvelope(input)
  const byId = new Map<ExecutionCheckId, IndependentCheckResult>([
    ['fer.check.contract/1', envelope.contract],
    ['fer.check.request-binding/1', envelope.requestBinding],
    ['fer.check.task-binding/1', envelope.taskBinding],
    ['fer.check.placement/1', envelope.placement],
    ['fer.check.input-digest/1', envelope.inputDigest],
    ['fer.check.output-digest/1', evaluateOutputDigest(input)],
    ['fer.check.output-limit/1', evaluateOutputLimit(input)],
    ['fer.check.egress-policy/1', envelope.egressPolicy],
    ['fer.check.lifecycle/1', envelope.lifecycle],
    ['fer.check.producer-claims/1', envelope.producerClaims],
    ['fer.check.capabilities/1', evaluateCapabilities(input, b2?.capabilities)],
  ])

  const checks = EXECUTION_CHECK_IDS.map(id => {
    const check = byId.get(id)
    if (check === undefined) throw new Error(`internal: missing predicate result for ${id}`)
    return check
  })

  return { kind: 'evaluated', checks, cleanup: evaluateCleanup(input, b2) }
}
