/**
 * EXPERIMENTAL / NON-NORMATIVE: deterministic ordering for B2 VerifierInput
 * arrays, per contract §3.1.1 and readiness package §4.8.
 *
 * Primary keys use the §5 code-point comparator. The final tie-break is the
 * UTF-8 byte order of each element's RFC 8785 JCS serialization. This module
 * performs ordering only: it computes no digest and defines no digest scope.
 */
import type { AbsenceResponseEvidence, B2Ingress, ProviderDestructionObservation } from './b2-ingress.ts'
import { compareCodePoints } from './combine.ts'

const UTF8_ENCODER = new TextEncoder()

function compareUtf8(left: string, right: string): number {
  const a = UTF8_ENCODER.encode(left)
  const b = UTF8_ENCODER.encode(right)
  const length = Math.min(a.length, b.length)
  for (let index = 0; index < length; index += 1) {
    const av = a[index]!
    const bv = b[index]!
    if (av !== bv) return av < bv ? -1 : 1
  }
  return a.length === b.length ? 0 : a.length < b.length ? -1 : 1
}

/**
 * Pure RFC 8785 serializer for the restricted B2 element domain (finite
 * numbers, valid Unicode strings, plain JSON objects and arrays). It is not
 * an import of `fer-report.ts`; `canonicalJson` there sorts object keys by
 * code point and is not assumed to be full RFC 8785.
 */
export function jcsStringify(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') {
    if (!isWellFormed(value)) throw new TypeError('JCS: string is not a valid Unicode scalar sequence')
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('JCS: number must be finite')
    // ECMAScript Number::toString serialization matches RFC 8785 for finite values.
    return JSON.stringify(value)
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) {
    return `[${value.map(item => jcsStringify(item)).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    // RFC 8785 orders property names by UTF-16 code units.
    const keys = Object.keys(record).sort(compareUtf16CodeUnits)
    const parts: string[] = []
    for (const key of keys) {
      const item = record[key]
      if (item === undefined) throw new TypeError(`JCS: undefined value for property ${JSON.stringify(key)}`)
      parts.push(`${jcsStringify(key)}:${jcsStringify(item)}`)
    }
    return `{${parts.join(',')}}`
  }
  throw new TypeError(`JCS: unsupported value type ${typeof value}`)
}

/** RFC 8785 object-key order: lexicographic by UTF-16 code units. */
function compareUtf16CodeUnits(left: string, right: string): number {
  const length = Math.min(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const a = left.charCodeAt(index)
    const b = right.charCodeAt(index)
    if (a !== b) return a < b ? -1 : 1
  }
  return left.length === right.length ? 0 : left.length < right.length ? -1 : 1
}

function isWellFormed(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false
      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false
    }
  }
  return true
}

export function compareJcsUtf8(left: unknown, right: unknown): number {
  return compareUtf8(jcsStringify(left), jcsStringify(right))
}

export function compareProviderResponses(left: AbsenceResponseEvidence, right: AbsenceResponseEvidence): number {
  return compareCodePoints(left.operation, right.operation)
    || compareCodePoints(left.providerApiVersion, right.providerApiVersion)
    || (left.status < right.status ? -1 : left.status > right.status ? 1 : 0)
    || compareCodePoints(left.bodyBase64, right.bodyBase64)
    || compareJcsUtf8(left, right)
}

export function compareDestructionObservations(
  left: ProviderDestructionObservation,
  right: ProviderDestructionObservation,
): number {
  return compareCodePoints(left.observationId, right.observationId)
    || compareCodePoints(left.executionId, right.executionId)
    || compareCodePoints(left.providerExecutionId, right.providerExecutionId)
    || compareCodePoints(left.observedAt, right.observedAt)
    || compareJcsUtf8(left, right)
}

/** Non-mutating canonical copy in §3.1.1 order. */
export function canonicalizeProviderResponses(
  responses: readonly AbsenceResponseEvidence[],
): AbsenceResponseEvidence[] {
  return [...responses].sort(compareProviderResponses)
}

/** Non-mutating canonical copy in §3.1.1 order. */
export function canonicalizeDestructionObservations(
  observations: readonly ProviderDestructionObservation[],
): ProviderDestructionObservation[] {
  return [...observations].sort(compareDestructionObservations)
}

export function canonicalizeB2Ingress(ingress: B2Ingress): B2Ingress {
  return {
    capabilities: ingress.capabilities,
    providerResponses: canonicalizeProviderResponses(ingress.providerResponses),
    destructionObservations: canonicalizeDestructionObservations(ingress.destructionObservations),
  }
}
