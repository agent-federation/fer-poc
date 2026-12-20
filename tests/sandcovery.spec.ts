import { describe, expect, test } from 'bun:test'
import { CleanupFailedError } from '../src/errors.ts'
import { SandcoveryAdapter, SandcoveryError } from '../src/providers/sandcovery.ts'
import type { AdapterExecution } from '../src/adapter.ts'
import { InMemoryArtifactStore } from '../src/store.ts'
import { sampleRequest } from './fixtures.ts'

const sandbox = {
  id: 'sbx_1',
  status: 'running',
  provider: 'e2b',
  slug: 'e2b/2x4',
  created_at: '2026-12-20T00:00:00.000Z',
  started_at: '2026-12-20T00:00:01.000Z',
  ended_at: null,
  expires_at: '2026-12-20T00:05:00.000Z',
  egress: { mode: 'deny_all' },
  cost: { estimated_micro_usd: 1 },
  attempts: [],
  end_reason: null,
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const creatingSandbox = { ...sandbox, status: 'creating', provider: null, slug: null }
const failedSandbox = { ...sandbox, status: 'failed', end_reason: 'boot failed' }
const destroyedSandbox = { ...sandbox, status: 'destroyed', ended_at: '2026-12-20T00:00:02.000Z' }

/** A POST/GET/DELETE sequence for wait-running and abort tests. */
function pollingScenario(options: { get: () => Response; onGet?: () => void; delete?: () => Response }) {
  const calls: { method: string; url: string }[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ method, url })
    if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(creatingSandbox, 201)
    if (url.includes('/sandboxes/sbx_1') && method === 'GET') {
      options.onGet?.()
      return options.get()
    }
    if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return options.delete ? options.delete() : jsonResponse(destroyedSandbox)
    return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
  }) as unknown as typeof fetch
  return { fetchImpl, calls }
}

/** Minimal AbortSignal stand-in that exposes the registered listener count. */
class TrackingSignal {
  aborted = false
  private readonly listeners = new Set<() => void>()

  addEventListener(_type: string, listener: () => void): void {
    this.listeners.add(listener)
  }

  removeEventListener(_type: string, listener: () => void): void {
    this.listeners.delete(listener)
  }

  abort(): void {
    if (this.aborted) return
    this.aborted = true
    for (const listener of [...this.listeners]) listener()
  }

  get listenerCount(): number {
    return this.listeners.size
  }
}

describe('Sandcovery adapter', () => {
  test('always sends an explicit egress policy and cleans up a failed create', async () => {
    const calls: { method: string; url: string; body?: unknown; signal?: AbortSignal | null; idempotencyKey?: string }[] = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      const headers = new Headers(init?.headers)
      calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        signal: init?.signal, idempotencyKey: headers.get('Idempotency-Key') ?? undefined })
      if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(sandbox, 201)
      if (url.includes('/files/content') && method === 'PUT') return jsonResponse({ error: 'invalid_request', message: 'upload refused' }, 400)
      if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return jsonResponse({ ...sandbox, status: 'destroyed', ended_at: '2026-12-20T00:00:02.000Z' })
      return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
    }) as unknown as typeof fetch

    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toBeInstanceOf(SandcoveryError)

    const post = calls.find(call => call.method === 'POST')
    expect(post?.body).toMatchObject({ egress: { mode: 'deny_all' }, slug: 'e2b/2x4' })
    const deletion = calls.find(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))
    expect(deletion).toBeDefined()
    expect(deletion?.signal?.aborted).toBe(false)
  })

  test('cleans up when a created sandbox has no provider or slug', async () => {
    const calls: { method: string; url: string }[] = []
    const missing = { ...sandbox, provider: null, slug: null }
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url })
      if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(missing, 201)
      if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return jsonResponse({ ...sandbox, status: 'destroyed', ended_at: '2026-12-20T00:00:02.000Z' })
      return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
    }) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toMatchObject({ code: 'provider_missing' })
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('recovers with the same idempotency key without uploading inputs', async () => {
    const calls: { method: string; url: string; idempotencyKey?: string }[] = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      calls.push({ method: init?.method ?? 'GET', url: String(input), idempotencyKey: headers.get('Idempotency-Key') ?? undefined })
      return jsonResponse(sandbox, 201)
    }) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    const execution = await adapter.recover(sampleRequest(), store)
    expect(execution?.providerExecutionId).toBe('sbx_1')
    expect(calls.filter(call => call.method === 'POST')).toHaveLength(1)
    expect(calls.some(call => call.method === 'PUT')).toBe(false)
    expect(calls[0]?.idempotencyKey).toBe('exec-1')
  })

  test('cleans up the original id when waitRunning reports failed', async () => {
    const { fetchImpl, calls } = pollingScenario({ get: () => jsonResponse(failedSandbox) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 1 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toMatchObject({ code: 'create_failed' })
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('fails cleanup when waitRunning failed and DELETE is unsuccessful', async () => {
    const { fetchImpl, calls } = pollingScenario({ get: () => jsonResponse(failedSandbox),
      delete: () => jsonResponse({ error: 'server_error', message: 'delete failed' }, 500) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 1 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toBeInstanceOf(CleanupFailedError)
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('removes the polling listener when the timer completes normally', async () => {
    const signal = new TrackingSignal()
    let gets = 0
    const { fetchImpl } = pollingScenario({ get: () => jsonResponse(gets++ === 0 ? creatingSandbox : sandbox) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 1 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await adapter.recover(sampleRequest(), store, signal as unknown as AbortSignal)
    expect(gets).toBe(2)
    expect(signal.listenerCount).toBe(0)
  })

  test('cleans up by id when the caller aborts during polling sleep', async () => {
    const controller = new AbortController()
    const { fetchImpl, calls } = pollingScenario({ get: () => jsonResponse(creatingSandbox),
      onGet: () => setTimeout(() => controller.abort(), 10) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 100 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store, controller.signal)).rejects.toThrow('Aborted')
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('removes the polling listener when the caller aborts', async () => {
    const signal = new TrackingSignal()
    const { fetchImpl, calls } = pollingScenario({ get: () => jsonResponse(creatingSandbox),
      onGet: () => setTimeout(() => signal.abort(), 10) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 100 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store, signal as unknown as AbortSignal)).rejects.toThrow('Aborted')
    expect(signal.listenerCount).toBe(0)
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('returns CleanupFailedError when abort cleanup is not confirmed', async () => {
    const controller = new AbortController()
    const { fetchImpl, calls } = pollingScenario({ get: () => jsonResponse(creatingSandbox),
      onGet: () => setTimeout(() => controller.abort(), 10),
      delete: () => jsonResponse({ error: 'server_error', message: 'delete failed' }, 500) })
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl, pollIntervalMs: 100 })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store, controller.signal)).rejects.toBeInstanceOf(CleanupFailedError)
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('does not confirm a create cleanup that still reports destroying', async () => {
    const calls: { method: string; url: string }[] = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url })
      if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(sandbox, 201)
      if (url.includes('/files/content') && method === 'PUT') return jsonResponse({ error: 'invalid_request', message: 'upload refused' }, 400)
      if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return jsonResponse({ ...sandbox, status: 'destroying' })
      return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
    }) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toBeInstanceOf(CleanupFailedError)
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })

  test('surfaces a create cleanup failure', async () => {
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(sandbox, 201)
      if (url.includes('/files/content') && method === 'PUT') return jsonResponse({ error: 'invalid_request', message: 'upload refused' }, 400)
      if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return jsonResponse({ error: 'server_error', message: 'delete failed' }, 500)
      return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
    }) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toBeInstanceOf(AggregateError)
  })

  test('rejects environment variables outside the allowlist before creating', async () => {
    let calls = 0
    const fetchImpl = (async () => { calls += 1; return jsonResponse(sandbox, 201) }) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest({ env: { SECRET_TOKEN: 'x' } }), store)).rejects.toMatchObject({ code: 'env_not_allowed' })
    expect(calls).toBe(0)
  })

  test('streams an output and cancels the read when the byte limit is exceeded', async () => {
    let cancelled = false
    const fetchImpl = (async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(10))
        controller.enqueue(new Uint8Array(10))
        controller.close()
      },
      cancel() { cancelled = true },
    }), { status: 200, headers: { 'content-type': 'text/plain' } })) as unknown as typeof fetch
    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const request = sampleRequest()
    const execution: AdapterExecution = {
      provider: 'e2b', slug: 'e2b/2x4', providerExecutionId: 'sbx_1', request,
      createdAt: '2026-12-20T00:00:00.000Z', egress: { mode: 'deny_all' },
    }
    await expect(adapter.collect(execution, ['/tmp/fer/big.txt'], 5)).rejects.toMatchObject({ code: 'output_too_large' })
    expect(cancelled).toBe(true)
  })
})