/**
 * ExecutionReceipt structural ingress tests (E1b A-only slice).
 *
 * Every case is deterministic and offline: no provider, network, credential,
 * lifecycle, evaluator or report code is involved. The suite asserts the
 * authorized A-only behavior, the B-1/B-2/B-3 owner-decision boundaries, and
 * that A does not overreach into B/C predicates.
 */
import { describe, expect, test } from 'bun:test'
import {
  EVIDENCE_KINDS,
  MAX_EXECUTION_RECEIPT_BYTES,
  parseExecutionReceipt,
  validateExecutionReceipt,
  type ExecutionReceipt,
  type ExecutionReceiptIngressResult,
  type ExecutionReceiptLegacyRoute,
  type ExecutionReceiptRejection,
  type ExecutionReceiptValidationResult,
  type ReceiptProblemCode,
  type StrictJsonProblemCode,
} from '../../src/experimental/index.ts'
import { encodeJson, encodeText } from './wire-fixtures.ts'
import {
  EVIDENCE_KIND_LIST,
  LEGAL_EVIDENCE_BY_CLEANUP,
  OTHER_DIGEST,
  RECEIPT_DIGEST,
  REGISTRY_REF,
  SUBJECT_LOOKUP,
  SUBJECT_PROVIDER,
  cleanupOf,
  clone,
  evidenceOfKind,
  fullReceipt,
  minimalReceipt,
  outputLimits,
  streamEvidence,
  type EvidenceKindFixture,
} from './receipt-fixtures.ts'

const MAX_SAFE = Number.MAX_SAFE_INTEGER

function describeProblems(rejection: ExecutionReceiptRejection): string {
  return rejection.problems.map(problem => `${problem.path} ${problem.code}: ${problem.detail}`).join('; ')
}

function expectAccepted(value: unknown): ExecutionReceipt {
  const result: ExecutionReceiptValidationResult = validateExecutionReceipt(value)
  if (!result.ok) {
    if (result.disposition === 'legacy') throw new Error('expected a validated receipt, got the legacy route')
    throw new Error(`expected a valid receipt, got ${result.rejection.detail}: ${describeProblems(result.rejection)}`)
  }
  return result.receipt
}

function expectRejected(value: unknown): ExecutionReceiptRejection {
  const result: ExecutionReceiptValidationResult = validateExecutionReceipt(value)
  if (result.ok) throw new Error('expected a rejected receipt, got a validated one')
  if (result.disposition === 'legacy') throw new Error('expected a rejected receipt, got the legacy route')
  return result.rejection
}

function expectRejectedCode(value: unknown, code: ReceiptProblemCode): ExecutionReceiptRejection {
  const rejection = expectRejected(value)
  expect(rejection.problems.map(problem => problem.code)).toContain(code)
  return rejection
}

function expectLegacy(value: unknown): ExecutionReceiptLegacyRoute {
  const result: ExecutionReceiptValidationResult = validateExecutionReceipt(value)
  if (result.ok || result.disposition !== 'legacy') throw new Error('expected the v0.1 legacy route')
  return result
}

/** §10.1 step 1: a structural rejection carries no report, verdict or receipt. */
function expectNoEvaluatorReport(result: unknown): void {
  expect(result).not.toHaveProperty('report')
  expect(result).not.toHaveProperty('verdict')
  expect(result).not.toHaveProperty('checks')
  expect(result).not.toHaveProperty('cleanupVerdict')
  expect(result).not.toHaveProperty('receipt')
}

function receiptWith(overrides: Record<string, unknown>): Record<string, unknown> {
  return { ...minimalReceipt(), ...overrides }
}

function receiptWithStream(stream: 'stdout' | 'stderr', overrides: Record<string, unknown>): Record<string, unknown> {
  const receipt = minimalReceipt()
  const limits = outputLimits()
  limits[stream] = streamEvidence(overrides)
  receipt.outputLimits = limits
  return receipt
}

function receiptWithOutputLimitField(field: string, value: unknown): Record<string, unknown> {
  const receipt = minimalReceipt()
  const limits = outputLimits()
  limits[field] = value
  receipt.outputLimits = limits
  return receipt
}

// ---------------------------------------------------------------------------
// Positive cases
// ---------------------------------------------------------------------------

describe('ExecutionReceipt: structurally valid receipts', () => {
  test('accepts a minimal receipt', () => {
    const receipt = expectAccepted(minimalReceipt())
    expect(receipt.contractVersion).toBe('0.2')
    expect(receipt.providerExecutionId).toBe('provider-exec-1')
  })

  test('accepts a receipt with every optional field present', () => {
    const receipt = expectAccepted(fullReceipt())
    expect(receipt.startedAt).toBe('2026-01-01T00:00:00Z')
    expect(receipt.attempts?.length).toBe(2)
    expect(receipt.cost?.estimatedMicroUsd).toBe(10)
    expect(receipt.cleanup.providerStatus?.state).toBe('completed')
  })

  test('accepts each egress mode', () => {
    for (const egress of [
      { mode: 'deny_all' },
      { mode: 'allow_all' },
      { mode: 'allowlist', destinations: ['a.example', 'b.example'] },
      { mode: 'allowlist', destinations: [] },
    ]) {
      expectAccepted(receiptWith({ egress }))
    }
  })

  test('accepts each stream completeness kind and providerTotalBytes absent or present', () => {
    const kinds = [
      { kind: 'provider_reported', value: 'complete', providerEvidenceId: 'e', providerEvidenceDigest: OTHER_DIGEST },
      { kind: 'provider_reported', value: 'truncated', providerEvidenceId: 'e', providerEvidenceDigest: OTHER_DIGEST },
      { kind: 'adapter_enforced', value: 'truncated', reason: 'adapter_budget', limitBytes: 1 },
      { kind: 'unknown', reason: 'no_provider_length' },
      { kind: 'unknown', reason: 'no_provider_statement' },
      { kind: 'unknown', reason: 'unverifiable' },
    ]
    for (const completeness of kinds) {
      expectAccepted(receiptWithStream('stdout', { completeness }))
    }
    expectAccepted(receiptWithStream('stdout', { providerTotalBytes: 3 }))
    expectAccepted(receiptWithStream('stdout', { providerTotalBytes: 0 }))
    expectAccepted(receiptWithStream('stdout', { providerTotalBytes: MAX_SAFE }))
  })

  test('accepts all 10 receipt-legal cleanup/evidence pairs', () => {
    const families = ['confirmed', 'unknown', 'failed'] as const
    let accepted = 0
    for (const cleanup of families) {
      for (const kind of LEGAL_EVIDENCE_BY_CLEANUP[cleanup]) {
        const receipt = expectAccepted(receiptWith({ cleanup: cleanupOf(kind, cleanup) }))
        expect(receipt.cleanup.cleanup).toBe(cleanup)
        expect(receipt.cleanup.evidence.kind).toBe(kind)
        accepted++
      }
    }
    expect(accepted).toBe(10)
  })

  test('never descends into opaque attempts elements', () => {
    const receipt = receiptWith({
      attempts: [
        { anything: { nested: [null, true, 1.5, 'x'] } },
        [1, 2, 3],
        'opaque',
        null,
      ],
    })
    expectAccepted(receipt)
  })

  test('parseExecutionReceipt over strict bytes equals validateExecutionReceipt of the parsed value', () => {
    const document = fullReceipt()
    const parsed: ExecutionReceiptIngressResult = parseExecutionReceipt(encodeJson(document))
    if (!parsed.ok) throw new Error(`expected parsed receipt, got ${parsed.disposition}`)
    const validated = expectAccepted(document)
    expect(parsed.receipt).toEqual(validated)
  })

  test('does not mutate the input and is deterministic', () => {
    const document = fullReceipt()
    const before = clone(document)
    const first = validateExecutionReceipt(document)
    const second = validateExecutionReceipt(document)
    expect(document).toEqual(before)
    expect(first).toEqual(second)
  })
})

// ---------------------------------------------------------------------------
// B-2: contractVersion
// ---------------------------------------------------------------------------

describe('B-2 contractVersion', () => {
  test('rejects a missing contractVersion', () => {
    const receipt = minimalReceipt()
    delete receipt.contractVersion
    expectRejectedCode(receipt, 'missing-field')
  })

  test('rejects explicit null and every wrong JSON type', () => {
    for (const version of [null, 2, 0.2, true, {}, []]) {
      const rejection = expectRejected(receiptWith({ contractVersion: version }))
      expect(rejection.problems.map(problem => problem.code)).toContain(
        version === null ? 'null-not-allowed' : 'type-mismatch',
      )
    }
  })

  test('accepts 0.2, and accepts other well-formed strings without implementing contract/1', () => {
    for (const version of ['0.2', '0.3', '0.2.1', '']) {
      const receipt = expectAccepted(receiptWith({ contractVersion: version }))
      expect(receipt.contractVersion).toBe(version)
    }
  })

  test('routes 0.1 to the legacy path instead of validating it as v0.2', () => {
    const route = expectLegacy({ contractVersion: '0.1' })
    expect(route.contractVersion).toBe('0.1')
    expectNoEvaluatorReport(route)

    // The legacy path owns the rest of the document: E1b does not validate it.
    expectLegacy({ contractVersion: '0.1', anything: 'legacy-shaped' })

    const parsed = parseExecutionReceipt(encodeText('{"contractVersion":"0.1"}'))
    expect(parsed.ok).toBe(false)
    if (parsed.ok || parsed.disposition !== 'legacy') throw new Error('expected parseExecutionReceipt to route 0.1 to legacy')
    expect(parsed.contractVersion).toBe('0.1')
  })

  test('a structural rejection produces no evaluator report', () => {
    const rejection = expectRejected(receiptWith({ contractVersion: null }))
    expectNoEvaluatorReport(rejection)
  })
})

// ---------------------------------------------------------------------------
// B-1: providerExecutionId
// ---------------------------------------------------------------------------

describe('B-1 providerExecutionId', () => {
  test('rejects a missing, null, non-string or empty providerExecutionId', () => {
    const missing = minimalReceipt()
    delete missing.providerExecutionId
    expectRejectedCode(missing, 'missing-field')
    expectRejectedCode(receiptWith({ providerExecutionId: null }), 'null-not-allowed')
    expectRejectedCode(receiptWith({ providerExecutionId: 7 }), 'type-mismatch')
    const empty = expectRejectedCode(receiptWith({ providerExecutionId: '' }), 'provider-execution-id-empty')
    expect(empty.problems[0]?.path).toBe('$.providerExecutionId')
  })

  test('does not extend non-emptiness to actualPlacement.provider or slug (B boundary)', () => {
    expectAccepted(receiptWith({
      actualPlacement: { provider: '', slug: '', providerApiVersion: '2026-01-01' },
    }))
  })
})

// ---------------------------------------------------------------------------
// B-3: numeric fields
// ---------------------------------------------------------------------------

describe('B-3 numeric fields', () => {
  const b3Fields = ['retainedBytes', 'observedBytes', 'providerTotalBytes'] as const

  for (const stream of ['stdout', 'stderr'] as const) {
    for (const field of b3Fields) {
      test(`${stream}.${field}: rejects null, non-numbers, negative, fractional and unsafe integers`, () => {
        expectRejectedCode(receiptWithStream(stream, { [field]: null }), 'null-not-allowed')
        for (const value of ['3', true, {}, []]) {
          expectRejectedCode(receiptWithStream(stream, { [field]: value }), 'type-mismatch')
        }
        for (const value of [-1, 1.5, MAX_SAFE + 1, 1e20]) {
          expectRejectedCode(receiptWithStream(stream, { [field]: value }), 'numeric-domain')
        }
      })

      test(`${stream}.${field}: accepts 0 and the safe-integer boundary`, () => {
        expectAccepted(receiptWithStream(stream, { [field]: 0 }))
        expectAccepted(receiptWithStream(stream, { [field]: MAX_SAFE }))
      })
    }
  }

  test('does not extend the B-3 domain to max*Bytes fields', () => {
    for (const field of ['maxOutputBytes', 'artifactBytes', 'maxStdoutBytes', 'maxStderrBytes']) {
      expectRejectedCode(receiptWithOutputLimitField(field, null), 'null-not-allowed')
      expectRejectedCode(receiptWithOutputLimitField(field, '1'), 'type-mismatch')
      // No stated integer/safe domain: finite numbers are accepted at A.
      for (const value of [-1, 1.5, MAX_SAFE + 1]) {
        expectAccepted(receiptWithOutputLimitField(field, value))
      }
    }
  })

  test('does not extend the B-3 domain to adapter_enforced.limitBytes', () => {
    const completeness = (limitBytes: unknown) => ({ kind: 'adapter_enforced', value: 'truncated', reason: 'adapter_budget', limitBytes })
    expectRejectedCode(receiptWithStream('stdout', { completeness: completeness(null) }), 'null-not-allowed')
    for (const value of [-1, 1.5, MAX_SAFE + 1]) {
      expectAccepted(receiptWithStream('stdout', { completeness: completeness(value) }))
    }
  })

  test('leaves B range/consistency relations to the evaluator', () => {
    expectAccepted(receiptWithStream('stdout', { retainedBytes: 3, observedBytes: 5, providerTotalBytes: 1 }))
    expectAccepted(receiptWithStream('stdout', { retainedBytes: MAX_SAFE, observedBytes: 0 }))
    const receipt = minimalReceipt()
    const limits = outputLimits()
    limits.maxStdoutBytes = 1
    limits.stdout = streamEvidence({ retainedBytes: 100, observedBytes: 100 })
    receipt.outputLimits = limits
    expectAccepted(receipt)
  })
})

// ---------------------------------------------------------------------------
// Cleanup legality matrix
// ---------------------------------------------------------------------------

describe('cleanup branch/evidence legality', () => {
  const cleanupValues = ['confirmed', 'unknown', 'failed', 'not_attempted'] as const

  test('enumerates the full 48-cell matrix: 10 accepted, 38 rejected', () => {
    let accepted = 0
    let rejected = 0
    let notAttempted = 0
    let mismatched = 0

    for (const cleanup of cleanupValues) {
      for (const kind of EVIDENCE_KIND_LIST) {
        const receipt = receiptWith({ cleanup: cleanupOf(kind, cleanup) })
        const family = kind === 'teardown_failed'
          ? 'failed'
          : kind === 'preflight_validation' || kind === 'not_created'
            ? 'not_attempted'
            : (LEGAL_EVIDENCE_BY_CLEANUP.confirmed as readonly string[]).includes(kind)
              ? 'confirmed'
              : 'unknown'
        const legal = cleanup !== 'not_attempted' && family === cleanup

        if (legal) {
          expectAccepted(receipt)
          accepted++
          continue
        }

        rejected++
        const codes = expectRejected(receipt).problems.map(problem => problem.code)
        if (cleanup === 'not_attempted') {
          expect(codes).toContain('cleanup-not-attempted')
          notAttempted++
        }
        if (family !== cleanup) {
          expect(codes).toContain('cleanup-evidence-mismatch')
          mismatched++
        }
      }
    }

    expect({ accepted, rejected, notAttempted, mismatched }).toEqual({
      accepted: 10,
      rejected: 38,
      notAttempted: 12,
      mismatched: 36,
    })
  })

  test('rejects an unknown cleanup value and an unknown evidence kind', () => {
    expectRejectedCode(receiptWith({ cleanup: { ...cleanupOf('teardown_failed'), cleanup: 'maybe' } }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({ cleanup: { cleanup: 'confirmed', evidence: { kind: 'not_a_kind' } } }), 'invalid-discriminant')
  })

  test('a cleanup rejection produces no evaluator report', () => {
    const rejection = expectRejectedCode(receiptWith({ cleanup: cleanupOf('preflight_validation', 'not_attempted') }), 'cleanup-not-attempted')
    expect(rejection.phase).toBe('cleanup-legality')
    expectNoEvaluatorReport(rejection)
  })
})

// ---------------------------------------------------------------------------
// Evidence shape
// ---------------------------------------------------------------------------

describe('cleanup evidence shape', () => {
  const missingFieldCases: Array<[EvidenceKindFixture, string]> = [
    ['provider_confirmed_destruction', 'bindingDigest'],
    ['provider_confirmed_absent', 'registryRef'],
    ['documented_synchronous_deletion', 'responseDigest'],
    ['documented_absent', 'subject'],
    ['observed_absent_after_termination', 'observations'],
    ['ambiguous_404', 'operation'],
    ['insufficient_absence', 'detail'],
    ['teardown_unknown', 'observedAt'],
    ['ownership_unverified', 'subject'],
    ['teardown_failed', 'providerExecutionId'],
    ['preflight_validation', 'detail'],
    ['not_created', 'reason'],
  ]

  test('rejects a missing required field for every evidence kind', () => {
    for (const [kind, field] of missingFieldCases) {
      const evidence = evidenceOfKind(kind)
      delete evidence[field]
      const receipt = receiptWith({ cleanup: { cleanup: kind === 'teardown_failed' ? 'failed' : kind === 'preflight_validation' || kind === 'not_created' ? 'not_attempted' : 'confirmed', evidence } })
      const rejection = expectRejected(receipt)
      expect(rejection.problems.some(problem => problem.path === `$.cleanup.evidence.${field}`)).toBe(true)
    }
  })

  test('rejects an extra field on an evidence variant and on the cleanup branch', () => {
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'failed', evidence: { ...evidenceOfKind('teardown_failed'), extra: 1 } },
    }), 'unknown-field')
    expectRejectedCode(receiptWith({
      cleanup: { ...cleanupOf('teardown_failed'), reason: 'not-a-branch-field' },
    }), 'unknown-field')
  })

  test('rejects unknown enum values and wrong field types', () => {
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'unknown', evidence: { ...evidenceOfKind('ambiguous_404'), operation: 'delete2' } },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'not_attempted', evidence: { ...evidenceOfKind('not_created'), reason: 'something-else' } },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('provider_confirmed_absent'), policyDigest: 'not-a-digest' } },
    }), 'digest-invalid')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'unknown', evidence: { ...evidenceOfKind('teardown_unknown'), providerExecutionId: null } },
    }), 'null-not-allowed')
  })

  test('rejects malformed observations', () => {
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('observed_absent_after_termination'), observations: {} } },
    }), 'type-mismatch')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('observed_absent_after_termination'), observations: [{ observedAt: '2026-01-01T00:00:01Z' }] } },
    }), 'missing-field')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('observed_absent_after_termination'), observations: [{ observedAt: '2026-01-01T00:00:01Z', responseDigest: 'sha256:ABC' }] } },
    }), 'digest-invalid')
  })

  test('rejects malformed subjects and registry references', () => {
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'unknown', evidence: { ...evidenceOfKind('insufficient_absence'), subject: { kind: 'mystery', id: 'x' } } },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'unknown', evidence: { ...evidenceOfKind('insufficient_absence'), subject: { kind: 'provider_resource' } } },
    }), 'missing-field')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'unknown', evidence: { ...evidenceOfKind('insufficient_absence'), subject: { ...SUBJECT_PROVIDER, extra: true } } },
    }), 'unknown-field')
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('provider_confirmed_absent'), registryRef: { ...REGISTRY_REF, entryType: 'not-a-type' } } },
    }), 'invalid-discriminant')
    const missingDigest = { ...REGISTRY_REF } as Record<string, unknown>
    delete missingDigest.entryDigest
    expectRejectedCode(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('provider_confirmed_absent'), registryRef: missingDigest } },
    }), 'missing-field')
  })

  test('accepts a confirmed absence whose subject is execution_lookup (B boundary)', () => {
    expectAccepted(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('provider_confirmed_absent'), subject: SUBJECT_LOOKUP } },
    }))
  })

  test('accepts a non-absence_policy registry entryType (N-6 remains unresolved)', () => {
    expectAccepted(receiptWith({
      cleanup: { cleanup: 'confirmed', evidence: { ...evidenceOfKind('provider_confirmed_absent'), registryRef: { ...REGISTRY_REF, entryType: 'policy_status' } } },
    }))
  })
})

// ---------------------------------------------------------------------------
// Remaining structural checks
// ---------------------------------------------------------------------------

describe('ExecutionReceipt: remaining structural checks', () => {
  const requiredTopLevel = [
    'contractVersion', 'ferVersion', 'requestDigest', 'executionId', 'taskId', 'policyVersion',
    'status', 'actualPlacement', 'providerExecutionId', 'capabilityDigest', 'createdAt',
    'egress', 'inputDigests', 'outputs', 'outputLimits', 'cleanup', 'producerClaims', 'limitations',
  ]

  test('rejects a non-object receipt', () => {
    for (const value of [null, [], 'receipt', 1, true]) {
      expectRejectedCode(value, 'receipt-not-object')
    }
  })

  test('rejects every missing required top-level field', () => {
    for (const field of requiredTopLevel) {
      const receipt = minimalReceipt()
      delete receipt[field]
      expectRejectedCode(receipt, 'missing-field')
    }
  })

  test('rejects unknown top-level fields', () => {
    expectRejectedCode(receiptWith({ unexpected: true }), 'unknown-field')
    expectRejectedCode(receiptWith({ ferReceiptVersion: '0.2' }), 'unknown-field')
  })

  test('rejects explicit null for optional top-level fields', () => {
    for (const field of ['startedAt', 'endedAt', 'endReason', 'exitCode', 'durationMs', 'cost', 'attempts']) {
      expectRejectedCode(receiptWith({ [field]: null }), 'null-not-allowed')
    }
  })

  test('rejects unknown status and enforcement discriminants', () => {
    expectRejectedCode(receiptWith({ status: 'running' }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({ outputLimits: outputLimits({ enforcement: 'nobody' }) }), 'invalid-discriminant')
    expectRejectedCode(receiptWithStream('stdout', { completeness: { kind: 'probably' } }), 'invalid-discriminant')
  })

  test('rejects malformed actualPlacement', () => {
    expectRejectedCode(receiptWith({ actualPlacement: null }), 'null-not-allowed')
    expectRejectedCode(receiptWith({ actualPlacement: { provider: 'p', slug: 's' } }), 'missing-field')
    expectRejectedCode(receiptWith({ actualPlacement: { provider: 'p', slug: 's', providerApiVersion: 'v', extra: 1 } }), 'unknown-field')
    expectRejectedCode(receiptWith({ actualPlacement: { provider: 'p', slug: 's', providerApiVersion: 'v', configurationDigest: 'nope' } }), 'digest-invalid')
  })

  test('rejects invalid digests wherever a Digest is declared', () => {
    for (const bad of ['sha256:ABC', `sha256:${'a'.repeat(63)}`, `sha256:${'a'.repeat(65)}`, 'a'.repeat(64), 7, null]) {
      expectRejected(receiptWith({ requestDigest: bad }))
      expectRejected(receiptWith({ capabilityDigest: bad }))
      expectRejected(receiptWith({ outputs: [{ id: 'o', path: '/srv/fer/o', digest: bad, bytes: 1, mediaType: 'text/plain' }] }))
      expectRejected(receiptWith({ inputDigests: { 'input:a': bad } }))
    }
  })

  test('rejects duplicate allowlist destinations at ingress', () => {
    const rejection = expectRejectedCode(receiptWith({ egress: { mode: 'allowlist', destinations: ['a.example', 'a.example'] } }), 'duplicate-allowlist-destination')
    expect(rejection.problems[0]?.path).toBe('$.egress.destinations[1]')
  })

  test('rejects malformed inputDigests and outputs', () => {
    expectRejectedCode(receiptWith({ inputDigests: [] }), 'type-mismatch')
    expectRejectedCode(receiptWith({ inputDigests: { 'input:a': 'nope' } }), 'digest-invalid')
    expectRejectedCode(receiptWith({ outputs: {} }), 'type-mismatch')
    expectRejectedCode(receiptWith({ outputs: [null] }), 'null-not-allowed')
    expectRejectedCode(receiptWith({ outputs: [{ id: 'o', path: '/srv/fer/o', digest: RECEIPT_DIGEST, bytes: 1 }] }), 'missing-field')
    expectRejectedCode(receiptWith({ outputs: [{ id: 'o', path: '/srv/fer/o', digest: RECEIPT_DIGEST, bytes: 1, mediaType: 'text/plain', extra: 1 }] }), 'unknown-field')
  })

  test('accepts duplicate output ids and non-canonical paths (B boundary)', () => {
    expectAccepted(receiptWith({
      outputs: [
        { id: 'same', path: 'relative/path', digest: RECEIPT_DIGEST, bytes: -1, mediaType: '' },
        { id: 'same', path: 'relative/path', digest: RECEIPT_DIGEST, bytes: 1.5, mediaType: '' },
      ],
    }))
  })

  test('rejects attempts that are not an array', () => {
    for (const attempts of [{}, 'attempts', 1, true, null]) {
      expectRejected(receiptWith({ attempts }))
    }
  })

  test('rejects malformed producerClaims', () => {
    expectRejectedCode(receiptWith({ producerClaims: { checkerId: 'c', checkerVersion: '1', claims: [] } }), 'type-mismatch')
    expectRejectedCode(receiptWith({ producerClaims: { checkerId: 'c', checkerVersion: '1', claims: [{ checkId: 'fer.claim.exit-code', outcome: 'PASS' }] } }), 'type-mismatch')
    expectRejectedCode(receiptWith({
      producerClaims: {
        checkerId: 'c',
        checkerVersion: '1',
        claims: [
          { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
          { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
          { checkId: 'fer.claim.egress-policy', outcome: 'PASS' },
        ],
      },
    }), 'type-mismatch')
    expectRejectedCode(receiptWith({
      producerClaims: {
        checkerId: 'c',
        checkerVersion: '1',
        claims: [
          { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
          { checkId: 'fer.claim.unknown', outcome: 'PASS' },
        ],
      },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      producerClaims: {
        checkerId: 'c',
        checkerVersion: '1',
        claims: [
          { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
          { checkId: 'fer.claim.egress-policy', outcome: 'MAYBE' },
        ],
      },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      producerClaims: {
        checkerId: 'c',
        checkerVersion: '1',
        claims: [
          { checkId: 'fer.claim.exit-code', outcome: 'PASS', extra: 1 },
          { checkId: 'fer.claim.egress-policy', outcome: 'PASS' },
        ],
      },
    }), 'unknown-field')
  })

  test('rejects malformed limitations', () => {
    expectRejectedCode(receiptWith({ limitations: {} }), 'type-mismatch')
    expectRejectedCode(receiptWith({ limitations: [null] }), 'null-not-allowed')
    expectRejectedCode(receiptWith({ limitations: [{ detail: 'no code' }] }), 'missing-field')
    expectRejectedCode(receiptWith({ limitations: [{ code: 'fer.integrity.x', extra: 1 }] }), 'unknown-field')
  })

  test('rejects malformed providerStatus and cost', () => {
    expectRejectedCode(receiptWith({
      cleanup: { ...cleanupOf('teardown_failed'), providerStatus: { state: 'sleeping' } },
    }), 'invalid-discriminant')
    expectRejectedCode(receiptWith({
      cleanup: { ...cleanupOf('teardown_failed'), providerStatus: { state: 'running', attempts: {} } },
    }), 'type-mismatch')
    expectRejectedCode(receiptWith({
      cleanup: { ...cleanupOf('teardown_failed'), providerStatus: { state: 'running', cost: { hourlyMicroUsd: 1 } } },
    }), 'missing-field')
    expectRejectedCode(receiptWith({ cost: { estimatedMicroUsd: 'ten' } }), 'type-mismatch')
  })

  test('rejects a receipt whose cleanup is missing evidence', () => {
    expectRejectedCode(receiptWith({ cleanup: { cleanup: 'confirmed' } }), 'missing-field')
    expectRejectedCode(receiptWith({ cleanup: { evidence: evidenceOfKind('teardown_failed') } }), 'missing-field')
  })
})

// ---------------------------------------------------------------------------
// Byte ingress
// ---------------------------------------------------------------------------

describe('parseExecutionReceipt byte ingress', () => {
  function expectJsonFailure(bytes: Uint8Array, code: StrictJsonProblemCode): void {
    const result = parseExecutionReceipt(bytes)
    expect(result.ok).toBe(false)
    if (result.ok || result.disposition !== 'json') throw new Error('expected a JSON-stage failure')
    expect(result.problem.code).toBe(code)
  }

  test('rejects malformed JSON, duplicate keys, non-finite numbers and invalid UTF-8', () => {
    expectJsonFailure(encodeText('{"contractVersion":'), 'invalid-json')
    expectJsonFailure(encodeText('{"a":1,"a":2}'), 'duplicate-key')
    expectJsonFailure(encodeText('{"n":1e400}'), 'non-finite-number')
    expectJsonFailure(Uint8Array.from([0x7b, 0x22, 0x61, 0x22, 0x3a, 0xff, 0x7d]), 'invalid-utf8')
  })

  test('rejects a structurally invalid receipt at the receipt stage', () => {
    const result = parseExecutionReceipt(encodeJson(receiptWith({ providerExecutionId: '' })))
    expect(result.ok).toBe(false)
    if (result.ok || result.disposition !== 'rejected') throw new Error('expected a receipt-stage rejection')
    expect(result.rejection.problems.map(problem => problem.code)).toContain('provider-execution-id-empty')
    expectNoEvaluatorReport(result.rejection)
  })

  test('enforces the explicit byte cap before parsing', () => {
    const document = encodeJson(minimalReceipt())
    const result = parseExecutionReceipt(document, { maxBytes: document.byteLength - 1 })
    expect(result.ok).toBe(false)
    if (result.ok || result.disposition !== 'json') throw new Error('expected a JSON-stage failure')
    expect(result.problem.code).toBe('input-too-large')
    expect(MAX_EXECUTION_RECEIPT_BYTES).toBeGreaterThan(document.byteLength)
  })
})

// ---------------------------------------------------------------------------
// Inventory sanity
// ---------------------------------------------------------------------------

describe('receipt evidence inventory', () => {
  test('the source inventory holds the 12 §8.1 evidence kinds', () => {
    expect([...EVIDENCE_KINDS].sort()).toEqual([...EVIDENCE_KIND_LIST].sort())
  })
})
