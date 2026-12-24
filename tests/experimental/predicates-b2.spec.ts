import { describe, expect, test } from 'bun:test'
import {
  aggregateCleanup,
  canonicalJson,
  canonicalizeDestructionObservations,
  canonicalizeProviderResponses,
  classifyAdmission,
  evaluate as evaluateM0,
  jcsStringify,
  toCleanupEvaluationInput,
  toM0Projection,
  evaluateIndependentPredicates,
  validateB2Ingress,
  validateExecutionReceipt,
  type AbsenceResponseEvidence,
  type B2Ingress,
  type EvaluatedIndependentResult,
  type ExecutionReceipt,
  type ProviderCapabilities,
  type ProviderDestructionObservation,
  type ValidatedExecutionRequest,
  type VerificationArtifacts,
  type VerificationReport,
} from '../../src/experimental/index.ts'
import { baseReceipt, baseReceiptDoc, baseRequest, checkOf, codesOf, evaluate, evaluateRaw, matchingArtifacts } from './predicates-fixtures.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'
import { REGISTRY_REF } from './predicates-fixtures.ts'

function capabilities(): ProviderCapabilities {
  return {
    descriptorVersion: '0.2',
    technical: {
      egress: { value: 'enforced', assurance: 'documented' },
      create: { value: 'idempotent', assurance: 'documented' },
      recovery: {
        idempotencyKey: { value: 'supported', assurance: 'documented' },
        providerResourceId: { value: 'supported', assurance: 'documented' },
        providerLookup: {
          value: 'supported',
          assurance: 'documented',
          lookupKey: 'executionId',
          operation: 'lookupByExecutionId',
        },
      },
      termination: { value: 'sync_destroyed', assurance: 'documented' },
      resourceIdReuse: { value: 'forbidden', assurance: 'documented' },
      isolation: { value: 'isolated', assurance: 'documented' },
      ttl: { value: 'provider_enforced', assurance: 'documented' },
    },
    configuration: {
      provider: 'sandcovery',
      slug: 'sandcovery/default',
      providerApiVersion: '2026-01-01',
      egressMode: 'deny_all',
      waitTimeoutMs: 10_000,
      pollIntervalMs: 100,
    },
  }
}

function ingress(overrides: Partial<B2Ingress> = {}): B2Ingress {
  return {
    capabilities: capabilities(),
    providerResponses: [],
    destructionObservations: [],
    ...overrides,
  }
}

function withEgress(caps: ProviderCapabilities, value: ProviderCapabilities['technical']['egress']['value']): ProviderCapabilities {
  caps.technical.egress.value = value
  return caps
}

function requestWithEgress(mode: 'deny_all' | 'allow_all' | 'allowlist'): ValidatedExecutionRequest {
  const request = baseRequest()
  request.egress = mode === 'allowlist' ? { mode, destinations: ['a.example'] } : { mode }
  return request
}

function observation(
  observationId: string,
  overrides: Partial<ProviderDestructionObservation> = {},
): ProviderDestructionObservation {
  return {
    observationId,
    executionId: 'exec-b1',
    providerExecutionId: 'provider-exec-1',
    bindingDigest: DIGEST_A,
    providerApiVersion: '2026-01-01',
    state: 'destroyed',
    observedAt: '2026-01-01T00:00:03Z',
    responseDigest: DIGEST_B,
    provenance: { kind: 'unverified', reason: 'self_asserted' },
    ...overrides,
  }
}

function confirmedDestruction(observationId = 'observation-1'): ExecutionReceipt {
  const item = baseReceipt()
  item.cleanup = {
    cleanup: 'confirmed',
    evidence: {
      kind: 'provider_confirmed_destruction',
      providerExecutionId: 'provider-exec-1',
      bindingDigest: DIGEST_A,
      providerApiVersion: '2026-01-01',
      destructionObservationId: observationId,
      destructionObservationDigest: DIGEST_B,
      observedAt: '2026-01-01T00:00:03Z',
    },
  }
  return item
}

function confirmedAbsence(
  kind: 'provider_confirmed_absent' | 'documented_synchronous_deletion' | 'documented_absent' | 'observed_absent_after_termination',
): ExecutionReceipt {
  const item = baseReceipt()
  const registryRef = { ...REGISTRY_REF }
  const policyRef = 'registry:fer-test@1.0.0#policy:absent'
  const common = {
    registryRef,
    policyRef,
    policyDigest: DIGEST_A,
    providerApiVersion: '2026-01-01',
    responseDigest: DIGEST_B,
  } as const
  if (kind === 'observed_absent_after_termination') {
    item.cleanup = {
      cleanup: 'confirmed',
      evidence: {
        kind,
        providerExecutionId: 'provider-exec-1',
        ...common,
        observations: [{ observedAt: '2026-01-01T00:00:03Z', responseDigest: DIGEST_B }],
      },
    }
  } else if (kind === 'documented_synchronous_deletion') {
    item.cleanup = {
      cleanup: 'confirmed',
      evidence: { kind, providerExecutionId: 'provider-exec-1', ...common, observedAt: '2026-01-01T00:00:03Z' },
    }
  } else {
    item.cleanup = {
      cleanup: 'confirmed',
      evidence: {
        kind,
        subject: { kind: 'provider_resource', providerExecutionId: 'provider-exec-1' },
        ...common,
        observedAt: '2026-01-01T00:00:03Z',
      },
    }
  }
  return item
}

function capabilitiesOf(result: EvaluatedIndependentResult) {
  return checkOf(result, 'fer.check.capabilities/1')
}

function capabilityPredicate(result: EvaluatedIndependentResult, id: string) {
  return capabilitiesOf(result).predicates.find(item => item.id === id)
}

function cleanupPredicate(result: EvaluatedIndependentResult, id: string) {
  return result.cleanup.predicates.find(item => item.id === id)
}

function projectionFor(
  request: ValidatedExecutionRequest,
  receipt: ExecutionReceipt,
  b2: B2Ingress,
  artifacts: VerificationArtifacts = matchingArtifacts(receipt),
) {
  const input = { request, receipt, artifacts }
  const result = evaluate(request, receipt, artifacts, b2)
  return { input, result, projection: toM0Projection(input, result) }
}

function reportCheck(report: VerificationReport, id: string) {
  const check = report.checks.find(item => item.id === id)
  if (check === undefined) throw new Error(`missing report check ${id}`)
  return check
}

function reportFor(
  request: ValidatedExecutionRequest,
  receipt: ExecutionReceipt,
  b2: B2Ingress,
  admission: readonly ('context-missing' | 'context-invalid')[],
) {
  const { input, projection } = projectionFor(request, receipt, b2)
  if (projection.kind !== 'projected') throw new Error(`expected projection, got ${JSON.stringify(projection.problems)}`)
  const report = evaluateM0({
    executionId: input.request.executionId,
    admission: [...admission],
    checks: [...projection.checks],
    cleanup: projection.cleanup,
  })
  if (report.kind !== 'report') throw new Error(`expected report, got ${JSON.stringify(report.problems)}`)
  return report.report
}

describe('B2 strict A-level ingress (R3)', () => {
  test('accepts a valid B2 ingress and absent attestation.scope (B2-B27/B05)', () => {
    const caps = capabilities()
    caps.technical.egress.attestation = {
      issuer: 'issuer:test',
      subject: { provider: 'sandcovery' },
      issuedAt: '2026-01-01T00:00:00Z',
      validUntil: '2027-01-01T00:00:00Z',
      evidenceRef: 'evidence:1',
      verificationPolicy: 'policy:1',
      policyResult: 'accepted',
    }
    const validated = validateB2Ingress(ingress({ capabilities: caps }))
    expect(validated.ok).toBe(true)
    if (!validated.ok) throw new Error('expected valid')
    expect('scope' in (validated.ingress.capabilities.technical.egress.attestation ?? {})).toBe(false)
  })

  test('attestation scope tokens are not an A check; B2 reads no attestation (B2-B05)', () => {
    const caps = capabilities()
    caps.technical.egress.attestation = {
      issuer: 'issuer:test',
      subject: { provider: 'sandcovery' },
      scope: ['unknown.token', 'unknown.token'],
      issuedAt: '2026-01-01T00:00:00Z',
      validUntil: '2027-01-01T00:00:00Z',
      evidenceRef: 'evidence:1',
      verificationPolicy: 'policy:1',
      policyResult: 'accepted',
    }
    const validated = validateB2Ingress(ingress({ capabilities: caps }))
    expect(validated.ok).toBe(true)
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps }))
    expect(caps.technical.egress.attestation?.scope).toEqual(['unknown.token', 'unknown.token'])
    expect(capabilitiesOf(result).predicates.map(item => item.id)).not.toContain('CA-10')
  })

  test('rejects a malformed B2 ingress root (B2-B07 / ingress shape)', () => {
    for (const malformed of [null, 'x', [], { capabilities: capabilities(), providerResponses: [] }]) {
      const validated = validateB2Ingress(malformed)
      expect(validated.ok).toBe(false)
      if (!validated.ok) expect(validated.problems.map(problem => problem.code)).toContain('b2-ingress-shape-invalid')
    }
    const unknownRoot = { ...ingress(), extra: true }
    const validated = validateB2Ingress(unknownRoot)
    expect(validated.ok).toBe(false)
    if (!validated.ok) expect(validated.problems.map(problem => problem.code)).toContain('b2-ingress-shape-invalid')
  })

  test('rejects descriptor unknown/missing/wrong-type fields with shape-invalid (B2-B01/B02)', () => {
    const unknown = { ...capabilities(), extra: true }
    const missingTechnical = { ...capabilities(), technical: undefined }
    const wrongType = { ...capabilities(), configuration: { ...capabilities().configuration, waitTimeoutMs: '10' } }
    const nullOptional = { ...capabilities(), configuration: { ...capabilities().configuration, configurationDigest: null } }
    for (const candidate of [unknown, missingTechnical, wrongType, nullOptional]) {
      const validated = validateB2Ingress(ingress({ capabilities: candidate as unknown as ProviderCapabilities }))
      expect(validated.ok).toBe(false)
      if (!validated.ok) expect(validated.problems.map(problem => problem.code)).toContain('b2-descriptor-shape-invalid')
    }
  })

  test('B2-B02: an absent required descriptor field is rejected with shape-invalid', () => {
    const missingRequired = { ...capabilities() } as Record<string, unknown>
    delete missingRequired.descriptorVersion
    expect(Object.hasOwn(missingRequired, 'descriptorVersion')).toBe(false)
    const validated = validateB2Ingress(ingress({ capabilities: missingRequired as unknown as ProviderCapabilities }))
    expect(validated.ok).toBe(false)
    if (!validated.ok) expect(validated.problems.map(problem => problem.code)).toContain('b2-descriptor-shape-invalid')
  })

  test('rejects descriptor wrong literals/enums and malformed digest syntax (B2-B03/B04)', () => {
    const badVersion = { ...capabilities(), descriptorVersion: '0.3' }
    const badAssurance = capabilities()
    badAssurance.technical.egress.assurance = 'strong' as never
    const badEgressMode = capabilities()
    badEgressMode.configuration.egressMode = 'nope' as never
    const badDigest = capabilities()
    badDigest.configuration.configurationDigest = 'not-a-digest'
    for (const candidate of [badVersion, badAssurance, badEgressMode, badDigest]) {
      const validated = validateB2Ingress(ingress({ capabilities: candidate as ProviderCapabilities }))
      expect(validated.ok).toBe(false)
      if (!validated.ok) expect(validated.problems.map(problem => problem.code)).toContain('b2-descriptor-value-invalid')
    }
  })

  test('rejects malformed provider responses but not duplicate response entries (B2-B07)', () => {
    const malformed = validateB2Ingress(ingress({
      providerResponses: [{ operation: 'delete', providerApiVersion: '2026-01-01', status: '404', bodyBase64: '' } as unknown as AbsenceResponseEvidence],
    }))
    expect(malformed.ok).toBe(false)
    if (!malformed.ok) expect(malformed.problems.map(problem => problem.code)).toContain('b2-provider-response-shape-invalid')

    const badOperation = validateB2Ingress(ingress({
      providerResponses: [{ operation: 'other', providerApiVersion: '2026-01-01', status: 404, bodyBase64: '' } as unknown as AbsenceResponseEvidence],
    }))
    expect(badOperation.ok).toBe(false)
    if (!badOperation.ok) expect(badOperation.problems.map(problem => problem.code)).toContain('b2-provider-response-value-invalid')

    const duplicate = validateB2Ingress(ingress({
      providerResponses: [
        { operation: 'delete', providerApiVersion: '2026-01-01', status: 404, bodyBase64: 'YQ==' },
        { operation: 'delete', providerApiVersion: '2026-01-01', status: 404, bodyBase64: 'YQ==' },
      ],
    }))
    expect(duplicate.ok).toBe(true)
  })

  test('rejects malformed destruction observations and provenance (B2-B02/B03/B04)', () => {
    const malformed = validateB2Ingress(ingress({
      destructionObservations: [{ observationId: 'obs-1' } as unknown as ProviderDestructionObservation],
    }))
    expect(malformed.ok).toBe(false)
    if (!malformed.ok) expect(malformed.problems.map(problem => problem.code)).toContain('b2-destruction-observation-shape-invalid')

    const badState = validateB2Ingress(ingress({
      destructionObservations: [observation('obs-1', { state: 'running' as never })],
    }))
    expect(badState.ok).toBe(false)
    if (!badState.ok) expect(badState.problems.map(problem => problem.code)).toContain('b2-destruction-observation-value-invalid')

    const badDigest = validateB2Ingress(ingress({
      destructionObservations: [observation('obs-1', { bindingDigest: 'not-a-digest' })],
    }))
    expect(badDigest.ok).toBe(false)
    if (!badDigest.ok) expect(badDigest.problems.map(problem => problem.code)).toContain('b2-destruction-observation-value-invalid')

    const badKind = validateB2Ingress(ingress({
      destructionObservations: [observation('obs-1', { provenance: { kind: 'other', reason: 'x' } as never })],
    }))
    expect(badKind.ok).toBe(false)
    if (!badKind.ok) expect(badKind.problems.map(problem => problem.code)).toContain('b2-destruction-observation-value-invalid')

    const badEntryType = validateB2Ingress(ingress({
      destructionObservations: [observation('obs-1', {
        provenance: {
          kind: 'trusted_registry', registryId: 'r', registryVersion: '1', registryDigest: DIGEST_A,
          entryType: 'bogus' as never, entryId: 'e', entryDigest: DIGEST_B, trustAnchorRef: 'anchor',
        },
      })],
    }))
    expect(badEntryType.ok).toBe(false)
    if (!badEntryType.ok) expect(badEntryType.problems.map(problem => problem.code)).toContain('b2-destruction-observation-value-invalid')
  })

  test('duplicate observationId is not an A rejection; it is B CL-04 FAIL (B2-B06)', () => {
    const validated = validateB2Ingress(ingress({ destructionObservations: [observation('obs-1'), observation('obs-1')] }))
    expect(validated.ok).toBe(true)
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({
      destructionObservations: [observation('obs-1'), observation('obs-1')],
    }))
    expect(cleanupPredicate(result, 'CL-04')?.outcome).toBe('FAIL')
    expect(result.cleanup.independent).toBe('FAIL')
  })

  test('invalid B2 ingress rejects evaluation without producing checks', () => {
    const caps = { ...capabilities(), descriptorVersion: '9.9' }
    const result = evaluateRaw(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps as unknown as ProviderCapabilities }))
    expect(result.kind).toBe('rejected')
    if (result.kind !== 'rejected') throw new Error('expected rejection')
    expect(result.problems.map(problem => problem.code)).toContain('b2-descriptor-value-invalid')
    expect('checks' in result).toBe(false)
  })
})

describe('B2 capabilities predicates CA-02..CA-05, CA-07..CA-09', () => {
  test('CA-02/03/04 equal descriptor PASS; capabilities stays INCOMPLETE (B3/C deferred)', () => {
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress())
    for (const id of ['CA-02', 'CA-03', 'CA-04']) expect(capabilityPredicate(result, id)?.outcome).toBe('PASS')
    expect(capabilitiesOf(result).independent).toBe('INCOMPLETE')
    expect(capabilitiesOf(result).deferred).toContain('CA-06')
  })

  test('CA-02 mismatch FAILs capabilities', () => {
    const caps = capabilities()
    caps.configuration.provider = 'other'
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps }))
    expect(capabilityPredicate(result, 'CA-02')?.outcome).toBe('FAIL')
    expect(capabilitiesOf(result).independent).toBe('FAIL')
  })

  test('CA-03 slug mismatch FAILs capabilities', () => {
    const caps = capabilities()
    caps.configuration.slug = 'other'
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps }))
    expect(capabilityPredicate(result, 'CA-03')?.outcome).toBe('FAIL')
    expect(capabilitiesOf(result).independent).toBe('FAIL')
  })

  test('CA-04 API version mismatch FAILs; equal empty values PASS without inventing non-emptiness (U8)', () => {
    const mismatch = capabilities()
    mismatch.configuration.providerApiVersion = 'other'
    const failed = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: mismatch }))
    expect(capabilityPredicate(failed, 'CA-04')?.outcome).toBe('FAIL')

    const emptyCaps = capabilities()
    emptyCaps.configuration.providerApiVersion = ''
    const receipt = baseReceipt()
    receipt.actualPlacement.providerApiVersion = ''
    const passed = evaluate(baseRequest(), receipt, null, ingress({ capabilities: emptyCaps }))
    expect(capabilityPredicate(passed, 'CA-04')?.outcome).toBe('PASS')
  })

  test('CA-05 present equal PASS; actual absent FAIL; descriptor absent omits CA-05 (U5)', () => {
    const equalCaps = capabilities()
    equalCaps.configuration.configurationDigest = DIGEST_A
    const receipt = baseReceipt()
    receipt.actualPlacement.configurationDigest = DIGEST_A
    const equal = evaluate(baseRequest(), receipt, null, ingress({ capabilities: equalCaps }))
    expect(capabilityPredicate(equal, 'CA-05')?.outcome).toBe('PASS')

    const missingActual = baseReceipt()
    const failed = evaluate(baseRequest(), missingActual, null, ingress({ capabilities: equalCaps }))
    expect(capabilityPredicate(failed, 'CA-05')?.outcome).toBe('FAIL')

    const omitted = evaluate(baseRequest(), baseReceipt(), null, ingress())
    expect(capabilitiesOf(omitted).predicates.some(item => item.id === 'CA-05')).toBe(false)
  })

  test('CA-07 deny_all/allowlist enforced PASS; reported_only INCOMPLETE + limitation; unsupported FAIL', () => {
    const enforced = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: withEgress(capabilities(), 'enforced') }))
    expect(capabilityPredicate(enforced, 'CA-07')?.outcome).toBe('PASS')

    const reported = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: withEgress(capabilities(), 'reported_only') }))
    expect(capabilityPredicate(reported, 'CA-07')?.outcome).toBe('INCOMPLETE')
    expect(codesOf(capabilityPredicate(reported, 'CA-07')?.limitations ?? [])).toContain('fer.trust.egress-not-enforced')

    const unsupported = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: withEgress(capabilities(), 'unsupported') }))
    expect(capabilityPredicate(unsupported, 'CA-07')?.outcome).toBe('FAIL')

    const allowlist = evaluate(requestWithEgress('allowlist'), baseReceipt(), null, ingress({ capabilities: withEgress(capabilities(), 'reported_only') }))
    expect(capabilityPredicate(allowlist, 'CA-07')?.outcome).toBe('INCOMPLETE')
  })

  test('CA-08 allow_all: enforced PASS; reported_only/unsupported PASS + limitation', () => {
    for (const value of ['enforced', 'reported_only', 'unsupported'] as const) {
      const result = evaluate(requestWithEgress('allow_all'), baseReceipt(), null, ingress({
        capabilities: withEgress(capabilities(), value),
      }))
      const predicate = capabilityPredicate(result, 'CA-08')
      expect(predicate?.outcome).toBe('PASS')
      const codes = codesOf(predicate?.limitations ?? [])
      if (value === 'enforced') expect(codes).not.toContain('fer.trust.egress-not-enforced')
      else expect(codes).toContain('fer.trust.egress-not-enforced')
      expect(capabilityPredicate(result, 'CA-07')).toBeUndefined()
    }
  })

  test('CA-09 unsupported FAIL; other TTL values are DEFERRED (D4)', () => {
    const unsupported = capabilities()
    unsupported.technical.ttl.value = 'unsupported'
    const failed = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: unsupported }))
    expect(capabilityPredicate(failed, 'CA-09')?.outcome).toBe('FAIL')
    expect(capabilitiesOf(failed).independent).toBe('FAIL')

    for (const value of ['provider_enforced', 'fer_enforced', 'both'] as const) {
      const caps = capabilities()
      caps.technical.ttl.value = value
      const result = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps }))
      expect(capabilityPredicate(result, 'CA-09')?.outcome).toBe('DEFERRED')
      expect(capabilitiesOf(result).independent).toBe('INCOMPLETE')
      expect(capabilitiesOf(result).deferred).toContain('CA-09')
    }
  })

  test('precedence: CA-02 FAIL dominates CA-07 INCOMPLETE (B2-B19)', () => {
    const caps = withEgress(capabilities(), 'reported_only')
    caps.configuration.provider = 'wrong'
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({ capabilities: caps }))
    expect(capabilitiesOf(result).independent).toBe('FAIL')
    expect(capabilitiesOf(result).independentLimitations.map(item => item.code)).toContain('fer.trust.egress-not-enforced')
  })
})

describe('B2 cleanup predicates CL-04 and CL-06', () => {
  test('CL-04 unique observation IDs PASS; confirmed destruction stays INCOMPLETE', () => {
    const result = evaluate(baseRequest(), confirmedDestruction(), null, ingress({
      destructionObservations: [observation('observation-1')],
    }))
    expect(cleanupPredicate(result, 'CL-04')?.outcome).toBe('PASS')
    expect(result.cleanup.independent).toBe('INCOMPLETE')
    expect(result.cleanup.deferred).toContain('CL-05')
  })

  test('CL-04 duplicate cited observation FAILs cleanup in M0', () => {
    const result = evaluate(baseRequest(), confirmedDestruction(), null, ingress({
      destructionObservations: [observation('observation-1'), observation('observation-1')],
    }))
    expect(cleanupPredicate(result, 'CL-04')?.outcome).toBe('FAIL')
    expect(result.cleanup.independent).toBe('FAIL')
    expect(codesOf(result.cleanup.independentLimitations)).toContain('fer.integrity.destruction-observation-invalid')
    const aggregated = aggregateCleanup(toCleanupEvaluationInput(result), classifyAdmission([]))
    expect(aggregated.check.outcome).toBe('FAIL')
    expect(aggregated.cleanupVerdict).toBe('failed')
  })

  test('CL-04 duplicate uncited observation still FAILs full-array uniqueness (D5)', () => {
    const result = evaluate(baseRequest(), baseReceipt(), null, ingress({
      destructionObservations: [observation('obs-other'), observation('obs-other')],
    }))
    expect(cleanupPredicate(result, 'CL-04')?.outcome).toBe('FAIL')
    expect(result.cleanup.independent).toBe('FAIL')
  })

  test('CL-06 applies conservatively to all confirmed absence kinds (D6)', () => {
    for (const kind of [
      'provider_confirmed_absent',
      'documented_synchronous_deletion',
      'documented_absent',
      'observed_absent_after_termination',
    ] as const) {
      const result = evaluate(baseRequest(), confirmedAbsence(kind), null, ingress({
        providerResponses: [{ operation: 'delete', providerApiVersion: '2026-01-01', status: 404, bodyBase64: 'YQ==' }],
      }))
      expect(result.cleanup.independent).toBe('INCOMPLETE')
      expect(result.cleanup.evidence).toBe('unknown')
      expect(result.cleanup.providerResponsesOnly).toBe(true)
      expect(codesOf(result.cleanup.independentLimitations)).toContain('fer.trust.provider-response-unauthenticated')
      expect(result.cleanup.deferred).toContain('CL-08')
      expect(result.cleanup.deferred).not.toContain('CL-06')
      expect(cleanupPredicate(result, 'CL-06')).toBeUndefined()
    }
  })

  test('CL-06 omitted for destruction, UnknownEvidence and FailedEvidence (U6)', () => {
    const destruction = evaluate(baseRequest(), confirmedDestruction(), null, ingress({
      destructionObservations: [observation('observation-1')],
    }))
    expect(destruction.cleanup.providerResponsesOnly).toBeUndefined()
    expect(codesOf(destruction.cleanup.independentLimitations)).not.toContain('fer.trust.provider-response-unauthenticated')

    const unknown = evaluate(baseRequest(), baseReceipt(), null, ingress())
    expect(unknown.cleanup.evidence).toBe('unknown')
    expect(unknown.cleanup.providerResponsesOnly).toBeUndefined()
    expect(unknown.cleanup.independent).toBe('PASS')

    const failedReceipt = baseReceipt()
    failedReceipt.cleanup = {
      cleanup: 'failed',
      evidence: { kind: 'teardown_failed', providerExecutionId: 'provider-exec-1', observedAt: '2026-01-01T00:00:03Z', detail: 'failed' },
    }
    const failed = evaluate(baseRequest(), failedReceipt, null, ingress())
    expect(failed.cleanup.evidence).toBe('failed')
    expect(failed.cleanup.independent).toBe('FAIL')
    expect(failed.cleanup.providerResponsesOnly).toBeUndefined()
  })
})

describe('B2 M0 integration and unchanged projection', () => {
  test('capability-context-applicability-undetermined projection rejection is preserved (B2-B09)', () => {
    const { projection } = projectionFor(baseRequest(), baseReceipt(), ingress())
    expect(projection.kind).toBe('rejected')
    if (projection.kind !== 'rejected') throw new Error('expected rejection')
    expect(projection.problems.map(problem => problem.code)).toEqual(['capability-context-applicability-undetermined'])
  })

  test('confirmed cleanup projects capabilities as required-unavailable (B2-B10)', () => {
    const { projection } = projectionFor(baseRequest(), confirmedDestruction(), ingress({
      destructionObservations: [observation('observation-1')],
    }))
    expect(projection.kind).toBe('projected')
    if (projection.kind !== 'projected') throw new Error('expected projection')
    const capabilitiesCheck = projection.checks.find(check => check.id === 'fer.check.capabilities/1')
    expect(capabilitiesCheck?.context).toEqual({ kind: 'required-unavailable' })
  })

  test('providerResponsesOnly carries the limitation under ADMITTED and ADMISSION_INCOMPLETE, not ADMISSION_FAIL (B2-B14/B15/B16, M0-G3)', () => {
    const result = evaluate(baseRequest(), confirmedAbsence('documented_absent'), null, ingress())
    const cleanupInput = toCleanupEvaluationInput(result)

    const admitted = aggregateCleanup(cleanupInput, classifyAdmission([]))
    expect(admitted.check.outcome).toBe('INCOMPLETE')
    expect(admitted.cleanupVerdict).toBe('unknown')
    expect(codesOf(admitted.limitations)).toContain('fer.trust.provider-response-unauthenticated')
    expect(codesOf(admitted.limitations)).toContain('fer.integrity.cleanup-unconfirmed')

    const incomplete = aggregateCleanup(cleanupInput, classifyAdmission(['context-missing']))
    expect(incomplete.check.outcome).toBe('INCOMPLETE')
    expect(codesOf(incomplete.limitations)).toContain('fer.trust.provider-response-unauthenticated')

    const failed = aggregateCleanup(cleanupInput, classifyAdmission(['context-invalid']))
    expect(failed.check.outcome).toBe('FAIL')
    expect(failed.cleanupVerdict).toBe('failed')
    expect(codesOf(failed.limitations)).not.toContain('fer.trust.provider-response-unauthenticated')
  })

  test('M0-G1 drops CA-07 limitation under ADMISSION_INCOMPLETE; ADMITTED preserves it (B2-B11/B12)', () => {
    const caps = withEgress(capabilities(), 'reported_only')
    const b2 = ingress({ capabilities: caps })
    const receipt = confirmedDestruction()
    const admitted = reportFor(baseRequest(), receipt, b2, [])
    const admittedCapabilities = reportCheck(admitted, 'fer.check.capabilities/1')
    expect(admittedCapabilities.outcome).toBe('INCOMPLETE')
    expect(codesOf(admitted.limitations)).toContain('fer.trust.egress-not-enforced')

    const incomplete = reportFor(baseRequest(), receipt, b2, ['context-missing'])
    const incompleteCapabilities = reportCheck(incomplete, 'fer.check.capabilities/1')
    expect(incompleteCapabilities.outcome).toBe('INCOMPLETE')
    expect(codesOf(incomplete.limitations)).not.toContain('fer.trust.egress-not-enforced')
  })

  test('CA-08 PASS + limitation under ADMISSION_FAIL keeps the B2 limitation (B2-B13)', () => {
    const caps = withEgress(capabilities(), 'unsupported')
    const request = requestWithEgress('allow_all')
    const receipt = confirmedDestruction()
    receipt.egress = { mode: 'allow_all' }
    const report = reportFor(request, receipt, ingress({ capabilities: caps }), ['context-invalid'])
    const capabilitiesCheck = reportCheck(report, 'fer.check.capabilities/1')
    expect(capabilitiesCheck.outcome).toBe('FAIL')
    expect(codesOf(report.limitations)).toContain('fer.trust.egress-not-enforced')
  })

  test('capabilities and cleanup never falsely complete while B3/C predicates are deferred (B2-B17/B18)', () => {
    const destruction = evaluate(baseRequest(), confirmedDestruction(), null, ingress({
      destructionObservations: [observation('observation-1')],
    }))
    expect(capabilitiesOf(destruction).independent).not.toBe('PASS')
    expect(destruction.cleanup.independent).not.toBe('PASS')
    const destructionReport = reportFor(baseRequest(), confirmedDestruction(), ingress({
      destructionObservations: [observation('observation-1')],
    }), [])
    const capabilitiesCheck = reportCheck(destructionReport, 'fer.check.capabilities/1')
    expect(capabilitiesCheck.outcome).not.toBe('PASS')
    expect(capabilitiesCheck.outcome).toBe('INCOMPLETE')
    expect(reportCheck(destructionReport, 'fer.check.cleanup/1').outcome).toBe('INCOMPLETE')
    expect(destructionReport.cleanupVerdict).toBe('unknown')
  })

  test('scope locks: no CA-06, C, B3 or extra predicates are evaluated (B2-B20)', () => {
    const result = evaluate(baseRequest(), confirmedAbsence('documented_absent'), null, ingress())
    const capabilityIds = capabilitiesOf(result).predicates.map(item => item.id)
    const cleanupIds = result.cleanup.predicates.map(item => item.id)
    for (const id of capabilityIds) expect(['CA-02', 'CA-03', 'CA-04', 'CA-05', 'CA-07', 'CA-08', 'CA-09']).toContain(id)
    for (const id of cleanupIds) expect(['CL-01', 'CL-02', 'CL-03', 'CL-04']).toContain(id)
    expect(capabilitiesOf(result).predicates.some(item => item.id === 'CA-06')).toBe(false)
    expect(result.cleanup.predicates.some(item => ['CL-05', 'CL-06', 'CL-07', 'CL-08', 'CL-11'].includes(item.id))).toBe(false)
  })

  test('IC-2: a v0.2.1-shaped payload labelled 0.2 is rejected at A before B2 (B2-B21)', () => {
    const document = baseReceiptDoc()
    delete document.actualPlacement
    delete document.requestDigest
    delete document.capabilityDigest
    delete document.outputLimits
    const result = validateExecutionReceipt(document)
    expect(result.ok).toBe(false)
  })

  test('IC-2 and N-6 scope: B2 does not read contractVersion or registryRef.entryType (B2-B22)', () => {
    const contractChanged = baseReceipt()
    contractChanged.contractVersion = '0.3'
    const base = evaluate(baseRequest(), baseReceipt(), null, ingress())
    const changed = evaluate(baseRequest(), contractChanged, null, ingress())
    expect(capabilitiesOf(changed).predicates.map(item => [item.id, item.outcome]))
      .toEqual(capabilitiesOf(base).predicates.map(item => [item.id, item.outcome]))

    const registryChanged = confirmedAbsence('documented_absent')
    ;(registryChanged.cleanup.evidence as { registryRef: { entryType: string } }).registryRef.entryType = 'policy_status'
    const result = evaluate(baseRequest(), registryChanged, null, ingress())
    expect(result.cleanup.predicates.map(item => item.id)).toEqual(['CL-04'])
    expect(result.cleanup.deferred).not.toContain('CL-10')
  })
})

describe('B2-B08 deterministic canonical ordering and JCS tie-break', () => {
  test('jcsStringify matches RFC 8785 ordering and the restricted B2 canonical JSON equivalence', () => {
    const response = { operation: 'lookup', providerApiVersion: 'é', status: 404, bodyBase64: 'YQ==' } as const
    expect(jcsStringify(response)).toBe('{"bodyBase64":"YQ==","operation":"lookup","providerApiVersion":"é","status":404}')
    expect(jcsStringify(response)).toBe(canonicalJson(response))

    const obs = observation('obs-1')
    expect(jcsStringify(obs)).toBe(canonicalJson(obs))
    // UTF-16 property sort is the RFC 8785 rule, unlike a code-point sort.
    expect(jcsStringify({ '\uE000': 1, '😀': 2 })).toBe('{"😀":2,"\uE000":1}')
  })

  test('providerResponses canonical order: code-point keys then numeric status', () => {
    const input: AbsenceResponseEvidence[] = [
      { operation: 'lookup', providerApiVersion: 'v2', status: 100, bodyBase64: 'a' },
      { operation: 'lookup', providerApiVersion: 'v2', status: 99, bodyBase64: 'b' },
      { operation: 'delete', providerApiVersion: 'v2', status: 1, bodyBase64: 'b' },
      { operation: 'lookup', providerApiVersion: 'v2', status: 99, bodyBase64: 'a' },
      { operation: 'lookup', providerApiVersion: 'v1', status: 100, bodyBase64: 'a' },
    ]
    const snapshot = JSON.stringify(input)
    const canonical = canonicalizeProviderResponses(input)
    expect(canonical).toEqual([
      { operation: 'delete', providerApiVersion: 'v2', status: 1, bodyBase64: 'b' },
      { operation: 'lookup', providerApiVersion: 'v1', status: 100, bodyBase64: 'a' },
      { operation: 'lookup', providerApiVersion: 'v2', status: 99, bodyBase64: 'a' },
      { operation: 'lookup', providerApiVersion: 'v2', status: 99, bodyBase64: 'b' },
      { operation: 'lookup', providerApiVersion: 'v2', status: 100, bodyBase64: 'a' },
    ])
    expect(JSON.stringify(input)).toBe(snapshot)
    expect(canonicalizeProviderResponses([...input].reverse())).toEqual(canonical)
  })

  test('providerResponses equal primary keys imply identical elements: duplicates preserved and permutation-invariant', () => {
    const item: AbsenceResponseEvidence = {
      operation: 'lookup', providerApiVersion: 'v2', status: 404, bodyBase64: 'YQ==',
    }
    const input = [item, { ...item }, { ...item }]
    const canonical = canonicalizeProviderResponses(input)
    expect(canonical).toEqual([item, item, item])
    expect(canonical).toHaveLength(3)
    expect(canonicalizeProviderResponses([...input].reverse())).toEqual(canonical)
  })

  test('destructionObservations equal primary keys order by JCS UTF-8 tie-break', () => {
    const first = observation('obs-1', { providerApiVersion: 'v2' })
    const second = observation('obs-1', { providerApiVersion: 'v1' })
    const otherId = observation('obs-0', { providerApiVersion: 'v9' })
    const input = [first, otherId, second]
    const canonical = canonicalizeDestructionObservations(input)
    expect(canonical[0]).toBe(otherId)
    expect(canonical[1]).toBe(second)
    expect(canonical[2]).toBe(first)
    expect(canonicalizeDestructionObservations([...input].reverse())).toEqual([otherId, second, first])

    // Same primary keys, distinct remaining fields: JCS serialization decides.
    const bindingA = observation('obs-2', { bindingDigest: DIGEST_B })
    const bindingB = observation('obs-2', { bindingDigest: DIGEST_A })
    const tieBroken = canonicalizeDestructionObservations([bindingB, bindingA])
    expect(tieBroken[0]).toBe(bindingA)
    expect(tieBroken[1]).toBe(bindingB)
  })

  test('B2-B24: evaluation with B2 ingress does not mutate request, receipt, ingress or artifact data', () => {
    const request = baseRequest()
    const receipt = baseReceipt()
    const artifacts = matchingArtifacts(receipt)
    const b2 = ingress({
      providerResponses: [{ operation: 'lookup', providerApiVersion: 'v2', status: 404, bodyBase64: 'YQ==' }],
      destructionObservations: [observation('observation-1')],
    })
    const requestBefore = JSON.stringify(request)
    const receiptBefore = JSON.stringify(receipt)
    const b2Before = JSON.stringify(b2)
    const artifactsBefore = artifacts.map(artifact => ({ ...artifact, data: [...artifact.data] }))

    const result = evaluateIndependentPredicates({ request, receipt, artifacts }, b2)
    expect(result.kind).toBe('evaluated')
    expect(JSON.stringify(request)).toBe(requestBefore)
    expect(JSON.stringify(receipt)).toBe(receiptBefore)
    expect(JSON.stringify(b2)).toBe(b2Before)
    expect(artifacts.map(artifact => ({ ...artifact, data: [...artifact.data] }))).toEqual(artifactsBefore)
  })

  test('evaluation is permutation-invariant and does not mutate B2 arrays (B2-B23/B24)', () => {
    const observations = [observation('obs-1', { providerApiVersion: 'v2' }), observation('obs-1', { providerApiVersion: 'v1' })]
    const responses: AbsenceResponseEvidence[] = [
      { operation: 'lookup', providerApiVersion: 'v2', status: 100, bodyBase64: 'a' },
      { operation: 'delete', providerApiVersion: 'v1', status: 1, bodyBase64: 'b' },
    ]
    const b2 = ingress({ providerResponses: [...responses], destructionObservations: [...observations] })
    const before = JSON.stringify(b2)
    const receipt = baseReceipt()
    const result = evaluate(baseRequest(), receipt, null, b2)
    expect(JSON.stringify(b2)).toBe(before)
    expect(b2.destructionObservations[0]).toBe(observations[0])

    const permuted = ingress({
      providerResponses: [...responses].reverse(),
      destructionObservations: [...observations].reverse(),
    })
    const second = evaluate(baseRequest(), receipt, null, permuted)
    expect(second).toEqual(result)
    expect(evaluate(baseRequest(), receipt, null, b2)).toEqual(result)
  })
})
