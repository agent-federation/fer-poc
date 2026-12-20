import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AmbiguousCreateError, CleanupFailedError } from '../src/errors.ts'
import { JsonLifecycleStore, reconcilePending } from '../src/lifecycle.ts'
import { runExecution } from '../src/run.ts'
import { InMemoryArtifactStore } from '../src/store.ts'
import { FakeExecutionAdapter } from '../src/testing/fake-adapter.ts'
import { sampleRequest } from './fixtures.ts'

const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))) })

async function fixture(overrides: Parameters<typeof sampleRequest>[0] = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'fer-lifecycle-'))
  dirs.push(dir)
  const lifecycle = new JsonLifecycleStore(join(dir, 'lifecycle.json'))
  const artifacts = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
  const request = sampleRequest({ executionId: 'exec-lifecycle', taskId: 'task-lifecycle', ...overrides })
  return { dir, lifecycle, artifacts, request }
}

describe('FER lifecycle reconciliation', () => {
  test('records cleanup_unknown after a lost create response and recovers the live resource', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'found' })

    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(AmbiguousCreateError)
    expect(await lifecycle.get(request.executionId)).toMatchObject({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    expect(adapter.liveResources()).toHaveLength(1)

    const [result] = await reconcilePending(adapter, lifecycle, artifacts)
    expect(result?.outcome).toBe('recovered')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ phase: 'reconciled', cleanup: 'cleanup_confirmed' })
    expect(adapter.liveResources()).toHaveLength(0)
  })

  test('bounds an unrecoverable resource and never claims it was destroyed', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'not_found' })

    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(AmbiguousCreateError)
    await reconcilePending(adapter, lifecycle, artifacts, { maxAttempts: 2 })
    expect((await lifecycle.get(request.executionId))?.attempts).toBe(1)
    await reconcilePending(adapter, lifecycle, artifacts, { maxAttempts: 2 })
    expect((await lifecycle.get(request.executionId))?.attempts).toBe(2)
    const third = await reconcilePending(adapter, lifecycle, artifacts, { maxAttempts: 2 })
    expect(third[0]?.outcome).toBe('skipped')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ cleanup: 'cleanup_unknown' })
    expect(adapter.liveResources()).toHaveLength(1)
  })

  test('uses an independent signal for reconciliation teardown', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'found' })
    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(AmbiguousCreateError)

    const controller = new AbortController()
    controller.abort()
    const [result] = await reconcilePending(adapter, lifecycle, artifacts, { signal: controller.signal })
    expect(result?.outcome).toBe('recovered')
    expect(adapter.lastTerminateSignal?.aborted).toBe(false)
  })

  test('reports cleanup_failed when teardown cannot be confirmed', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'found', terminate: 'fail' })

    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(AmbiguousCreateError)
    const [result] = await reconcilePending(adapter, lifecycle, artifacts)
    expect(result?.outcome).toBe('failed')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ cleanup: 'cleanup_failed' })
    expect(adapter.liveResources()).toHaveLength(1)
  })

  test('expires an old record without making a destroy claim', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'found' })

    await expect(runExecution(adapter, request, artifacts, { lifecycle, lifecycleDeadlineMs: 1_000 })).rejects.toBeInstanceOf(AmbiguousCreateError)
    const later = new Date(Date.now() + 60_000)
    const [result] = await reconcilePending(adapter, lifecycle, artifacts, { now: later })
    expect(result?.outcome).toBe('expired')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ cleanup: 'cleanup_unknown', lastError: 'reconciliation deadline expired' })
    expect(adapter.liveResources()).toHaveLength(1)
  })

  test('persists the ambiguous state across store instances', async () => {
    const { dir, lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'lost_response', recover: 'found' })
    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(AmbiguousCreateError)

    const reopened = new JsonLifecycleStore(join(dir, 'lifecycle.json'))
    expect(await reopened.get(request.executionId)).toMatchObject({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
  })

  test('marks cleanup_failed when adapter create cannot confirm cleanup', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter()
    adapter.create = async () => { throw new CleanupFailedError([new Error('create failed'), new Error('cleanup failed')]) }
    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toBeInstanceOf(CleanupFailedError)
    expect(await lifecycle.get(request.executionId)).toMatchObject({ phase: 'cleanup_unknown', cleanup: 'cleanup_failed' })
  })

  test('marks a non-ambiguous create failure as cleanup_confirmed', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'fail' })
    await expect(runExecution(adapter, request, artifacts, { lifecycle })).rejects.toThrow('fake create failed')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ phase: 'failed', cleanup: 'cleanup_confirmed' })
  })

  test('marks a successful execution as cleanup_confirmed', async () => {
    const { lifecycle, artifacts, request } = await fixture()
    const adapter = new FakeExecutionAdapter({ create: 'success' })
    const { report } = await runExecution(adapter, request, artifacts, { lifecycle })
    expect(report.verdict).toBe('PASS')
    expect(await lifecycle.get(request.executionId)).toMatchObject({ phase: 'completed', cleanup: 'cleanup_confirmed' })
    expect(adapter.liveResources()).toHaveLength(0)
  })
})