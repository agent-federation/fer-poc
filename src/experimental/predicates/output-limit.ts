/**
 * EXPERIMENTAL / NON-NORMATIVE: B1 `output-limit/1` predicates OL-01..OL-14.
 *
 * SOURCE: §9 (output limits, streams, artifact bytes, SA-02 Option A), §11.0
 * output-limit row, §11.1. B-3 owner decision: the non-negative/safe-integer
 * domain of retainedBytes/observedBytes/providerTotalBytes is A (E1b), so it is
 * not re-owned here; range relations remain B. OL-15 (trusted stream evidence)
 * is context-dependent and is not an independent deferred predicate.
 */
import type { Limitation } from '../fer-types.ts'
import { correspond, duplicates } from './artifacts.ts'
import { combinePredicates, predicate } from './combine.ts'
import type { IndependentCheckResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const OUTPUT_LIMIT = 'fer.check.output-limit/1'

type CheckedSum = { ok: true; sum: number } | { ok: false; reason: 'overflow' }

/**
 * Checked accumulation over non-negative safe integers. The subtraction test is
 * exact: it never forms an unsafe intermediate value.
 */
export function checkedSum(values: readonly number[]): CheckedSum {
  let sum = 0
  for (const value of values) {
    if (value > Number.MAX_SAFE_INTEGER - sum) return { ok: false, reason: 'overflow' }
    sum += value
  }
  return { ok: true, sum }
}

export function evaluateOutputLimit(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt, artifacts } = input
  const limits = receipt.outputLimits
  const predicates: PredicateResult[] = []

  for (const [id, actual, requested] of [
    ['OL-01', limits.maxOutputBytes, request.limits.maxOutputBytes],
    ['OL-02', limits.maxStdoutBytes, request.limits.maxStdoutBytes],
    ['OL-03', limits.maxStderrBytes, request.limits.maxStderrBytes],
  ] as const) {
    if (actual !== requested) {
      predicates.push(predicate(OUTPUT_LIMIT, id, 'FAIL', [], `evidence max ${actual} differs from requested ${requested}`))
    }
  }

  if (limits.enforcement === 'unsupported') {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-04', 'FAIL', [], 'enforcement unsupported cannot satisfy a requested output limit'))
  }

  const duplicateIds = duplicates(receipt.outputs.map(output => output.id))
  const duplicatePaths = duplicates(receipt.outputs.map(output => output.path))
  const duplicateLimitations: Limitation[] = []
  if (duplicateIds.length > 0) duplicateLimitations.push({ code: 'fer.integrity.output-duplicate-id' })
  if (duplicatePaths.length > 0) duplicateLimitations.push({ code: 'fer.integrity.output-duplicate-path' })
  if (duplicateLimitations.length > 0) {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-05', 'FAIL', duplicateLimitations, 'duplicate receipt outputs fail before summation (§9)'))
  }

  const invalidOutputBytes = receipt.outputs.filter(output => !Number.isSafeInteger(output.bytes) || output.bytes < 0)
  if (invalidOutputBytes.length > 0) {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-08', 'FAIL', [], 'every output bytes must be a non-negative safe integer'))
  }

  if (!Number.isSafeInteger(limits.artifactBytes) || limits.artifactBytes < 0) {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-06', 'FAIL', [], 'artifactBytes must be a non-negative safe integer'))
  } else if (duplicateLimitations.length > 0 || invalidOutputBytes.length > 0) {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-06', 'INCOMPLETE', [], 'sum not evaluated: duplicate or invalid output bytes'))
  } else {
    const sum = checkedSum(receipt.outputs.map(output => output.bytes))
    if (!sum.ok) {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-06', 'FAIL', [], 'output byte sum overflows Number.MAX_SAFE_INTEGER'))
    } else if (limits.artifactBytes !== sum.sum) {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-06', 'FAIL', [], `artifactBytes ${limits.artifactBytes} differs from the output sum ${sum.sum}`))
    }
  }

  if (limits.artifactBytes > request.limits.maxOutputBytes) {
    predicates.push(predicate(OUTPUT_LIMIT, 'OL-07', 'FAIL', [], 'artifactBytes exceeds maxOutputBytes'))
  }

  if (artifacts !== null) {
    for (const artifact of artifacts) {
      const match = correspond(artifact, receipt.outputs)
      if (match.kind === 'unique' && match.output.bytes !== artifact.data.length) {
        predicates.push(predicate(OUTPUT_LIMIT, 'OL-09', 'FAIL', [], `output ${match.output.id} bytes ${match.output.bytes} differs from supplied data length ${artifact.data.length}`))
        break
      }
    }
  }

  const streams = [
    ['stdout', limits.stdout, request.limits.maxStdoutBytes],
    ['stderr', limits.stderr, request.limits.maxStderrBytes],
  ] as const
  for (const [name, stream, budget] of streams) {
    if (stream.retainedBytes > budget) {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-10', 'FAIL', [], `${name} retainedBytes ${stream.retainedBytes} exceeds budget ${budget}`))
    }
    if (stream.observedBytes < stream.retainedBytes) {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-11', 'FAIL', [], `${name} observedBytes is below retainedBytes`))
    }
    if (stream.providerTotalBytes !== undefined && stream.providerTotalBytes < stream.observedBytes) {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-12', 'FAIL', [], `${name} providerTotalBytes is below observedBytes`))
    }
    if (stream.completeness.kind === 'adapter_enforced') {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-13', 'PASS', [{ code: 'fer.integrity.stream-truncated' }], `${name} truncated by the adapter`))
    } else if (stream.completeness.kind === 'unknown') {
      predicates.push(predicate(OUTPUT_LIMIT, 'OL-14', 'INCOMPLETE', [{ code: 'fer.integrity.stream-completeness-unknown' }], `${name} completeness is unknown`))
    }
  }

  const combined = combinePredicates(predicates)
  return {
    id: OUTPUT_LIMIT,
    independent: combined.outcome,
    independentLimitations: combined.limitations,
    predicates,
    deferred: [],
  }
}
