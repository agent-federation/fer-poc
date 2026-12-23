/**
 * Deterministic offline fixtures for the E1c B1 predicate tests.
 *
 * These are IMPLEMENTATION-GENERATED, not normative FER vectors. Request and
 * receipt documents are run through the E1a/E1b ingress so every fixture that
 * reaches E1c is structurally valid.
 */
import {
  evaluateIndependentPredicates,
  validateExecutionReceipt,
  validateExecutionRequest,
  type CollectedArtifact,
  type EvaluatedIndependentResult,
  type ExecutionCheckId,
  type B2Ingress,
  type ExecutionReceipt,
  type IndependentEvaluationResult,
  type ValidatedExecutionRequest,
  type VerificationArtifacts,
} from '../../src/experimental/index.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'

export const REGISTRY_REF = {
  registryId: 'registry:fer-test',
  registryVersion: '1.0.0',
  entryType: 'absence_policy',
  entryId: 'policy:absent',
  entryDigest: DIGEST_A,
} as const

export function baseRequestDoc(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    executionId: 'exec-b1',
    taskId: 'task-b1',
    policyVersion: 'policy-b1',
    inputs: [
      { id: 'input:a', path: '/srv/fer/in.txt', digest: DIGEST_A, bytes: 6, mediaType: 'text/plain' },
    ],
    command: 'cat /srv/fer/in.txt',
    limits: {
      ttlSeconds: 300,
      commandTimeoutSeconds: 60,
      maxOutputBytes: 65_536,
      maxStdoutBytes: 65_536,
      maxStderrBytes: 65_536,
    },
    egress: { mode: 'deny_all' },
  }
}

export function baseReceiptDoc(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    ferVersion: '0.2.0',
    requestDigest: DIGEST_B,
    executionId: 'exec-b1',
    taskId: 'task-b1',
    policyVersion: 'policy-b1',
    status: 'completed',
    actualPlacement: {
      provider: 'sandcovery',
      slug: 'sandcovery/default',
      providerApiVersion: '2026-01-01',
    },
    providerExecutionId: 'provider-exec-1',
    capabilityDigest: DIGEST_B,
    createdAt: '2026-01-01T00:00:00Z',
    startedAt: '2026-01-01T00:00:01Z',
    endedAt: '2026-01-01T00:00:02Z',
    exitCode: 0,
    egress: { mode: 'deny_all' },
    inputDigests: { 'input:a': DIGEST_A },
    outputs: [
      { id: 'output:a', path: '/srv/fer/out.txt', digest: DIGEST_B, bytes: 3, mediaType: 'text/plain' },
    ],
    outputLimits: {
      maxOutputBytes: 65_536,
      artifactBytes: 3,
      maxStdoutBytes: 65_536,
      stdout: {
        retainedBytes: 3,
        observedBytes: 3,
        completeness: { kind: 'adapter_enforced', value: 'truncated', reason: 'adapter_budget', limitBytes: 65_536 },
      },
      maxStderrBytes: 65_536,
      stderr: {
        retainedBytes: 0,
        observedBytes: 0,
        completeness: { kind: 'adapter_enforced', value: 'truncated', reason: 'adapter_budget', limitBytes: 65_536 },
      },
      enforcement: 'adapter',
    },
    cleanup: {
      cleanup: 'unknown',
      evidence: {
        kind: 'teardown_unknown',
        providerExecutionId: 'provider-exec-1',
        observedAt: '2026-01-01T00:00:03Z',
        detail: 'teardown outcome unknown',
      },
    },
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

export function baseRequest(): ValidatedExecutionRequest {
  const result = validateExecutionRequest(baseRequestDoc())
  if (!result.ok) throw new Error(`base request fixture is invalid: ${JSON.stringify(result.rejection.problems)}`)
  return result.request
}

export function baseReceipt(): ExecutionReceipt {
  const result = validateExecutionReceipt(baseReceiptDoc())
  if (!result.ok) {
    throw new Error(`base receipt fixture is invalid: ${JSON.stringify(result.disposition === 'legacy' ? 'legacy' : result.rejection.problems)}`)
  }
  return result.receipt
}

/** One artifact per receipt output, with data length equal to the declared bytes. */
export function matchingArtifacts(receipt: ExecutionReceipt = baseReceipt()): CollectedArtifact[] {
  return receipt.outputs.map(output => ({ ...output, data: new Uint8Array(output.bytes) }))
}

export function evaluateRaw(
  request: ValidatedExecutionRequest,
  receipt: ExecutionReceipt,
  artifacts: VerificationArtifacts,
  b2?: B2Ingress,
): IndependentEvaluationResult {
  return evaluateIndependentPredicates({ request, receipt, artifacts }, b2)
}

export function evaluate(
  request: ValidatedExecutionRequest = baseRequest(),
  receipt: ExecutionReceipt = baseReceipt(),
  artifacts: VerificationArtifacts = matchingArtifacts(receipt),
  b2?: B2Ingress,
): EvaluatedIndependentResult {
  const result = evaluateRaw(request, receipt, artifacts, b2)
  if (result.kind !== 'evaluated') throw new Error(`expected evaluated result, got rejection: ${JSON.stringify(result.problems)}`)
  return result
}

export function checkOf(result: EvaluatedIndependentResult, id: ExecutionCheckId) {
  const check = result.checks.find(item => item.id === id)
  if (check === undefined) throw new Error(`missing check ${id}`)
  return check
}

export function codesOf(limitations: readonly { code: string }[]): string[] {
  return limitations.map(item => item.code)
}
