/**
 * Deterministic offline fixtures for the E1b ExecutionReceipt ingress tests.
 *
 * These are IMPLEMENTATION-GENERATED wire fixtures, not normative FER vectors.
 * Digests are the pinned §5.1 example digests reused by the E1a fixtures.
 */
import { DIGEST_A, DIGEST_B, clone } from './wire-fixtures.ts'

export { clone }

export const RECEIPT_DIGEST = DIGEST_A
export const OTHER_DIGEST = DIGEST_B

export const REGISTRY_REF = {
  registryId: 'registry:fer-test',
  registryVersion: '1.0.0',
  entryType: 'absence_policy',
  entryId: 'policy:absent',
  entryDigest: DIGEST_A,
}

export const SUBJECT_PROVIDER = { kind: 'provider_resource', providerExecutionId: 'provider-exec-1' }
export const SUBJECT_LOOKUP = { kind: 'execution_lookup', executionId: 'exec-e1b' }

export const EVIDENCE_KIND_LIST = [
  'provider_confirmed_destruction',
  'provider_confirmed_absent',
  'documented_synchronous_deletion',
  'documented_absent',
  'observed_absent_after_termination',
  'ambiguous_404',
  'insufficient_absence',
  'teardown_unknown',
  'ownership_unverified',
  'teardown_failed',
  'preflight_validation',
  'not_created',
] as const

export type EvidenceKindFixture = (typeof EVIDENCE_KIND_LIST)[number]

/** One minimal, structurally valid evidence object per §8.1 kind. */
export function evidenceOfKind(kind: EvidenceKindFixture): Record<string, unknown> {
  const observedAt = '2026-01-01T00:00:01Z'
  switch (kind) {
    case 'provider_confirmed_destruction':
      return {
        kind,
        providerExecutionId: 'provider-exec-1',
        bindingDigest: DIGEST_A,
        providerApiVersion: '2026-01-01',
        destructionObservationId: 'observation-1',
        destructionObservationDigest: DIGEST_B,
        observedAt,
      }
    case 'provider_confirmed_absent':
    case 'documented_absent':
      return {
        kind,
        subject: SUBJECT_PROVIDER,
        registryRef: REGISTRY_REF,
        policyRef: 'registry:fer-test@1.0.0#policy:absent',
        policyDigest: DIGEST_A,
        providerApiVersion: '2026-01-01',
        responseDigest: DIGEST_B,
        observedAt,
      }
    case 'documented_synchronous_deletion':
      return {
        kind,
        providerExecutionId: 'provider-exec-1',
        registryRef: REGISTRY_REF,
        policyRef: 'registry:fer-test@1.0.0#policy:absent',
        policyDigest: DIGEST_A,
        providerApiVersion: '2026-01-01',
        responseDigest: DIGEST_B,
        observedAt,
      }
    case 'observed_absent_after_termination':
      return {
        kind,
        providerExecutionId: 'provider-exec-1',
        registryRef: REGISTRY_REF,
        policyRef: 'registry:fer-test@1.0.0#policy:absent',
        policyDigest: DIGEST_A,
        providerApiVersion: '2026-01-01',
        observations: [{ observedAt, responseDigest: DIGEST_B }],
      }
    case 'ambiguous_404':
      return { kind, subject: SUBJECT_PROVIDER, observedAt, operation: 'lookup', detail: 'ambiguous response' }
    case 'insufficient_absence':
    case 'ownership_unverified':
      return { kind, subject: SUBJECT_PROVIDER, observedAt, detail: 'not enough evidence' }
    case 'teardown_unknown':
      return { kind, providerExecutionId: 'provider-exec-1', observedAt, detail: 'teardown outcome unknown' }
    case 'teardown_failed':
      return { kind, providerExecutionId: 'provider-exec-1', observedAt, detail: 'teardown failed' }
    case 'preflight_validation':
      return { kind, detail: 'preflight rejected the request' }
    case 'not_created':
      return { kind, reason: 'adapter_confirmed_no_resource', policyRef: 'registry:fer-test@1.0.0#policy:absent' }
  }
}

export const LEGAL_EVIDENCE_BY_CLEANUP = {
  confirmed: [
    'provider_confirmed_destruction',
    'provider_confirmed_absent',
    'documented_synchronous_deletion',
    'documented_absent',
    'observed_absent_after_termination',
  ],
  unknown: ['ambiguous_404', 'insufficient_absence', 'teardown_unknown', 'ownership_unverified'],
  failed: ['teardown_failed'],
} as const

export function streamEvidence(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    retainedBytes: 3,
    observedBytes: 3,
    completeness: { kind: 'adapter_enforced', value: 'truncated', reason: 'adapter_budget', limitBytes: 65_536 },
    ...overrides,
  }
}

export function outputLimits(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    maxOutputBytes: 65_536,
    artifactBytes: 3,
    maxStdoutBytes: 65_536,
    stdout: streamEvidence(),
    maxStderrBytes: 65_536,
    stderr: streamEvidence({ retainedBytes: 0, observedBytes: 0, completeness: { kind: 'unknown', reason: 'no_provider_length' } }),
    enforcement: 'adapter',
    ...overrides,
  }
}

/** The §8.1 evidence family for one fixture kind. */
export function evidenceFamilyOf(kind: EvidenceKindFixture): 'confirmed' | 'unknown' | 'failed' | 'not_attempted' {
  if (kind === 'teardown_failed') return 'failed'
  if (kind === 'preflight_validation' || kind === 'not_created') return 'not_attempted'
  return (LEGAL_EVIDENCE_BY_CLEANUP.confirmed as readonly string[]).includes(kind) ? 'confirmed' : 'unknown'
}

export function cleanupOf(kind: EvidenceKindFixture, cleanup?: string): Record<string, unknown> {
  return { cleanup: cleanup ?? evidenceFamilyOf(kind), evidence: evidenceOfKind(kind) }
}

/** A complete, structurally valid v0.2 receipt with a confirmed cleanup. */
export function minimalReceipt(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    ferVersion: '0.2.0',
    requestDigest: DIGEST_A,
    executionId: 'exec-e1b',
    taskId: 'task-e1b',
    policyVersion: 'fer-poc-0',
    status: 'completed',
    actualPlacement: {
      provider: 'sandcovery',
      slug: 'sandcovery/default',
      providerApiVersion: '2026-01-01',
    },
    providerExecutionId: 'provider-exec-1',
    capabilityDigest: DIGEST_B,
    createdAt: '2026-01-01T00:00:00Z',
    egress: { mode: 'deny_all' },
    inputDigests: { 'input:a': DIGEST_A },
    outputs: [{ id: 'output:a', path: '/srv/fer/out.txt', digest: DIGEST_B, bytes: 3, mediaType: 'text/plain' }],
    outputLimits: outputLimits(),
    cleanup: cleanupOf('provider_confirmed_destruction'),
    producerClaims: {
      checkerId: 'fer-poc',
      checkerVersion: '0.1.0',
      claims: [
        { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
        { checkId: 'fer.claim.egress-policy', outcome: 'PASS' },
      ],
    },
    limitations: [],
  }
}

/** The receipt with every optional field present. */
export function fullReceipt(): Record<string, unknown> {
  return {
    ...minimalReceipt(),
    startedAt: '2026-01-01T00:00:00Z',
    endedAt: '2026-01-01T00:00:02Z',
    endReason: 'completed',
    exitCode: 0,
    durationMs: 2_000,
    actualPlacement: {
      provider: 'sandcovery',
      slug: 'sandcovery/default',
      providerApiVersion: '2026-01-01',
      configurationDigest: DIGEST_A,
    },
    egress: { mode: 'allowlist', destinations: ['a.example', 'b.example'] },
    outputLimits: outputLimits({
      stdout: streamEvidence({
        providerTotalBytes: 3,
        completeness: {
          kind: 'provider_reported',
          value: 'complete',
          providerEvidenceId: 'evidence-1',
          providerEvidenceDigest: DIGEST_B,
        },
      }),
    }),
    cleanup: {
      ...cleanupOf('provider_confirmed_absent'),
      providerStatus: {
        state: 'completed',
        startedAt: '2026-01-01T00:00:00Z',
        endedAt: '2026-01-01T00:00:02Z',
        endReason: 'completed',
        cost: { estimatedMicroUsd: 10, hourlyMicroUsd: 20, rateCardVersion: 'v1' },
        attempts: [{ arbitrary: { nested: [1, true, null, 'x'] } }],
      },
      limitations: [{ code: 'fer.integrity.example', detail: 'producer-declared' }],
    },
    cost: { estimatedMicroUsd: 10 },
    attempts: [{ opaque: { anything: ['goes', 1, null] } }, 'even-a-string'],
  }
}
