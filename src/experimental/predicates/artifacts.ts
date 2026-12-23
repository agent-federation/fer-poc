/**
 * EXPERIMENTAL / NON-NORMATIVE: artifact correspondence shared by the B1
 * output-digest and output-limit predicates.
 *
 * SOURCE: §11.3 artifact correspondence ("ID or path matches"), Q1-A
 * (ambiguous cross-match is O-08 FAIL with no selected target).
 */
import type { ArtifactRef } from '../wire/execution-request.ts'

export type Correspondence =
  | { kind: 'none' }
  | { kind: 'unique'; output: ArtifactRef }
  | { kind: 'ambiguous'; outputs: readonly ArtifactRef[] }

/**
 * Q1-A: an artifact whose ID matches one output and whose path matches a
 * different output is ambiguous. No ID-first or path-first fallback is applied.
 */
export function correspond(artifact: ArtifactRef, outputs: readonly ArtifactRef[]): Correspondence {
  const byId = outputs.filter(output => output.id === artifact.id)
  const byPath = outputs.filter(output => output.path === artifact.path)
  if (byId.length === 0 && byPath.length === 0) return { kind: 'none' }
  const firstById = byId[0]
  const firstByPath = byPath[0]
  if (byId.length === 1 && byPath.length === 1 && firstById === firstByPath && firstById !== undefined) {
    return { kind: 'unique', output: firstById }
  }
  if (byId.length === 1 && byPath.length === 0 && firstById !== undefined) return { kind: 'unique', output: firstById }
  if (byId.length === 0 && byPath.length === 1 && firstByPath !== undefined) return { kind: 'unique', output: firstByPath }
  const outputsInvolved = [...byId, ...byPath.filter(output => !byId.includes(output))]
  return { kind: 'ambiguous', outputs: outputsInvolved }
}

/** Every value that occurs more than once, in first-occurrence order. */
export function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) repeated.add(value)
    else seen.add(value)
  }
  return [...repeated]
}
