import { describe, expect, test } from 'bun:test'
import { SandcoveryAdapter } from '../src/providers/sandcovery.ts'
import { runExecution } from '../src/run.ts'
import { InMemoryArtifactStore } from '../src/store.ts'
import { FER_VERSION } from '../src/contract.ts'
import { createHash } from 'node:crypto'

const apiKey = process.env.SANDCOVERY_API_KEY
const e2e = apiKey ? test : test.skip
const sha256 = (bytes: Uint8Array): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

describe('Sandcovery E2B end-to-end', () => {
  e2e('runs a bounded command with deny_all and verifies the receipt', async () => {
    const input = new TextEncoder().encode('hello from FER\n')
    const request = {
      ferVersion: FER_VERSION,
      executionId: `fer-e2e-${Date.now()}`,
      taskId: 'fer-e2e-task',
      policyVersion: 'fer-poc-0',
      inputs: [{ id: 'input:hello', path: '/tmp/fer/input.txt', digest: sha256(input), bytes: input.length, mediaType: 'text/plain' }],
      command: 'cat /tmp/fer/input.txt; if curl -fsS --max-time 5 http://example.com >/dev/null 2>&1; then echo EGRESS_OPEN > /tmp/fer/egress.txt; else echo EGRESS_BLOCKED > /tmp/fer/egress.txt; fi; echo done > /tmp/fer/out.txt',
      cwd: '/tmp/fer',
      limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65536 },
      egress: { mode: 'deny_all' as const },
      placement: { slug: 'e2b/2x4' },
      expectedOutput: { paths: ['/tmp/fer/egress.txt', '/tmp/fer/out.txt'] },
    }
    const adapter = new SandcoveryAdapter({ apiKey: apiKey! })
    const store = new InMemoryArtifactStore({ 'input:hello': input })
    const { receipt, report, artifacts } = await runExecution(adapter, request, store)

    expect(receipt.provider).toBe('e2b')
    expect(receipt.status).toBe('completed')
    expect(receipt.exitCode).toBe(0)
    expect(report.verdict).toBe('PASS')
    expect(receipt.egress).toEqual({ mode: 'deny_all' })

    const egress = artifacts.find(artifact => artifact.path === '/tmp/fer/egress.txt')
    expect(new TextDecoder().decode(egress?.data)).toBe('EGRESS_BLOCKED\n')
    const out = artifacts.find(artifact => artifact.path === '/tmp/fer/out.txt')
    expect(new TextDecoder().decode(out?.data)).toBe('done\n')
  }, 180_000)
})