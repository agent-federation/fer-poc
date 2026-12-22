import { describe, expect, test } from 'bun:test'
import { requestDigest, utf8 } from '../../src/mvp/digest.ts'
import { MvpValidationError, type MvpValidationErrorCode } from '../../src/mvp/errors.ts'
import { MvpRequestSchema, assertNoDuplicateKeys, parseExecuteLine } from '../../src/mvp/request.ts'
import { MVP_INPUT_LIMITS } from '../../src/mvp/version.ts'
import { referenceRequestDigest } from './reference-digest.ts'

/** The complete valid request example from readiness assessment §4.4, byte for byte. */
const COMPLETE_EXAMPLE = '{"mvpVersion":"fer.mvp/0","kind":"execute","request":{"ferVersion":"0.1","executionId":"exec-mvp-1","taskId":"task-mvp-1","policyVersion":"fer-mvp-0","inputs":[{"id":"input:hello","path":"/tmp/fer/input.txt","digest":"sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03","bytes":6,"mediaType":"text/plain"}],"command":"cat /tmp/fer/input.txt","cwd":"/tmp/fer","limits":{"ttlSeconds":300,"commandTimeoutSeconds":60,"maxOutputBytes":65536},"egress":{"mode":"deny_all"},"placement":{"slug":"e2b/2x4"},"expectedOutput":{"paths":["/tmp/fer/out.txt"]}},"experiment":{"profile":"synthetic-public-v1","provider":"sandcovery"},"inputData":[{"id":"input:hello","encoding":"base64","data":"aGVsbG8K"}]}'

const encode = (value: unknown): Uint8Array => utf8(JSON.stringify(value))
const exampleObject = (): Record<string, any> => JSON.parse(COMPLETE_EXAMPLE) as Record<string, any>

function expectCode(fn: () => unknown, code: MvpValidationErrorCode): void {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(MvpValidationError)
    expect((error as MvpValidationError).code).toBe(code)
    return
  }
  throw new Error(`Expected ${code}`)
}

describe('MVP request line', () => {
  test('parses the complete §4.4 example and digests the exact bytes', () => {
    const parsed = parseExecuteLine(utf8(COMPLETE_EXAMPLE))
    expect(parsed.request.mvpVersion).toBe('fer.mvp/0')
    expect(parsed.request.kind).toBe('execute')
    expect(parsed.request.experiment).toEqual({ profile: 'synthetic-public-v1', provider: 'sandcovery' })
    expect(parsed.request.inputData).toEqual([{ id: 'input:hello', encoding: 'base64', data: 'aGVsbG8K' }])
    expect(parsed.requestDigest).toBe(requestDigest(COMPLETE_EXAMPLE))
    expect(parsed.requestDigest).toBe(referenceRequestDigest(COMPLETE_EXAMPLE))
  })

  test('a terminating LF is not part of the digest', () => {
    expect(parseExecuteLine(utf8(`${COMPLETE_EXAMPLE}\n`)).requestDigest)
      .toBe(parseExecuteLine(utf8(COMPLETE_EXAMPLE)).requestDigest)
  })

  test('whitespace changes the digest but not the parsed request', () => {
    const spaced = COMPLETE_EXAMPLE.replace('{"mvpVersion"', '{ "mvpVersion"')
    const a = parseExecuteLine(utf8(COMPLETE_EXAMPLE))
    const b = parseExecuteLine(utf8(spaced))
    expect(b.request).toEqual(a.request)
    expect(b.requestDigest).not.toBe(a.requestDigest)
  })

  test('trims the provider assertion and input ids without changing the digest input', () => {
    const value = exampleObject()
    value.experiment.provider = ' sandcovery '
    value.inputData[0].id = ' input:hello '
    const padded = JSON.stringify(value)
    const parsed = parseExecuteLine(utf8(padded))

    expect(parsed.request.experiment.provider).toBe('sandcovery')
    expect(parsed.request.inputData[0]?.id).toBe('input:hello')
    expect(parsed.requestDigest).toBe(referenceRequestDigest(padded))
    expect(parsed.requestDigest).not.toBe(requestDigest(COMPLETE_EXAMPLE))
  })

  test('rejects duplicate object keys instead of keeping the last value', () => {
    const duplicated = COMPLETE_EXAMPLE.replace('{"mvpVersion"', '{"mvpVersion":"fer.mvp/0","mvpVersion"')
    expectCode(() => parseExecuteLine(utf8(duplicated)), 'protocol_error')
    const nested = COMPLETE_EXAMPLE.replace('"ttlSeconds":300', '"ttlSeconds":300,"ttlSeconds":300')
    expectCode(() => parseExecuteLine(utf8(nested)), 'protocol_error')
  })

  test('compares decoded keys and does not mistake string contents for structure', () => {
    expect(() => assertNoDuplicateKeys('{"a":1,"\\u0061":2}')).toThrow()
    expect(() => assertNoDuplicateKeys('{"a":"{\\"x\\":1}"}')).not.toThrow()
  })

  test('rejects invalid UTF-8', () => {
    expectCode(() => parseExecuteLine(new Uint8Array([0x7b, 0xff, 0x7d])), 'protocol_error')
  })

  test('rejects an oversize line before parsing', () => {
    const oversize = new Uint8Array(MVP_INPUT_LIMITS.maxRequestLineBytes + 1).fill(0x20)
    expectCode(() => parseExecuteLine(oversize), 'protocol_error')
  })

  test('accepts a valid line exactly at the cap and rejects one byte more', () => {
    const exampleBytes = utf8(COMPLETE_EXAMPLE).length
    const atCap = utf8(COMPLETE_EXAMPLE + ' '.repeat(MVP_INPUT_LIMITS.maxRequestLineBytes - exampleBytes))
    expect(atCap.length).toBe(MVP_INPUT_LIMITS.maxRequestLineBytes)
    expect(parseExecuteLine(atCap).request.kind).toBe('execute')

    const overCap = utf8(COMPLETE_EXAMPLE + ' '.repeat(MVP_INPUT_LIMITS.maxRequestLineBytes - exampleBytes + 1))
    expectCode(() => parseExecuteLine(overCap), 'protocol_error')
  })

  test('rejects more than one line', () => {
    expectCode(() => parseExecuteLine(utf8(`${COMPLETE_EXAMPLE}\n${COMPLETE_EXAMPLE}`)), 'protocol_error')
  })

  test('rejects an empty line and invalid JSON', () => {
    expectCode(() => parseExecuteLine(new Uint8Array()), 'protocol_error')
    expectCode(() => parseExecuteLine(utf8('{not json')), 'protocol_error')
  })

  test('rejects request.env', () => {
    const value = exampleObject()
    value.request.env = { SECRET: 'x' }
    expectCode(() => parseExecuteLine(encode(value)), 'request_invalid')
  })

  test('rejects placement.providers', () => {
    const value = exampleObject()
    value.request.placement.providers = ['e2b']
    expectCode(() => parseExecuteLine(encode(value)), 'request_invalid')
  })

  test('rejects any egress mode other than deny_all', () => {
    const value = exampleObject()
    value.request.egress = { mode: 'allow_all' }
    expectCode(() => parseExecuteLine(encode(value)), 'request_invalid')
  })

  test('rejects unknown fields and a wrong mvpVersion', () => {
    const withExtra = exampleObject()
    withExtra.extra = true
    expectCode(() => parseExecuteLine(encode(withExtra)), 'request_invalid')
    const wrongVersion = exampleObject()
    wrongVersion.mvpVersion = 'fer.mvp/1'
    expectCode(() => parseExecuteLine(encode(wrongVersion)), 'request_invalid')
  })

  test('rejects duplicate inputData ids', () => {
    const value = exampleObject()
    value.inputData.push({ ...value.inputData[0] })
    expectCode(() => parseExecuteLine(encode(value)), 'request_invalid')
  })

  test('rejects more than 16 inputs (v0.1 cap)', () => {
    const value = exampleObject()
    value.request.inputs = Array.from({ length: 17 }, (_, index) => ({
      ...value.request.inputs[0], id: `input:${index}`, path: `/sandbox/fer/${index}.txt`,
    }))
    value.inputData = value.request.inputs.map((input: { id: string }) => ({
      id: input.id, encoding: 'base64', data: 'aGVsbG8K',
    }))
    expect(MvpRequestSchema.safeParse(value).success).toBe(false)
  })
})
