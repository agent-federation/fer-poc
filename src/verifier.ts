/**
 * FER verifier: checks the receipt against the task envelope and recomputes output digests.
 *
 * It verifies structure, binding and integrity. It does not verify provider isolation,
 * semantic correctness of the command, or any federation-level trust decision.
 */
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { CollectedArtifact } from './adapter.ts'
import {
  ExecutionReceiptSchema,
  ExecutionRequestSchema,
  FER_VERSION,
  type ExecutionReceipt,
  type ExecutionRequest,
} from './contract.ts'

export type VerificationOutcome = 'PASS' | 'FAIL' | 'NOT_EVALUATED'

export interface VerificationCheck {
  id: string
  outcome: VerificationOutcome
  detail?: string
}

export interface VerificationLimitation {
  code: string
  detail: string
}

export interface VerificationReport {
  ferVersion: typeof FER_VERSION
  executionId: string
  verdict: 'PASS' | 'FAIL' | 'INCOMPLETE'
  checks: VerificationCheck[]
  limitations: VerificationLimitation[]
}

const sha256 = (bytes: Uint8Array): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`
const check = (id: string, outcome: VerificationOutcome, detail?: string): VerificationCheck =>
  ({ id, outcome, ...(detail ? { detail } : {}) })

function contractFailure(executionId: string, detail: string): VerificationReport {
  return {
    ferVersion: FER_VERSION,
    executionId,
    verdict: 'FAIL',
    checks: [check('fer.check.contract/1', 'FAIL', detail)],
    limitations: [
      { code: 'fer.trust.provider-claims-unverified', detail: 'Provider metadata is not attestation' },
      { code: 'fer.semantic.correctness-not-evaluated', detail: 'The verifier does not evaluate semantic correctness' },
    ],
  }
}

/** Verify one execution receipt, optionally recomputing the collected output bytes. */
export function verifyExecution(
  request: ExecutionRequest,
  receipt: ExecutionReceipt,
  artifacts: CollectedArtifact[] = [],
): VerificationReport {
  const parsedRequest = ExecutionRequestSchema.safeParse(request)
  const parsedReceipt = ExecutionReceiptSchema.safeParse(receipt)
  if (!parsedRequest.success || !parsedReceipt.success) {
    const detail = [
      ...parsedRequest.success ? [] : parsedRequest.error.issues.map(issue => `request ${issue.path.join('.')}: ${issue.message}`),
      ...parsedReceipt.success ? [] : parsedReceipt.error.issues.map(issue => `receipt ${issue.path.join('.')}: ${issue.message}`),
    ].join('; ')
    return contractFailure(receipt.executionId, detail || 'Contract validation failed')
  }

  const checks: VerificationCheck[] = []
  const limitations: VerificationLimitation[] = [
    { code: 'fer.trust.provider-claims-unverified', detail: 'Provider metadata is not attestation' },
    { code: 'fer.semantic.correctness-not-evaluated', detail: 'The verifier does not evaluate semantic correctness' },
    { code: 'fer.trust.isolation-not-verified', detail: 'Provider isolation is not independently attested' },
    { code: 'fer.trust.egress-enforcement-unverified', detail: 'The declared egress policy was not independently tested by the verifier' },
  ]

  // Task binding: the receipt must describe the request it claims to answer.
  const bindingProblems: string[] = []
  if (receipt.ferVersion !== request.ferVersion) bindingProblems.push('ferVersion differs')
  if (receipt.executionId !== request.executionId) bindingProblems.push('executionId differs')
  if (receipt.taskId !== request.taskId) bindingProblems.push('taskId differs')
  if (!receipt.providerExecutionId) bindingProblems.push('providerExecutionId is empty')
  checks.push(check('fer.check.task-binding/1', bindingProblems.length ? 'FAIL' : 'PASS', bindingProblems.join('; ') || undefined))

  // Input digests: every request input must be declared and unchanged.
  const inputProblems: string[] = []
  const declared = receipt.inputDigests
  for (const input of request.inputs) {
    if (declared[input.id] !== input.digest) inputProblems.push(`${input.id}: expected ${input.digest}, got ${declared[input.id] ?? 'none'}`)
  }
  if (Object.keys(declared).length !== request.inputs.length) inputProblems.push('input digest count differs from the request')
  checks.push(check('fer.check.input-digest/1', inputProblems.length ? 'FAIL' : 'PASS', inputProblems.join('; ') || undefined))

  // Output digests: structural checks, plus recomputation when bytes are supplied.
  // Supplied bytes must match the receipt's output set exactly; a partial set is
  // incomplete verification, never PASS.
  const outputProblems: string[] = []
  const incomplete: string[] = []
  const outputIds = new Set(receipt.outputs.map(output => output.id))
  if (outputIds.size !== receipt.outputs.length) outputProblems.push('receipt has duplicate output ids')
  const seenArtifacts = new Set<string>()
  for (const artifact of artifacts) {
    if (seenArtifacts.has(artifact.id)) outputProblems.push(`duplicate artifact ${artifact.id}`)
    seenArtifacts.add(artifact.id)
    if (!outputIds.has(artifact.id)) outputProblems.push(`unexpected artifact ${artifact.id}`)
  }
  const byId = new Map(artifacts.map(artifact => [artifact.id, artifact]))
  if (artifacts.length === 0) limitations.push({ code: 'fer.integrity.outputs-not-recomputed', detail: 'No output bytes were supplied to the verifier' })
  for (const output of receipt.outputs) {
    if (!/^sha256:[0-9a-f]{64}$/.test(output.digest)) outputProblems.push(`${output.id}: invalid digest`)
    const collected = byId.get(output.id)
    if (!collected) {
      if (artifacts.length > 0) incomplete.push(`missing artifact for ${output.id}`)
      continue
    }
    // The collected reference and the receipt must describe the same artifact.
    if (collected.id !== output.id) outputProblems.push(`${output.id}: artifact id differs`)
    if (collected.path !== output.path) outputProblems.push(`${output.id}: artifact path differs`)
    if (collected.bytes !== output.bytes) outputProblems.push(`${output.id}: artifact byte count differs`)
    if (collected.mediaType !== output.mediaType) outputProblems.push(`${output.id}: artifact mediaType differs`)
    if (collected.digest !== output.digest) outputProblems.push(`${output.id}: artifact digest differs`)
    if (sha256(collected.data) !== output.digest) outputProblems.push(`${output.id}: recomputed digest differs`)
    if (collected.data.length !== output.bytes) outputProblems.push(`${output.id}: recomputed byte count differs`)
  }
  for (const expected of request.expectedOutput?.paths ?? []) {
    if (!receipt.outputs.some(output => output.path === expected)) outputProblems.push(`missing expected output ${expected}`)
  }
  if (incomplete.length) limitations.push({ code: 'fer.integrity.outputs-incomplete', detail: incomplete.join('; ') })
  const outputDetail = [...outputProblems, ...incomplete].join('; ')
  checks.push(check('fer.check.output-digest/1',
    outputProblems.length ? 'FAIL' : incomplete.length || artifacts.length === 0 ? 'NOT_EVALUATED' : 'PASS',
    outputDetail || (artifacts.length ? undefined : 'Output bytes were not supplied')))

  // Egress policy must be the one the request asked for, not a widened default.
  checks.push(check('fer.check.egress-policy/1', isDeepStrictEqual(receipt.egress, request.egress) ? 'PASS' : 'FAIL',
    isDeepStrictEqual(receipt.egress, request.egress) ? undefined : `expected ${JSON.stringify(request.egress)}, got ${JSON.stringify(receipt.egress)}`))

  // Lifecycle: a terminal receipt must have an end and, for a completed command, an exit code.
  const lifecycleProblems: string[] = []
  if (!receipt.endedAt) lifecycleProblems.push('endedAt is missing')
  if (receipt.startedAt && receipt.endedAt && Date.parse(receipt.startedAt) > Date.parse(receipt.endedAt)) lifecycleProblems.push('startedAt is after endedAt')
  if (receipt.status === 'completed' && receipt.exitCode === undefined) lifecycleProblems.push('completed execution has no exitCode')
  checks.push(check('fer.check.lifecycle/1', lifecycleProblems.length ? 'FAIL' : 'PASS', lifecycleProblems.join('; ') || undefined))

  // Output bounds.
  const boundProblems: string[] = []
  const total = receipt.outputs.reduce((sum, output) => sum + output.bytes, 0)
  if (total > request.limits.maxOutputBytes) boundProblems.push(`outputs total ${total} exceeds ${request.limits.maxOutputBytes}`)
  checks.push(check('fer.check.output-bounds/1', boundProblems.length ? 'FAIL' : 'PASS', boundProblems.join('; ') || undefined))

  // Producer claims are compared to the independently computed facts, never trusted.
  const claims = new Map(receipt.producerClaims.claims.map(claim => [claim.checkId, claim]))
  const claimProblems: string[] = []
  const expectedExit = receipt.exitCode === 0 ? 'PASS' : 'FAIL'
  const exitClaim = claims.get('fer.claim.exit-code')
  if (!exitClaim) claimProblems.push('missing fer.claim.exit-code')
  else if (exitClaim.outcome !== expectedExit) claimProblems.push(`fer.claim.exit-code says ${exitClaim.outcome}, expected ${expectedExit}`)
  const expectedEgress = isDeepStrictEqual(receipt.egress, request.egress) ? 'PASS' : 'FAIL'
  const egressClaim = claims.get('fer.claim.egress-policy')
  if (!egressClaim) claimProblems.push('missing fer.claim.egress-policy')
  else if (egressClaim.outcome !== expectedEgress) claimProblems.push(`fer.claim.egress-policy says ${egressClaim.outcome}, expected ${expectedEgress}`)
  checks.push(check('fer.check.producer-claims/1', claimProblems.length ? 'FAIL' : claims.size ? 'PASS' : 'NOT_EVALUATED',
    claimProblems.join('; ') || (claims.size ? undefined : 'No producer claims')))

  const verdict = checks.some(item => item.outcome === 'FAIL') ? 'FAIL'
    : checks.some(item => item.outcome === 'NOT_EVALUATED') ? 'INCOMPLETE'
    : 'PASS'
  return { ferVersion: FER_VERSION, executionId: receipt.executionId, verdict, checks, limitations }
}