/**
 * ExecutionRequest validation tests (E1a). Every fixture is deterministic and
 * offline; no provider, network, credential or lifecycle code is involved.
 */
import { describe, expect, test } from 'bun:test'
import {
  DEFAULT_LOG_BUDGET_BYTES,
  EXECUTION_REQUEST_BOUNDS,
  createPreflightFailedOutcome,
  isCanonicalAbsolutePosixPath,
  parseExecutionRequest,
  toPreflightError,
  validateExecutionRequest,
  type ExecutionRequestRejection,
  type ExecutionRequestValidationResult,
  type EgressPolicy,
  type PreflightErrorCode,
  type ValidatedExecutionRequest,
} from '../../src/experimental/index.ts'
import {
  DIGEST_A,
  FIXTURE_ROOT,
  clone,
  encodeJson,
  encodeText,
  fullRequest,
  minimalRequest,
  vectorBWireRequest,
} from './wire-fixtures.ts'

const MiB = 1024 * 1024

function expectOk(value: unknown): ValidatedExecutionRequest {
  const result = validateExecutionRequest(value)
  if (!result.ok) {
    throw new Error(`expected a valid request, got ${result.rejection.code}: ${result.rejection.issues.join('; ')}`)
  }
  return result.request
}

function expectRejected(value: unknown): ExecutionRequestRejection {
  const result: ExecutionRequestValidationResult = validateExecutionRequest(value)
  if (result.ok) throw new Error('expected a rejected request, got a validated one')
  return result.rejection
}

function expectRejectedCode(value: unknown, code: ExecutionRequestRejection['code']): ExecutionRequestRejection {
  const rejection = expectRejected(value)
  expect(rejection.code).toBe(code)
  return rejection
}

function input(index: number, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: `input:${index}`,
    path: `${FIXTURE_ROOT}/input-${index}.txt`,
    digest: DIGEST_A,
    bytes: 1,
    mediaType: 'text/plain',
    ...overrides,
  }
}

function requestWithInputs(count: number, overrides: (index: number) => Record<string, unknown> = () => ({})): Record<string, unknown> {
  const request = minimalRequest()
  request.inputs = Array.from({ length: count }, (_, index) => input(index, overrides(index)))
  return request
}

function requestWithLimits(overrides: Record<string, unknown>): Record<string, unknown> {
  const request = minimalRequest()
  request.limits = { ...(request.limits as Record<string, unknown>), ...overrides }
  return request
}

describe('ExecutionRequest: valid inputs', () => {
  test('accepts a minimal request and resolves the §5.1 log-budget defaults', () => {
    const request = expectOk(minimalRequest())
    expect(request.contractVersion).toBe('0.2')
    expect(request.executionId).toBe('exec-e1a')
    expect(request.limits.maxStdoutBytes).toBe(DEFAULT_LOG_BUDGET_BYTES)
    expect(request.limits.maxStderrBytes).toBe(DEFAULT_LOG_BUDGET_BYTES)
    expect(DEFAULT_LOG_BUDGET_BYTES).toBe(65_536)
  })

  test('accepts a request with every optional field present', () => {
    const request = expectOk(fullRequest())
    expect(request.cwd).toBe(FIXTURE_ROOT)
    expect(request.image).toBe('e2b/2x4')
    expect(request.environment).toHaveLength(3)
    expect(request.placement).toEqual({ slug: 'e2b/2x4', providers: ['e2b', 'sandcovery'], configurationDigest: DIGEST_A })
    expect(request.expectedOutput).toEqual({ paths: [`${FIXTURE_ROOT}/log.txt`, `${FIXTURE_ROOT}/out.txt`], schema: expect.stringMatching(/^sha256:/) })
    expect(request.limits.maxStdoutBytes).toBe(65_536)
  })

  test('§5.1 Vector B (wire-adapted) gets the defaulted log budgets', () => {
    const request = expectOk(vectorBWireRequest())
    expect(request.limits).toEqual({
      ttlSeconds: 60,
      commandTimeoutSeconds: 1,
      maxOutputBytes: 1024,
      maxStdoutBytes: 65_536,
      maxStderrBytes: 65_536,
    })
  })

  test('accepts the root path as a canonical absolute POSIX path', () => {
    expect(isCanonicalAbsolutePosixPath('/')).toBe(true)
    const request = minimalRequest()
    ;(request.inputs as Array<Record<string, unknown>>)[0]!.path = '/'
    request.cwd = '/'
    expect(expectOk(request).cwd).toBe('/')
  })
})

describe('ExecutionRequest: strict schema', () => {
  test('rejects unknown top-level fields, including requestDigest and ferVersion', () => {
    for (const field of ['requestDigest', 'ferVersion', 'extra']) {
      const request = minimalRequest()
      request[field] = 'x'
      const rejection = expectRejectedCode(request, 'unknown_field')
      expect(rejection.phase).toBe('strict-schema')
      expect(rejection.issues.join(' ')).toContain(field)
    }
  })

  test('rejects unknown fields inside every nested object', () => {
    const mutators: Array<(request: Record<string, any>) => void> = [
      request => { request.inputs[0].extra = 1 },
      request => { request.limits.extra = 1 },
      request => { request.egress.extra = 1 },
      request => { request.placement = { extra: 1 } },
      request => { request.expectedOutput = { extra: 1 } },
      request => { request.environment = [{ name: 'A', source: 'literal', value: 'x', extra: 1 }] },
    ]
    for (const mutate of mutators) {
      const request = fullRequest()
      mutate(request)
      expectRejectedCode(request, 'unknown_field')
    }
  })

  test('rejects explicit null for optional wire fields', () => {
    const mutators: Array<(request: Record<string, any>) => void> = [
      request => { request.cwd = null },
      request => { request.image = null },
      request => { request.environment = null },
      request => { request.placement = null },
      request => { request.expectedOutput = null },
      request => { request.placement = { configurationDigest: null } },
      request => { request.expectedOutput = { schema: null } },
      request => { request.limits.maxStdoutBytes = null },
      request => { request.limits.maxStderrBytes = null },
    ]
    for (const mutate of mutators) {
      const request = fullRequest()
      mutate(request)
      const rejection = expectRejectedCode(request, 'invalid_request')
      expect(rejection.issues.join(' ')).toContain('explicit null')
    }
  })

  test('rejects explicit null for required fields', () => {
    for (const field of ['contractVersion', 'executionId', 'taskId', 'policyVersion', 'inputs', 'command', 'limits', 'egress']) {
      const request = minimalRequest()
      request[field] = null
      expect(expectRejected(request).code).toBe('invalid_request')
    }
  })

  test('rejects a non-object document and wrong field types', () => {
    for (const value of [null, [], 'request', 1, true]) expectRejected(value)
    const request = minimalRequest()
    request.command = 7
    expectRejectedCode(request, 'invalid_request')
  })

  test('rejects the wrong contract version', () => {
    const request = minimalRequest()
    request.contractVersion = '0.1'
    expectRejectedCode(request, 'contract_version')

    const missing = minimalRequest()
    delete missing.contractVersion
    expectRejectedCode(missing, 'invalid_request')
  })

  test('rejects an invalid egress discriminant', () => {
    const request = minimalRequest()
    request.egress = { mode: 'sometimes' }
    expectRejectedCode(request, 'invalid_request')
  })
})

describe('ExecutionRequest: paths, identifiers and lengths', () => {
  test('rejects non-canonical or traversing paths everywhere a path is allowed', () => {
    const invalidPaths = [
      '',
      'relative/path',
      `${FIXTURE_ROOT}/../etc/passwd`,
      `${FIXTURE_ROOT}/./x`,
      `${FIXTURE_ROOT}//x`,
      `${FIXTURE_ROOT}/x/`,
      `${FIXTURE_ROOT}/x\u0000y`,
    ]
    for (const path of invalidPaths) {
      const request = minimalRequest()
      ;(request.inputs as Array<Record<string, unknown>>)[0]!.path = path
      expectRejectedCode(request, 'path_invariant')
    }

    const badCwd = minimalRequest()
    badCwd.cwd = 'tmp/fer'
    expectRejectedCode(badCwd, 'path_invariant')

    const badExpected = minimalRequest()
    badExpected.expectedOutput = { paths: [`${FIXTURE_ROOT}/../out.txt`] }
    expectRejectedCode(badExpected, 'path_invariant')
  })

  test('enforces input id length 1–256 code points', () => {
    for (const [id, ok] of [['', false], ['a', true], ['a'.repeat(256), true], ['a'.repeat(257), false]] as const) {
      const request = requestWithInputs(1, () => ({ id }))
      if (ok) expectOk(request)
      else expectRejectedCode(request, 'invalid_request')
    }
  })

  test('enforces command length 1–65,536 code points', () => {
    for (const [command, ok] of [['', false], ['a', true], ['a'.repeat(65_536), true], ['a'.repeat(65_537), false]] as const) {
      const request = minimalRequest()
      request.command = command
      if (ok) expectOk(request)
      else expectRejectedCode(request, 'invalid_request')
    }
  })

  test('requires non-empty top-level identifiers', () => {
    for (const field of ['executionId', 'taskId', 'policyVersion']) {
      const request = minimalRequest()
      request[field] = ''
      expectRejectedCode(request, 'invalid_request')
    }
  })
})

describe('ExecutionRequest: digests', () => {
  test('rejects invalid digest formats', () => {
    for (const digest of ['sha256:', `sha256:${'A'.repeat(64)}`, `sha256:${'a'.repeat(63)}`, `sha512:${'a'.repeat(64)}`, 'not-a-digest']) {
      const request = minimalRequest()
      ;(request.inputs as Array<Record<string, unknown>>)[0]!.digest = digest
      const rejection = expectRejectedCode(request, 'invalid_request')
      expect(rejection.issues.join(' ')).toContain('sha256:')
    }
    const placementDigest = fullRequest()
    ;(placementDigest.placement as Record<string, unknown>).configurationDigest = 'sha256:nope'
    expectRejected(placementDigest)

    const schemaDigest = fullRequest()
    ;(schemaDigest.expectedOutput as Record<string, unknown>).schema = 'nope'
    expectRejected(schemaDigest)
  })
})

describe('ExecutionRequest: duplicates and allowlist combinations', () => {
  test('rejects duplicate input ids and duplicate input paths', () => {
    const duplicateId = minimalRequest()
    duplicateId.inputs = [input(0), input(1, { id: 'input:0' })]
    expectRejectedCode(duplicateId, 'duplicate_input')

    const duplicatePath = minimalRequest()
    duplicatePath.inputs = [input(0), input(1, { path: `${FIXTURE_ROOT}/input-0.txt` })]
    expectRejectedCode(duplicatePath, 'duplicate_input')
  })

  test('rejects duplicate environment names by exact code-point equality', () => {
    const duplicate = fullRequest()
    duplicate.environment = [
      { name: 'MODE', source: 'literal', value: 'a' },
      { name: 'MODE', source: 'secret_ref', ref: 'secret://x' },
    ]
    expect(expectRejected(duplicate).code).toBe('invalid_request')

    // Case-sensitive: PATH and Path are distinct, not merged.
    const distinct = fullRequest()
    distinct.environment = [
      { name: 'PATH', source: 'literal', value: 'a' },
      { name: 'Path', source: 'literal', value: 'b' },
    ]
    expect(expectOk(distinct).environment).toHaveLength(2)
  })

  test('rejects duplicate placement providers and expected-output paths', () => {
    const providers = fullRequest()
    providers.placement = { providers: ['e2b', 'e2b'] }
    expect(expectRejected(providers).code).toBe('invalid_request')

    const paths = fullRequest()
    paths.expectedOutput = { paths: [`${FIXTURE_ROOT}/out.txt`, `${FIXTURE_ROOT}/out.txt`] }
    expect(expectRejected(paths).code).toBe('invalid_request')
  })

  test('rejects invalid allowlist combinations', () => {
    const cases: Array<[unknown, PreflightErrorCode | null]> = [
      [{ mode: 'allowlist', destinations: [] }, 'invalid_request'],
      [{ mode: 'allowlist', destinations: [''] }, 'invalid_request'],
      [{ mode: 'allowlist', destinations: ['a.example', 'a.example'] }, 'invalid_request'],
      [{ mode: 'allowlist', destinations: ['a.example'] }, null],
      [{ mode: 'allowlist' }, 'invalid_request'],
      [{ mode: 'allow_all', destinations: ['a.example'] }, 'unknown_field'],
    ]
    for (const [egress, expectedCode] of cases) {
      const request = minimalRequest()
      request.egress = egress
      if (expectedCode === null) {
        expect(expectOk(request).egress).toEqual(egress as EgressPolicy)
      } else {
        expect(expectRejected(request).code).toBe(expectedCode)
      }
    }
  })
})

describe('ExecutionRequest: limits and boundaries', () => {
  test('enforces every §4 limit range at its boundary', () => {
    const cases: Array<[string, number, boolean]> = [
      ['ttlSeconds', 59, false],
      ['ttlSeconds', 60, true],
      ['ttlSeconds', 86_400, true],
      ['ttlSeconds', 86_401, false],
      ['commandTimeoutSeconds', 0, false],
      ['commandTimeoutSeconds', 1, true],
      ['commandTimeoutSeconds', 86_400, true],
      ['commandTimeoutSeconds', 86_401, false],
      ['maxOutputBytes', 0, false],
      ['maxOutputBytes', 1, true],
      ['maxOutputBytes', 64 * MiB, true],
      ['maxOutputBytes', 64 * MiB + 1, false],
      ['maxStdoutBytes', 0, false],
      ['maxStdoutBytes', 1, true],
      ['maxStdoutBytes', 1 * MiB, true],
      ['maxStdoutBytes', 1 * MiB + 1, false],
      ['maxStderrBytes', 0, false],
      ['maxStderrBytes', 1, true],
      ['maxStderrBytes', 1 * MiB, true],
      ['maxStderrBytes', 1 * MiB + 1, false],
    ]
    for (const [key, value, ok] of cases) {
      const request = requestWithLimits({ [key]: value })
      if (ok) {
        expectOk(request)
      } else {
        expectRejectedCode(request, 'limit_invalid')
      }
    }
  })

  test('requires the three non-defaulted limit fields', () => {
    for (const key of ['ttlSeconds', 'commandTimeoutSeconds', 'maxOutputBytes']) {
      const request = minimalRequest()
      delete (request.limits as Record<string, unknown>)[key]
      expect(expectRejected(request).code).toBe('invalid_request')
    }
  })

  test('does not invent integer restrictions §4 does not state', () => {
    // §4 specifies ranges only for limits; it never says these are integers.
    const request = expectOk(requestWithLimits({ ttlSeconds: 60.5 }))
    expect(request.limits.ttlSeconds).toBe(60.5)
  })

  test('enforces input count, per-input bytes and total input bytes', () => {
    expectRejectedCode(requestWithInputs(0), 'limit_invalid')
    expectOk(requestWithInputs(16))
    expectRejectedCode(requestWithInputs(17), 'limit_invalid')

    const maxBytes = EXECUTION_REQUEST_BOUNDS.maxInputBytes
    expectOk(requestWithInputs(1, () => ({ bytes: maxBytes })))
    expectRejectedCode(requestWithInputs(1, () => ({ bytes: maxBytes + 1 })), 'limit_invalid')
    expectRejectedCode(requestWithInputs(1, () => ({ bytes: -1 })), 'limit_invalid')
    expectRejectedCode(requestWithInputs(1, () => ({ bytes: 1.5 })), 'limit_invalid')

    // 4 × 64 MiB = 256 MiB is the inclusive total; a fifth input exceeds it.
    expectOk(requestWithInputs(4, () => ({ bytes: maxBytes })))
    expectRejectedCode(requestWithInputs(5, () => ({ bytes: maxBytes })), 'limit_invalid')
  })

  test('enforces environment literal size in UTF-8 bytes', () => {
    const eightKiB = fullRequest()
    eightKiB.environment = [{ name: 'A', source: 'literal', value: 'a'.repeat(8 * 1024) }]
    expectOk(eightKiB)

    const tooLarge = fullRequest()
    tooLarge.environment = [{ name: 'A', source: 'literal', value: 'a'.repeat(8 * 1024 + 1) }]
    expectRejectedCode(tooLarge, 'limit_invalid')

    // 'é' is two UTF-8 bytes: 4096 of them are exactly 8 KiB, 4097 exceed it.
    const multibyteOk = fullRequest()
    multibyteOk.environment = [{ name: 'A', source: 'literal', value: 'é'.repeat(4096) }]
    expectOk(multibyteOk)

    const multibyteTooLarge = fullRequest()
    multibyteTooLarge.environment = [{ name: 'A', source: 'literal', value: 'é'.repeat(4097) }]
    expectRejectedCode(multibyteTooLarge, 'limit_invalid')
  })

  test('enforces placement-provider, slug and expected-path bounds', () => {
    const providers16 = fullRequest()
    providers16.placement = { providers: Array.from({ length: 16 }, (_, index) => `provider-${index}`) }
    expectOk(providers16)

    const providers17 = fullRequest()
    providers17.placement = { providers: Array.from({ length: 17 }, (_, index) => `provider-${index}`) }
    expectRejectedCode(providers17, 'limit_invalid')

    const slug64 = fullRequest()
    slug64.placement = { slug: 'a'.repeat(64) }
    expectOk(slug64)

    const slug65 = fullRequest()
    slug65.placement = { slug: 'a'.repeat(65) }
    expectRejectedCode(slug65, 'invalid_request')

    const paths16 = fullRequest()
    paths16.expectedOutput = { paths: Array.from({ length: 16 }, (_, index) => `${FIXTURE_ROOT}/out-${index}.txt`) }
    expectOk(paths16)

    const paths17 = fullRequest()
    paths17.expectedOutput = { paths: Array.from({ length: 17 }, (_, index) => `${FIXTURE_ROOT}/out-${index}.txt`) }
    expectRejectedCode(paths17, 'limit_invalid')
  })
})

describe('ExecutionRequest: environment refinements', () => {
  test('enforces the environment-name grammar', () => {
    for (const name of ['1BAD', 'BAD-NAME', 'BAD NAME', '']) {
      const request = fullRequest()
      request.environment = [{ name, source: 'literal', value: 'x' }]
      expectRejectedCode(request, 'invalid_request')
    }
  })

  test('rejects an empty secret reference', () => {
    const request = fullRequest()
    request.environment = [{ name: 'TOKEN', source: 'secret_ref', ref: '' }]
    expectRejectedCode(request, 'invalid_request')
  })
})

describe('ExecutionRequest: byte ingress and preflight construction', () => {
  test('parses valid request bytes deterministically', () => {
    const bytes = encodeJson(fullRequest())
    const first = parseExecutionRequest(bytes)
    const second = parseExecutionRequest(bytes)
    expect(first.ok).toBe(true)
    expect(first).toEqual(second)
  })

  test('rejects malformed UTF-8/JSON before request validation', () => {
    const malformedUtf8 = parseExecutionRequest(Uint8Array.from([0x7b, 0xff, 0x7d]))
    expect(malformedUtf8.ok).toBe(false)
    if (malformedUtf8.ok || malformedUtf8.stage !== 'json') throw new Error('unreachable')
    expect('request' in malformedUtf8).toBe(false)

    const malformedJson = parseExecutionRequest(encodeText('{"contractVersion":'))
    expect(malformedJson.ok).toBe(false)
    if (malformedJson.ok || malformedJson.stage !== 'json') throw new Error('unreachable')
    expect(malformedJson.problem.code).toBe('invalid-json')
  })

  test('enforces the ingress size cap', () => {
    const bytes = encodeJson(minimalRequest())
    const result = parseExecutionRequest(bytes, { maxBytes: bytes.byteLength - 1 })
    expect(result.ok).toBe(false)
    if (result.ok || result.stage !== 'json') throw new Error('unreachable')
    expect(result.problem.code).toBe('input-too-large')
  })

  test('rejects an invalid request at the request stage without returning a request', () => {
    const request = minimalRequest()
    ;(request.inputs as Array<Record<string, unknown>>)[0]!.path = `${FIXTURE_ROOT}/../etc/passwd`
    const result = parseExecutionRequest(encodeJson(request))
    expect(result.ok).toBe(false)
    if (result.ok || result.stage !== 'request') throw new Error('unreachable')
    expect('request' in result).toBe(false)
    expect(result.rejection.code).toBe('path_invariant')
  })

  test('constructs the §3 PreflightError and pure PreflightFailedOutcome', () => {
    const request = minimalRequest()
    ;(request.inputs as Array<Record<string, unknown>>)[0]!.path = 'relative'
    const result = parseExecutionRequest(encodeJson(request))
    if (result.ok) throw new Error('expected rejection')
    const error = toPreflightError(result)
    expect(error.code).toBe('path_invariant')
    expect(error.executionId).toBe('exec-e1a')
    expect(error.issues.length).toBeGreaterThan(0)

    const outcome = createPreflightFailedOutcome(error, '2026-12-23T00:00:00Z')
    expect(outcome).toEqual({
      kind: 'preflight_failed',
      contractVersion: '0.2',
      error,
      cleanup: { cleanup: 'not_attempted', evidence: { kind: 'preflight_validation', detail: error.detail } },
      occurredAt: '2026-12-23T00:00:00Z',
    })
  })

  test('maps a JSON-stage failure to invalid_request', () => {
    const result = parseExecutionRequest(encodeText('{"a":1,"a":2}'))
    if (result.ok) throw new Error('expected rejection')
    const error = toPreflightError(result)
    expect(error.code).toBe('invalid_request')
    expect(error.issues[0]).toContain('duplicate-key')
  })

  test('is deterministic across equivalent valid encodings', () => {
    const request = fullRequest()
    const compact = parseExecutionRequest(encodeText(JSON.stringify(request)))
    const pretty = parseExecutionRequest(encodeText(JSON.stringify(request, null, 2)))

    const reordered: Record<string, unknown> = {}
    for (const key of Object.keys(request).reverse()) reordered[key] = request[key]
    const permutedKeys = parseExecutionRequest(encodeJson(reordered))

    expect(compact).toEqual(pretty)
    expect(compact).toEqual(permutedKeys)

    // Array order is preserved on the wire (canonicalization is out of scope),
    // but reordered unique inputs still validate.
    const reversedInputs = clone(request)
    ;(reversedInputs.inputs as unknown[]).reverse()
    expect(parseExecutionRequest(encodeJson(reversedInputs)).ok).toBe(true)
  })
})
