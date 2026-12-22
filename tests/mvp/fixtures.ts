/** Shared M0–M1 fixtures. Not a test file: bun test does not pick it up. */
import type { CollectedArtifact } from '../../src/adapter.ts'
import type {
  MvpArtifact,
  MvpError,
  MvpReceipt,
  MvpResult,
  MvpVerificationReport,
} from '../../src/mvp/response.ts'
import type { TerminationResult } from '../../src/mvp/termination.ts'
import { MVP_VERSION } from '../../src/mvp/version.ts'
import { verifyExecution } from '../../src/verifier.ts'
import { sampleReceipt, sampleRequest, sha256 } from '../fixtures.ts'

export const NOW = '2026-12-22T00:00:00.000Z'
export const REQUEST_DIGEST = sha256('request-line')

/** A sandbox path that is not a publicly writable host directory. */
const SANDBOX = '/sandbox/fer'
const INPUT_PATH = `${SANDBOX}/input.txt`
const OUTPUT_PATH = `${SANDBOX}/out.txt`

const artifactBytes = new TextEncoder().encode('done\n')

export const collectedArtifacts: CollectedArtifact[] = [{
  id: `output:${OUTPUT_PATH}`,
  path: OUTPUT_PATH,
  mediaType: 'text/plain',
  bytes: artifactBytes.length,
  digest: sha256('done\n'),
  data: artifactBytes,
}]

export const mvpArtifacts: MvpArtifact[] = collectedArtifacts.map(({ data, ...ref }) => ({
  ...ref,
  encoding: 'base64',
  data: Buffer.from(data).toString('base64'),
}))

export const executionReceipt = sampleReceipt({
  createdAt: NOW,
  startedAt: NOW,
  endedAt: NOW,
  outputs: sampleReceipt().outputs.map(output => ({ ...output, id: `output:${OUTPUT_PATH}`, path: OUTPUT_PATH })),
})

const baseRequest = sampleRequest()
const sandboxRequest = sampleRequest({
  cwd: SANDBOX,
  inputs: baseRequest.inputs.map(input => ({ ...input, path: INPUT_PATH })),
  expectedOutput: { paths: [OUTPUT_PATH] },
})

export const ferReport: MvpVerificationReport = verifyExecution(sandboxRequest, executionReceipt, collectedArtifacts)

export const confirmedTermination: TerminationResult = {
  cleanup: 'confirmed',
  basis: 'provider-destroyed',
  providerState: { state: 'completed', startedAt: NOW, endedAt: NOW, endReason: 'destroyed' },
}

export const ambiguous404: TerminationResult = {
  cleanup: 'unknown',
  basis: 'ambiguous-404',
  detail: 'HTTP 404',
}

export const failedTermination: TerminationResult = {
  cleanup: 'failed',
  basis: 'provider-refused',
  detail: 'delete is not permitted',
}

export function mvpReceipt(overrides: Partial<MvpReceipt> = {}): MvpReceipt {
  return {
    mvpVersion: MVP_VERSION,
    requestDigest: REQUEST_DIGEST,
    identity: { adapterId: 'sandcovery', backendProvider: 'e2b', placement: { slug: 'e2b/2x4' } },
    execution: executionReceipt,
    workload: { status: 'completed', exitCode: 0, startedAt: NOW, endedAt: NOW, durationMs: 1000 },
    termination: confirmedTermination,
    usage: {
      commandDurationMs: 1000,
      wallMs: 2000,
      outputBytes: artifactBytes.length,
      costSource: 'unavailable',
    },
    ...overrides,
  }
}

export function mvpResult(overrides: Partial<MvpResult> = {}): MvpResult {
  return {
    mvpVersion: MVP_VERSION,
    kind: 'result',
    executionId: 'exec-1',
    requestDigest: REQUEST_DIGEST,
    receipt: mvpReceipt(),
    report: ferReport,
    artifacts: mvpArtifacts,
    ...overrides,
  }
}

export function mvpError(overrides: Partial<MvpError> = {}): MvpError {
  return {
    mvpVersion: MVP_VERSION,
    kind: 'error',
    executionId: 'exec-1',
    requestDigest: REQUEST_DIGEST,
    code: 'cleanup_unknown',
    message: 'teardown outcome unknown',
    partial: { receipt: mvpReceipt({ termination: ambiguous404 }), report: ferReport, artifacts: mvpArtifacts },
    lifecycle: { phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' },
    ...overrides,
  }
}
