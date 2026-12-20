import { describe, expect, test } from 'bun:test'
import { SandcoveryAdapter, SandcoveryError } from '../src/providers/sandcovery.ts'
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

describe('Sandcovery adapter', () => {
  test('always sends an explicit egress policy and cleans up a failed create', async () => {
    const calls: { method: string; url: string; body?: unknown }[] = []
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      const method = init?.method ?? 'GET'
      calls.push({ method, url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined })
      if (url.endsWith('/sandboxes') && method === 'POST') return jsonResponse(sandbox, 201)
      if (url.includes('/files/content') && method === 'PUT') return jsonResponse({ error: 'invalid_request', message: 'upload refused' }, 400)
      if (url.includes('/sandboxes/sbx_1') && method === 'DELETE') return jsonResponse({ ...sandbox, status: 'destroyed', ended_at: '2026-12-20T00:00:02.000Z' })
      return jsonResponse({ error: 'not_found', message: 'not found' }, 404)
    }) as typeof fetch

    const adapter = new SandcoveryAdapter({ apiKey: 'test', fetch: fetchImpl })
    const store = new InMemoryArtifactStore({ 'input:hello': new TextEncoder().encode('hello\n') })
    await expect(adapter.create(sampleRequest(), store)).rejects.toBeInstanceOf(SandcoveryError)

    const post = calls.find(call => call.method === 'POST')
    expect(post?.body).toMatchObject({ egress: { mode: 'deny_all' }, slug: 'e2b/2x4' })
    expect(calls.some(call => call.method === 'DELETE' && call.url.includes('/sandboxes/sbx_1'))).toBe(true)
  })
})