import { describe, expect, test } from 'bun:test'
import { sha256Digest } from '../../src/mvp/digest.ts'
import { MvpValidationError, type MvpValidationErrorCode } from '../../src/mvp/errors.ts'
import { decodeStrictBase64, matchInputData, validateInputData } from '../../src/mvp/input-data.ts'
import { MvpRequestSchema, type MvpRequest } from '../../src/mvp/request.ts'
import { MVP_INPUT_LIMITS, MVP_PROFILE, MVP_VERSION } from '../../src/mvp/version.ts'

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text)
const base64 = (value: Uint8Array): string => Buffer.from(value).toString('base64')

interface InputSpec {
  id: string
  bytes: Uint8Array
}

function requestWith(entries: InputSpec[]): MvpRequest {
  return MvpRequestSchema.parse({
    mvpVersion: MVP_VERSION,
    kind: 'execute',
    request: {
      ferVersion: '0.1',
      executionId: `exec-${entries.length}`,
      taskId: 'task-1',
      policyVersion: 'fer-mvp-0',
      inputs: entries.map((entry, index) => ({
        id: entry.id,
        path: `/sandbox/fer/${index}.bin`,
        digest: sha256Digest(entry.bytes),
        bytes: entry.bytes.length,
        mediaType: 'application/octet-stream',
      })),
      command: 'true',
      limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65536 },
      egress: { mode: 'deny_all' },
    },
    experiment: { profile: MVP_PROFILE, provider: 'sandcovery' },
    inputData: entries.map(entry => ({ id: entry.id, encoding: 'base64', data: base64(entry.bytes) })),
  })
}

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

describe('inputData validation', () => {
  test('accepts a 1:1 request and builds an in-memory store', async () => {
    const payload = bytes('hello\n')
    const validated = validateInputData(requestWith([{ id: 'input:hello', bytes: payload }]))
    expect(validated.entries).toHaveLength(1)
    expect(validated.totalBytes).toBe(payload.length)
    expect(await validated.store.read('input:hello')).toEqual(payload)
  })

  test('rejects a missing input id', () => {
    const request = requestWith([{ id: 'input:a', bytes: bytes('a') }])
    request.inputData[0]!.id = 'input:b'
    expectCode(() => validateInputData(request), 'input_data_missing')
  })

  test('rejects a count mismatch', () => {
    const request = requestWith([{ id: 'input:a', bytes: bytes('a') }])
    request.inputData.push({ id: 'input:b', encoding: 'base64', data: 'Yg==' })
    expectCode(() => validateInputData(request), 'input_data_count_mismatch')
  })

  test('matches ids as sets, reporting missing, extra and duplicate ids', () => {
    expect(matchInputData([{ id: 'a' }], [{ id: 'a' }])).toEqual({ missing: [], extra: [], duplicates: [] })
    expect(matchInputData([{ id: 'a' }], [{ id: 'a' }, { id: 'b' }])).toEqual({ missing: [], extra: ['b'], duplicates: [] })
    expect(matchInputData([{ id: 'a' }, { id: 'b' }], [{ id: 'a' }, { id: 'a' }])).toEqual({ missing: ['b'], extra: [], duplicates: ['a'] })
  })

  test('decodes standard base64 strictly', () => {
    expect(new TextDecoder().decode(decodeStrictBase64('aGVsbG8='))).toBe('hello')
    expect(decodeStrictBase64('')).toEqual(new Uint8Array())
    expectCode(() => decodeStrictBase64('aGVsbG8'), 'input_data_invalid_base64')
    expectCode(() => decodeStrictBase64('aGVsbG9='), 'input_data_invalid_base64')
    expectCode(() => decodeStrictBase64('!!!!'), 'input_data_invalid_base64')
    expectCode(() => decodeStrictBase64('aGVsbG8_'), 'input_data_invalid_base64')
    expectCode(() => decodeStrictBase64('aGVs bG8='), 'input_data_invalid_base64')
  })

  test('rejects a declared byte length that differs from the decoded bytes', () => {
    const request = requestWith([{ id: 'input:a', bytes: bytes('abc') }])
    request.request.inputs[0]!.bytes = 4
    expectCode(() => validateInputData(request), 'input_data_byte_length_mismatch')
  })

  test('rejects a declared digest that differs from the decoded bytes', () => {
    const request = requestWith([{ id: 'input:a', bytes: bytes('abc') }])
    request.request.inputs[0]!.digest = sha256Digest(bytes('other'))
    expectCode(() => validateInputData(request), 'input_data_digest_mismatch')
  })

  test('enforces the per-input cap at exactly 16 KiB', () => {
    const atCap = new Uint8Array(MVP_INPUT_LIMITS.maxInputBytes).fill(7)
    expect(validateInputData(requestWith([{ id: 'input:a', bytes: atCap }])).totalBytes).toBe(MVP_INPUT_LIMITS.maxInputBytes)
    const overCap = new Uint8Array(MVP_INPUT_LIMITS.maxInputBytes + 1).fill(7)
    expectCode(() => validateInputData(requestWith([{ id: 'input:a', bytes: overCap }])), 'input_data_too_large')
  })

  test('enforces the total cap at exactly 64 KiB', () => {
    const chunk = (): Uint8Array => new Uint8Array(MVP_INPUT_LIMITS.maxInputBytes).fill(7)
    const four = Array.from({ length: 4 }, (_, index) => ({ id: `input:${index}`, bytes: chunk() }))
    expect(validateInputData(requestWith(four)).totalBytes).toBe(MVP_INPUT_LIMITS.maxTotalInputBytes)

    const five = Array.from({ length: 5 }, (_, index) => ({ id: `input:${index}`, bytes: new Uint8Array(13 * 1024).fill(7) }))
    expectCode(() => validateInputData(requestWith(five)), 'input_data_total_too_large')
  })

  test('the count cap is 16 inputs', () => {
    const sixteen = Array.from({ length: 16 }, (_, index) => ({ id: `input:${index}`, bytes: bytes('x') }))
    expect(validateInputData(requestWith(sixteen)).entries).toHaveLength(16)
    const seventeen = Array.from({ length: 17 }, (_, index) => ({ id: `input:${index}`, bytes: bytes('x') }))
    expect(() => requestWith(seventeen)).toThrow()
  })
})
