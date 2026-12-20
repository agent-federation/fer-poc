import { createHash } from 'node:crypto'
import { FER_VERSION, type ExecutionReceipt, type ExecutionRequest } from '../src/contract.ts'

export const sha256 = (text: string): string => `sha256:${createHash('sha256').update(text).digest('hex')}`

export function sampleRequest(overrides: Partial<ExecutionRequest> = {}): ExecutionRequest {
  return {
    ferVersion: FER_VERSION,
    executionId: 'exec-1',
    taskId: 'task-1',
    policyVersion: 'fer-poc-0',
    inputs: [{ id: 'input:hello', path: '/tmp/fer/input.txt', digest: sha256('hello\n'), bytes: 6, mediaType: 'text/plain' }],
    command: 'cat /tmp/fer/input.txt',
    cwd: '/tmp/fer',
    limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65536 },
    egress: { mode: 'deny_all' },
    placement: { slug: 'e2b/2x4' },
    expectedOutput: { paths: ['/tmp/fer/out.txt'] },
    ...overrides,
  }
}

export function sampleReceipt(overrides: Partial<ExecutionReceipt> = {}): ExecutionReceipt {
  const now = '2026-12-20T00:00:00.000Z'
  return {
    ferVersion: FER_VERSION,
    executionId: 'exec-1',
    taskId: 'task-1',
    status: 'completed',
    provider: 'e2b',
    slug: 'e2b/2x4',
    providerExecutionId: 'sbx_1',
    createdAt: now,
    startedAt: now,
    endedAt: now,
    exitCode: 0,
    durationMs: 1000,
    egress: { mode: 'deny_all' },
    inputDigests: { 'input:hello': sha256('hello\n') },
    outputs: [{ id: 'output:/tmp/fer/out.txt', path: '/tmp/fer/out.txt', digest: sha256('done\n'), bytes: 5, mediaType: 'text/plain' }],
    producerClaims: {
      checkerId: 'fer-poc.test',
      checkerVersion: '0.1.0',
      claims: [
        { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
        { checkId: 'fer.claim.egress-policy', outcome: 'PASS' },
      ],
    },
    ...overrides,
  }
}