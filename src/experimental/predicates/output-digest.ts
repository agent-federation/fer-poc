/**
 * EXPERIMENTAL / NON-NORMATIVE: B1 `output-digest/1` independent rows.
 *
 * SOURCE: §11.3 authoritative decision table (table order), §11.4 parser rules,
 * §11.0 output-digest row, Q1-A and Q2-A owner decisions. Only independent
 * rows are evaluated here: O-01, O-02, O-03, O-06, O-07, O-08, O-09 (deferred,
 * B3), O-04, O-10, O-11, O-12 and the O-13 parser sub-predicate.
 * O-05a-f, O-13 schema references, O-14, O-15 and O-16 are context-dependent.
 */
import {
  MAX_JSON_BYTES_HARD_CEILING,
  MAX_JSON_DEPTH_HARD_CEILING,
  parseStrictJson,
} from '../wire/strict-json.ts'
import { correspond, duplicates } from './artifacts.ts'
import { combinePredicates, predicate } from './combine.ts'
import type { IndependentCheckResult, IndependentEvaluationInput, PredicateResult } from './types.ts'

const OUTPUT_DIGEST = 'fer.check.output-digest/1'

/** §11.3: an output obligation exists iff paths are non-empty, schema is present or receipt outputs are non-empty. */
export function hasOutputObligation(input: IndependentEvaluationInput): boolean {
  const { request, receipt } = input
  return (request.expectedOutput?.paths?.length ?? 0) > 0
    || request.expectedOutput?.schema !== undefined
    || receipt.outputs.length > 0
}

function result(
  predicates: readonly PredicateResult[],
  deferred: readonly string[] = [],
): IndependentCheckResult {
  const combined = combinePredicates(predicates, deferred)
  return {
    id: OUTPUT_DIGEST,
    independent: combined.outcome,
    independentLimitations: combined.limitations,
    predicates,
    deferred,
  }
}

export function evaluateOutputDigest(input: IndependentEvaluationInput): IndependentCheckResult {
  const { request, receipt, artifacts } = input
  const obligation = hasOutputObligation(input)

  // O-01: no obligation and no artifact evidence.
  if (!obligation && (artifacts === null || artifacts.length === 0)) {
    return result([predicate(OUTPUT_DIGEST, 'OD-01', 'NOT_APPLICABLE')])
  }

  // O-02: duplicate receipt output IDs/paths.
  const duplicateIds = duplicates(receipt.outputs.map(output => output.id))
  const duplicatePaths = duplicates(receipt.outputs.map(output => output.path))
  if (duplicateIds.length > 0 || duplicatePaths.length > 0) {
    const predicates: PredicateResult[] = []
    if (duplicateIds.length > 0) predicates.push(predicate(OUTPUT_DIGEST, 'OD-02', 'FAIL', [{ code: 'fer.integrity.output-duplicate-id' }]))
    if (duplicatePaths.length > 0) predicates.push(predicate(OUTPUT_DIGEST, 'OD-03', 'FAIL', [{ code: 'fer.integrity.output-duplicate-path' }]))
    return result(predicates)
  }

  // O-03: an expected path is absent from the receipt outputs.
  const missingExpected = (request.expectedOutput?.paths ?? []).filter(
    path => !receipt.outputs.some(output => output.path === path),
  )
  if (missingExpected.length > 0) {
    return result([predicate(OUTPUT_DIGEST, 'OD-04', 'FAIL', [{ code: 'fer.integrity.expected-output-missing' }], `missing: ${missingExpected.join(', ')}`)])
  }

  if (artifacts !== null) {
    // O-06: an artifact shares neither ID nor path with any receipt output.
    const undeclared = artifacts.filter(artifact =>
      !receipt.outputs.some(output => output.id === artifact.id || output.path === artifact.path),
    )
    if (undeclared.length > 0) {
      return result([predicate(OUTPUT_DIGEST, 'OD-09', 'FAIL', [{ code: 'fer.integrity.undeclared-artifact' }], `undeclared: ${undeclared.map(item => item.id).join(', ')}`)])
    }

    // O-07: duplicate artifact IDs/paths.
    const artifactIds = duplicates(artifacts.map(artifact => artifact.id))
    const artifactPaths = duplicates(artifacts.map(artifact => artifact.path))
    if (artifactIds.length > 0 || artifactPaths.length > 0) {
      const predicates: PredicateResult[] = []
      if (artifactIds.length > 0) predicates.push(predicate(OUTPUT_DIGEST, 'OD-10', 'FAIL', [{ code: 'fer.integrity.artifact-duplicate-id' }]))
      if (artifactPaths.length > 0) predicates.push(predicate(OUTPUT_DIGEST, 'OD-11', 'FAIL', [{ code: 'fer.integrity.artifact-duplicate-path' }]))
      return result(predicates)
    }

    // O-08: Q1-A. Ambiguous correspondence fails without selecting a target.
    for (const artifact of artifacts) {
      const match = correspond(artifact, receipt.outputs)
      if (match.kind === 'ambiguous') {
        return result([predicate(OUTPUT_DIGEST, 'OD-12', 'FAIL', [{ code: 'fer.integrity.artifact-metadata-mismatch' }], 'artifact ID and path identify different receipt outputs (Q1-A)')])
      }
      if (match.kind === 'unique') {
        const target = match.output
        if (artifact.id !== target.id || artifact.path !== target.path || artifact.bytes !== target.bytes || artifact.mediaType !== target.mediaType) {
          return result([predicate(OUTPUT_DIGEST, 'OD-12', 'FAIL', [{ code: 'fer.integrity.artifact-metadata-mismatch' }], `artifact ${artifact.id} does not match receipt output ${target.id}`)])
        }
      }
    }
  }

  // O-13 parser sub-predicate: only supplied schema-target artifact paths.
  // It runs before the deferred O-09 return so a determinable independent FAIL
  // is not suppressed by an unevaluated earlier row (independent FAIL
  // dominance, §11.0). Strict §11.3 first-match order is kept whenever O-09 is
  // actually evaluable.
  let implementationLimit = false
  if (request.expectedOutput?.schema !== undefined && artifacts !== null) {
    const targetPaths = new Set(request.expectedOutput.paths ?? [])
    const parserLimitations = new Set<string>()
    for (const artifact of artifacts) {
      if (!targetPaths.has(artifact.path)) continue
      const parsed = parseStrictJson(artifact.data, {
        maxBytes: MAX_JSON_BYTES_HARD_CEILING,
        maxDepth: MAX_JSON_DEPTH_HARD_CEILING,
      })
      if (parsed.ok) continue
      switch (parsed.problem.code) {
        case 'invalid-utf8':
          parserLimitations.add('fer.integrity.invalid-utf8')
          break
        case 'duplicate-key':
          parserLimitations.add('fer.integrity.duplicate-json-key')
          break
        case 'invalid-json':
        case 'non-finite-number':
        case 'invalid-unicode-scalar':
          parserLimitations.add('fer.integrity.invalid-json')
          break
        default:
          implementationLimit = true
      }
    }
    if (parserLimitations.size > 0) {
      return result([predicate(OUTPUT_DIGEST, 'OD-20', 'FAIL', [...parserLimitations].map(code => ({ code })), 'schema-target artifact failed strict parsing')])
    }
  }

  // O-04: schema present but no schema target paths.
  if (request.expectedOutput?.schema !== undefined && (request.expectedOutput.paths?.length ?? 0) === 0) {
    return result([predicate(OUTPUT_DIGEST, 'OD-14', 'INCOMPLETE', [{ code: 'fer.integrity.schema-target-undefined' }])])
  }

  if (artifacts === null) {
    // O-10.
    return result([predicate(OUTPUT_DIGEST, 'OD-17', 'NOT_EVALUATED', [{ code: 'fer.integrity.outputs-not-supplied' }])])
  }
  if (artifacts.length === 0) {
    // O-11.
    return result([predicate(OUTPUT_DIGEST, 'OD-18', 'INCOMPLETE', [{ code: 'fer.integrity.outputs-incomplete' }])])
  }

  // O-12: Q2-A bijective correspondence to a strict subset of unique outputs.
  const targets = new Set<string>()
  let bijective = true
  for (const artifact of artifacts) {
    const match = correspond(artifact, receipt.outputs)
    if (match.kind !== 'unique') {
      bijective = false
      break
    }
    const key = `${match.output.id}\u0000${match.output.path}`
    if (targets.has(key)) {
      bijective = false
      break
    }
    targets.add(key)
  }
  if (bijective && targets.size < receipt.outputs.length) {
    return result([predicate(OUTPUT_DIGEST, 'OD-19', 'INCOMPLETE', [{ code: 'fer.integrity.outputs-incomplete' }], 'artifact correspondence is a strict subset of the receipt outputs (Q2-A)')])
  }

  // O-09 is deferred (SHA-256 recomputation, B3). An unevaluated row is not a
  // matched row, so it does not mask the determinate non-FAIL rows above
  // (O-04/O-11/O-12). The check outcome can never be better than INCOMPLETE
  // while O-09 applies.
  const o09Applies = artifacts !== null
    && artifacts.some(artifact => correspond(artifact, receipt.outputs).kind === 'unique')
  if (o09Applies) {
    return result([], ['OD-13'])
  }

  if (implementationLimit) {
    return result([predicate(OUTPUT_DIGEST, 'OD-20', 'INCOMPLETE', [], 'parser depth/byte ceiling reached; the contract states no such ceiling (E1C-Q6)')])
  }

  // No independent row establishes success; O-16 needs admitted context.
  return result([], ['OD-24'])
}
