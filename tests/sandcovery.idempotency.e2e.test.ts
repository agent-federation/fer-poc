import { describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'

const apiKey = process.env.SANDCOVERY_API_KEY
const e2e = apiKey ? test : test.skip
const base = 'https://www.sandcovery.com/api/v1'

interface Sandbox { id: string; status: string; created_at: string }

async function create(key: string, idempotencyKey: string): Promise<{ status: number; body: Sandbox }> {
  const response = await fetch(`${base}/sandboxes`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ slug: 'e2b/2x4', ttl_seconds: 120, egress: { mode: 'deny_all' } }),
    signal: AbortSignal.timeout(60_000),
  })
  return { status: response.status, body: await response.json() as Sandbox }
}

async function destroy(key: string, id: string): Promise<void> {
  await fetch(`${base}/sandboxes/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(30_000) }).catch(() => undefined)
}

describe('Sandcovery idempotency', () => {
  e2e('returns the same sandbox for an identical create retry', async () => {
    const idempotencyKey = `fer-idem-${randomUUID()}`
    const ids = new Set<string>()
    try {
      const first = await create(apiKey!, idempotencyKey)
      expect(first.status).toBe(201)
      ids.add(first.body.id)
      const second = await create(apiKey!, idempotencyKey)
      expect([200, 201]).toContain(second.status)
      ids.add(second.body.id)
      expect(second.body.id).toBe(first.body.id)
      expect(second.body.created_at).toBe(first.body.created_at)
    } finally {
      for (const id of ids) await destroy(apiKey!, id)
    }
  }, 120_000)
})
