/**
 * EXPERIMENTAL / NON-NORMATIVE: shared structural-check primitives for the FER
 * v0.2 wire ingress (E1a `ExecutionRequest`, E1b `ExecutionReceipt`).
 *
 * These helpers only inspect already-parsed JSON values and append problems to
 * a caller-owned list. They perform no I/O, compute no digest and know nothing
 * about a request or a receipt shape. Problem `phase`/`code` values are the
 * common `strict-schema` vocabulary both ingress validators declare.
 */
import { isWellFormedUnicode, type JsonObject, type JsonValue } from './strict-json.ts'

/** Minimal structural problem shape shared by the request and receipt validators. */
export type StructuralProblem = {
  phase: string
  code: string
  path: string
  detail: string
}

export type ProblemList = StructuralProblem[]

export const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/

export function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function checkExactKeys(
  object: JsonObject,
  allowed: ReadonlySet<string>,
  required: readonly string[],
  path: string,
  problems: ProblemList,
  describeUnknownField: (key: string) => string = key => `unknown field ${JSON.stringify(key)}`,
): void {
  for (const key of Object.keys(object)) {
    if (allowed.has(key)) continue
    problems.push({
      phase: 'strict-schema',
      code: 'unknown-field',
      path: `${path}.${key}`,
      detail: describeUnknownField(key),
    })
  }
  for (const key of required) {
    if (!Object.hasOwn(object, key)) {
      problems.push({
        phase: 'strict-schema',
        code: 'missing-field',
        path: `${path}.${key}`,
        detail: 'required field is missing',
      })
    }
  }
}

export function checkString(value: JsonValue, path: string, problems: ProblemList): string | undefined {
  if (value === null) {
    problems.push({ phase: 'strict-schema', code: 'null-not-allowed', path, detail: 'explicit null is not a valid string' })
    return undefined
  }
  if (typeof value !== 'string') {
    problems.push({ phase: 'strict-schema', code: 'type-mismatch', path, detail: `expected a string, got ${typeof value}` })
    return undefined
  }
  if (!isWellFormedUnicode(value)) {
    problems.push({ phase: 'strict-schema', code: 'unicode-invalid', path, detail: 'string is not a valid Unicode scalar sequence' })
    return undefined
  }
  return value
}

export function checkNumber(value: JsonValue, path: string, problems: ProblemList): number | undefined {
  if (value === null) {
    problems.push({ phase: 'strict-schema', code: 'null-not-allowed', path, detail: 'explicit null is not a valid number' })
    return undefined
  }
  if (typeof value !== 'number') {
    problems.push({ phase: 'strict-schema', code: 'type-mismatch', path, detail: `expected a number, got ${typeof value}` })
    return undefined
  }
  if (!Number.isFinite(value)) {
    problems.push({ phase: 'strict-schema', code: 'type-mismatch', path, detail: 'number must be finite' })
    return undefined
  }
  return value
}

export function checkArray(value: JsonValue, path: string, problems: ProblemList): JsonValue[] | undefined {
  if (value === null) {
    problems.push({ phase: 'strict-schema', code: 'null-not-allowed', path, detail: 'explicit null is not a valid array' })
    return undefined
  }
  if (!Array.isArray(value)) {
    problems.push({ phase: 'strict-schema', code: 'type-mismatch', path, detail: 'expected an array' })
    return undefined
  }
  return value
}

export function checkObject(value: JsonValue, path: string, problems: ProblemList): JsonObject | undefined {
  if (value === null) {
    problems.push({ phase: 'strict-schema', code: 'null-not-allowed', path, detail: 'explicit null is not a valid object' })
    return undefined
  }
  if (!isRecord(value)) {
    problems.push({ phase: 'strict-schema', code: 'type-mismatch', path, detail: 'expected an object' })
    return undefined
  }
  return value
}

export function checkDigest(value: JsonValue, path: string, problems: ProblemList): void {
  const digest = checkString(value, path, problems)
  if (digest !== undefined && !DIGEST_PATTERN.test(digest)) {
    problems.push({
      phase: 'strict-schema',
      code: 'digest-invalid',
      path,
      detail: 'expected sha256: followed by 64 lowercase hex characters',
    })
  }
}
