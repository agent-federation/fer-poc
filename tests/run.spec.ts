import { describe, expect, test } from 'bun:test'
import type { AdapterExecution, AdapterStatus, ArtifactStore, CollectedArtifact, ExecutionAdapter } from '../src/adapter.ts'
import type { ExecutionRequest } from '../src/contract.ts'
import { CleanupFailedError } from '../src/errors.ts'
import { runExecution } from '../src/run.ts'
import { InMemoryArtifactStore } from '../src/store.ts'
import { sampleRequest, sha256 } from './fixtures.ts'

class FakeAdapter implements ExecutionAdapter {
  readonly name = 'fake'
  terminated = 0
  failExec = false
  failTerminate = false
  terminateState: AdapterStatus['state'] = 'completed'
  lastTerminateSignal?: AbortSignal

  async create(request: ExecutionRequest, _store: ArtifactStore): Promise<AdapterExecution> {
    return {
      provider: 'fake',
      slug: 'fake/2x4',
      providerExecutionId: 'fake-1',
      request,
      createdAt: '2026-12-20T00:00:00.000Z',
      startedAt: '2026-12-20T00:00:01.000Z',
      egress: request.egress,
    }
  }

  async inspect(): Promise<AdapterStatus> {
    return { state: 'completed', startedAt: '2026-12-20T00:00:01.000Z', endedAt: '2026-12-20T00:00:02.000Z' }
  }

  async exec(): Promise<{ exitCode: number; stdout: string; stderr: string; durationMs: number }> {
    if (this.failExec) throw new Error('exec failed')
    return { exitCode: 0, stdout: 'done\n', stderr: '', durationMs: 100 }
  }

  async collect(): Promise<CollectedArtifact[]> {
    const data = new TextEncoder().encode('done\n')
    return [{ id: 'output:/tmp/fer/out.txt', path: '/tmp/fer/out.txt', mediaType: 'text/plain', bytes: data.length,
      digest: sha256('done\n'), data }]
  }

  async terminate(_execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus> {
    this.terminated += 1
    this.lastTerminateSignal = signal
    if (this.failTerminate) throw new Error('cleanup failed')
    return { state: this.terminateState, startedAt: '2026-12-20T00:00:01.000Z', endedAt: '2026-12-20T00:00:02.000Z',
      endReason: this.terminateState === 'completed' ? 'destroyed' : 'provider refused teardown' }
  }
}

describe('FER runner', () => {
  test('builds a passing receipt and terminates the execution', async () => {
    const adapter = new FakeAdapter()
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    const { receipt, report } = await runExecution(adapter, sampleRequest(), store)
    expect(adapter.terminated).toBe(1)
    expect(receipt.status).toBe('completed')
    expect(receipt.exitCode).toBe(0)
    expect(report.verdict).toBe('PASS')
  })

  test('terminates the execution when the command fails', async () => {
    const adapter = new FakeAdapter()
    adapter.failExec = true
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(runExecution(adapter, sampleRequest(), store)).rejects.toThrow('exec failed')
    expect(adapter.terminated).toBe(1)
  })

  test('cleans up with an independent signal after cancellation', async () => {
    const adapter = new FakeAdapter()
    adapter.failExec = true
    const controller = new AbortController()
    controller.abort()
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(runExecution(adapter, sampleRequest(), store, { signal: controller.signal })).rejects.toThrow('exec failed')
    expect(adapter.terminated).toBe(1)
    expect(adapter.lastTerminateSignal?.aborted).toBe(false)
  })

  test('does not confirm cleanup when terminate returns failed', async () => {
    const adapter = new FakeAdapter()
    adapter.failExec = true
    adapter.terminateState = 'failed'
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(runExecution(adapter, sampleRequest(), store)).rejects.toBeInstanceOf(CleanupFailedError)
    expect(adapter.terminated).toBe(1)
  })

  test('surfaces a cleanup failure instead of hiding it', async () => {
    const adapter = new FakeAdapter()
    adapter.failExec = true
    adapter.failTerminate = true
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(runExecution(adapter, sampleRequest(), store)).rejects.toBeInstanceOf(AggregateError)
    expect(adapter.terminated).toBe(1)
  })
})