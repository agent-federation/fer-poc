/**
 * Strict JSON ingress tests (E1a): UTF-8, grammar, duplicate keys, Unicode
 * scalars, non-finite numbers, size and depth caps.
 */
import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_MAX_JSON_BYTES,
  MAX_JSON_BYTES_HARD_CEILING,
  MAX_JSON_DEPTH_HARD_CEILING,
  isWellFormedUnicode,
  parseStrictJson,
  type StrictJsonProblemCode,
  type StrictJsonParseResult,
} from '../../src/experimental/index.ts'
import { encodeText } from './wire-fixtures.ts'

function expectOk(result: StrictJsonParseResult): Extract<StrictJsonParseResult, { ok: true }> {
  if (!result.ok) throw new Error(`expected valid JSON, got ${result.problem.code}: ${result.problem.detail}`)
  return result
}

function expectProblem(bytes: Uint8Array, code: StrictJsonProblemCode, options?: { maxBytes?: number; maxDepth?: number }) {
  const result = parseStrictJson(bytes, options)
  if (result.ok) throw new Error(`expected a ${code} failure, got valid JSON`)
  expect(result.problem.code).toBe(code)
  return result.problem
}

describe('strict JSON ingress', () => {
  test('accepts valid UTF-8 JSON, including non-ASCII text and surrogate-pair escapes', () => {
    const parsed = expectOk(parseStrictJson(encodeText('{"café":"münich","music":"𝄞","escaped":"\\ud834\\udd1e"}')))
    expect(parsed.value).toEqual({ café: 'münich', music: '𝄞', escaped: '𝄞' })
  })

  test('preserves the distinction between an absent field and an explicit null', () => {
    const withNull = expectOk(parseStrictJson(encodeText('{"present":null}'))).value as Record<string, unknown>
    expect(Object.hasOwn(withNull, 'present')).toBe(true)
    expect(withNull.present).toBeNull()

    const absent = expectOk(parseStrictJson(encodeText('{}'))).value as Record<string, unknown>
    expect(Object.hasOwn(absent, 'present')).toBe(false)
    expect('present' in absent).toBe(false)
  })

  test('rejects malformed UTF-8 instead of substituting U+FFFD', () => {
    expectProblem(Uint8Array.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0xff, 0x7d]), 'invalid-utf8')
    // UTF-8 encoding of a lone surrogate is invalid.
    expectProblem(Uint8Array.from([0x22, 0xed, 0xa0, 0x80, 0x22]), 'invalid-utf8')
    // Overlong encoding of '/'.
    expectProblem(Uint8Array.from([0x22, 0xc0, 0xaf, 0x22]), 'invalid-utf8')
  })

  test('rejects malformed JSON without repair', () => {
    for (const text of [
      '',
      '{',
      '{"a":1,}',
      '{"a":01}',
      '{"a":1} trailing',
      "{'a':1}",
      '[1,]',
      '{"a" 1}',
      '{"a":"unterminated}',
      '{"a":"\\q"}',
      'tru',
    ]) {
      expectProblem(encodeText(text), 'invalid-json')
    }
  })

  test('rejects duplicate keys at every level, including escaped equivalents', () => {
    expectProblem(encodeText('{"a":1,"a":2}'), 'duplicate-key')
    expectProblem(encodeText('{"outer":{"x":1,"x":2}}'), 'duplicate-key')
    expectProblem(encodeText('{"array":[{"k":1,"k":2}]}'), 'duplicate-key')
    expectProblem(encodeText('{"a":1,"\\u0061":2}'), 'duplicate-key')
  })

  test('rejects non-finite numbers', () => {
    expectProblem(encodeText('{"n":1e400}'), 'non-finite-number')
    expectProblem(encodeText('{"n":-1e400}'), 'non-finite-number')
    // NaN/Infinity are not JSON tokens at all.
    expectProblem(encodeText('{"n":NaN}'), 'invalid-json')
    expectProblem(encodeText('{"n":Infinity}'), 'invalid-json')
  })

  test('rejects unpaired surrogate escapes and accepts a valid pair', () => {
    expectProblem(encodeText('"\\ud800"'), 'invalid-unicode-scalar')
    expectProblem(encodeText('"\\udc00"'), 'invalid-unicode-scalar')
    expectProblem(encodeText('"\\ud800\\u0041"'), 'invalid-unicode-scalar')
    expect(expectOk(parseStrictJson(encodeText('"\\ud834\\udd1e"'))).value).toBe('𝄞')
  })

  test('enforces the explicit input-size cap', () => {
    const bytes = encodeText('{"a":1}')
    expect(bytes.byteLength).toBe(7)
    const problem = expectProblem(bytes, 'input-too-large', { maxBytes: 6 })
    expect(problem.detail).toContain('7')
    expect(parseStrictJson(bytes, { maxBytes: 7 }).ok).toBe(true)
    expect(DEFAULT_MAX_JSON_BYTES).toBe(4 * 1024 * 1024)
  })

  test('enforces the nesting-depth cap', () => {
    expectProblem(encodeText('[[[1]]]'), 'depth-exceeded', { maxDepth: 2 })
    expect(parseStrictJson(encodeText('[[[1]]]'), { maxDepth: 3 }).ok).toBe(true)
  })

  test('rejects invalid parser options and cannot be configured past the hard ceilings', () => {
    const bytes = encodeText('{}')
    for (const maxBytes of [NaN, Infinity, -Infinity, -1, 0, 1.5]) {
      expectProblem(bytes, 'invalid-option', { maxBytes })
    }
    for (const maxDepth of [NaN, Infinity, -Infinity, -1, 0, 1.5]) {
      expectProblem(bytes, 'invalid-option', { maxDepth })
    }
    expectProblem(bytes, 'invalid-option', { maxBytes: MAX_JSON_BYTES_HARD_CEILING + 1 })
    expectProblem(bytes, 'invalid-option', { maxDepth: MAX_JSON_DEPTH_HARD_CEILING + 1 })

    // Lower limits stay configurable; the hard ceilings themselves are accepted.
    expectProblem(bytes, 'input-too-large', { maxBytes: 1 })
    expect(parseStrictJson(bytes, { maxBytes: MAX_JSON_BYTES_HARD_CEILING }).ok).toBe(true)
    expect(parseStrictJson(bytes, { maxDepth: MAX_JSON_DEPTH_HARD_CEILING }).ok).toBe(true)
  })

  test('rejects a byte-order mark instead of silently stripping it', () => {
    const bom = Uint8Array.from([0xef, 0xbb, 0xbf])
    const body = encodeText('{}')
    const bytes = new Uint8Array(bom.byteLength + body.byteLength)
    bytes.set(bom)
    bytes.set(body, bom.byteLength)
    expectProblem(bytes, 'invalid-json')
  })

  test('treats __proto__ as ordinary data and never pollutes the prototype', () => {
    const parsed = expectOk(parseStrictJson(encodeText('{"__proto__":{"polluted":true}}'))).value as Record<string, unknown>
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype)
    expect(Object.hasOwn(parsed, '__proto__')).toBe(true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  test('is deterministic for identical bytes', () => {
    const bytes = encodeText('{"b":[1,2],"a":{"c":true}}')
    expect(parseStrictJson(bytes)).toEqual(parseStrictJson(bytes))
  })

  test('recognizes well-formed and ill-formed Unicode strings', () => {
    expect(isWellFormedUnicode('café 𝄞')).toBe(true)
    expect(isWellFormedUnicode('\ud800')).toBe(false)
    expect(isWellFormedUnicode('\udc00')).toBe(false)
    expect(isWellFormedUnicode('\ud834\udd1e')).toBe(true)
  })
})
