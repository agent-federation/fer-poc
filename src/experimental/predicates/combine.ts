/**
 * EXPERIMENTAL / NON-NORMATIVE: deterministic combination and comparison
 * helpers for the B1 predicate layer.
 *
 * SOURCE: §11.0 aggregation (FAIL dominates INCOMPLETE), §5 code-point string
 * comparison, §11.1 normalized egress set equality and lifecycle timestamps.
 * No digest, JCS or trust operation is performed here.
 */
import type { CheckId, CheckOutcome, Limitation } from '../fer-types.ts'
import type { EgressPolicy } from '../wire/execution-request.ts'
import type { PredicateOutcome, PredicateResult } from './types.ts'

const OUTCOME_RANK: Readonly<Record<Exclude<CheckOutcome, 'NOT_APPLICABLE'>, number>> = {
  PASS: 0,
  NOT_EVALUATED: 1,
  UNSUPPORTED: 2,
  INCOMPLETE: 3,
  FAIL: 4,
}

/**
 * Lexicographic comparison by Unicode scalar value (§5). JavaScript's default
 * string order compares UTF-16 code units, which differs for astral characters.
 */
export function compareCodePoints(left: string, right: string): number {
  const leftIterator = left[Symbol.iterator]()
  const rightIterator = right[Symbol.iterator]()
  for (;;) {
    const leftNext = leftIterator.next()
    const rightNext = rightIterator.next()
    if (leftNext.done === true && rightNext.done === true) return 0
    if (leftNext.done === true) return -1
    if (rightNext.done === true) return 1
    const leftCode = leftNext.value.codePointAt(0) ?? 0
    const rightCode = rightNext.value.codePointAt(0) ?? 0
    if (leftCode !== rightCode) return leftCode < rightCode ? -1 : 1
  }
}

/** Code-point sorted, de-duplicated copy. Never mutates the input. */
export function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareCodePoints)
}

/** Canonical, order-insensitive egress representation (§11.1). */
export function normalizedEgress(policy: EgressPolicy): EgressPolicy {
  if (policy.mode !== 'allowlist') return { mode: policy.mode }
  return { mode: 'allowlist', destinations: sortedUnique(policy.destinations) }
}

export function egressEquals(left: EgressPolicy, right: EgressPolicy): boolean {
  const a = normalizedEgress(left)
  const b = normalizedEgress(right)
  if (a.mode !== b.mode) return false
  if (a.mode !== 'allowlist' || b.mode !== 'allowlist') return true
  return a.destinations.length === b.destinations.length
    && a.destinations.every((destination, index) => destination === b.destinations[index])
}

const ISO_OFFSET_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/

/**
 * ISO-8601 date-time with an explicit offset. `Date.parse` supplies calendar
 * validity; the regex rejects date-only and local-time forms that it would accept.
 */
export function isIsoTimestampWithOffset(value: string): boolean {
  return ISO_OFFSET_TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value))
}

/** Instant in milliseconds, or undefined when the value is not parseable. */
export function instantOf(value: string): number | undefined {
  const instant = Date.parse(value)
  return Number.isNaN(instant) ? undefined : instant
}

export function predicate(
  check: CheckId,
  id: string,
  outcome: PredicateOutcome,
  limitations: readonly Limitation[] = [],
  detail?: string,
): PredicateResult {
  return {
    id,
    check,
    outcome,
    limitations: [...limitations],
    ...(detail === undefined ? {} : { detail }),
  }
}

export function dedupeLimitations(limitations: readonly Limitation[]): Limitation[] {
  const seen = new Set<string>()
  const result: Limitation[] = []
  for (const limitation of limitations) {
    const key = `${limitation.code}\u0000${limitation.detail ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    result.push({ ...limitation })
  }
  return result
}

/**
 * Combine predicate outcomes for one check.
 *
 * FAIL dominates INCOMPLETE, then UNSUPPORTED, NOT_EVALUATED and PASS, matching
 * M0's rank. `NOT_APPLICABLE` is not success: it is returned only when it is the
 * sole outcome. A deferred mandatory predicate prevents a PASS but does not
 * rewrite an already non-success outcome (for example O-10's NOT_EVALUATED).
 */
export function combinePredicates(
  predicates: readonly PredicateResult[],
  deferred: readonly string[] = [],
): { outcome: CheckOutcome; limitations: Limitation[] } {
  let outcome: CheckOutcome = 'PASS'
  let notApplicable = false
  let hasDeferred = deferred.length > 0
  const limitations: Limitation[] = []
  for (const item of predicates) {
    limitations.push(...item.limitations)
    if (item.outcome === 'NOT_APPLICABLE') {
      notApplicable = true
      continue
    }
    if (item.outcome === 'DEFERRED') {
      hasDeferred = true
      continue
    }
    if (OUTCOME_RANK[item.outcome] > OUTCOME_RANK[outcome as Exclude<CheckOutcome, 'NOT_APPLICABLE'>]) {
      outcome = item.outcome
    }
  }
  if (outcome === 'PASS' && hasDeferred) outcome = 'INCOMPLETE'
  if (outcome === 'PASS' && notApplicable) outcome = 'NOT_APPLICABLE'
  return { outcome, limitations: dedupeLimitations(limitations) }
}
