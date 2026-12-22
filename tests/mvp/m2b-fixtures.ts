/** Shared M2b fixtures. Not a test file: bun test does not pick it up. */
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ArtifactStore } from '../../src/adapter.ts'
import { ExecutionRequestSchema, type ExecutionRequest } from '../../src/contract.ts'
import { sha256Digest, utf8 } from '../../src/mvp/digest.ts'
import type { SecretSource } from '../../src/mvp/m2b/secrets.ts'
import type { SandboxRecord } from '../../src/mvp/m2b/types.ts'

export const FIXED_NOW = '2026-01-01T00:00:00.000Z'
export const EXPIRES_AT = '2026-01-01T00:05:00.000Z'
export const SANDBOX_ID = 'sbx-m2b-1'
export const SLUG = 'test/2x4'
export const IMAGE = 'registry.example/fer-test:1'
export const INPUT_PATH = '/sandbox/fer/input.txt'
export const OUTPUT_PATH = '/sandbox/fer/out.txt'
export const INPUT_TEXT = 'm2b-synthetic-001\n'

/**
 * A runtime sentinel, never a committed credential. Each test gets a fresh
 * value, so a leak assertion cannot pass against a stale fixture.
 */
export const runtimeSecret = (): string => `fer-test-sentinel-${randomUUID()}`

export class TestSecretSource implements SecretSource {
  readonly kind = 'file' as const
  constructor(readonly value: string = runtimeSecret()) {}
  describe(): string {
    return 'test:runtime-sentinel'
  }
  async read(): Promise<string> {
    return this.value
  }
}

export interface RequestOverrides {
  executionId?: string
  inputText?: string
  egress?: ExecutionRequest['egress']
  placement?: ExecutionRequest['placement']
  image?: string
  env?: ExecutionRequest['env']
  maxOutputBytes?: number
}

export function executionRequest(overrides: RequestOverrides = {}): ExecutionRequest {
  const inputBytes = utf8(overrides.inputText ?? INPUT_TEXT)
  return ExecutionRequestSchema.parse({
    ferVersion: '0.1',
    executionId: overrides.executionId ?? 'exec-m2b-1',
    taskId: 'task-m2b-1',
    policyVersion: 'fer-mvp-0',
    inputs: [{
      id: 'input:m2b',
      path: INPUT_PATH,
      digest: sha256Digest(inputBytes),
      bytes: inputBytes.length,
      mediaType: 'text/plain',
    }],
    command: 'sha256sum /sandbox/fer/input.txt > /sandbox/fer/out.txt',
    cwd: '/sandbox/fer',
    ...(overrides.env ? { env: overrides.env } : {}),
    ...(overrides.image ? { image: overrides.image } : {}),
    limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: overrides.maxOutputBytes ?? 65536 },
    egress: overrides.egress ?? { mode: 'deny_all' },
    ...(overrides.placement === undefined ? { placement: { slug: SLUG } } : { placement: overrides.placement }),
    expectedOutput: { paths: [OUTPUT_PATH] },
  })
}

export function memoryStore(inputText = INPUT_TEXT): ArtifactStore {
  const bytes = utf8(inputText)
  return {
    read: async id => {
      if (id !== 'input:m2b') throw new Error(`unknown input ${id}`)
      return bytes
    },
  }
}

export function sandbox(overrides: Partial<SandboxRecord> = {}): SandboxRecord {
  return {
    id: SANDBOX_ID,
    status: 'running',
    provider: 'sandcovery',
    slug: SLUG,
    created_at: FIXED_NOW,
    started_at: FIXED_NOW,
    ended_at: null,
    expires_at: EXPIRES_AT,
    egress: { mode: 'deny_all' },
    cost: { estimated_micro_usd: 120, hourly_micro_usd: 1_440_000, rate_card_version: 'rc-1' },
    attempts: [{ attempt: 1 }],
    end_reason: null,
    ...overrides,
  }
}

export interface RecordedCall {
  method: string
  url: string
  headers: Headers
  body?: string
  signal?: AbortSignal
  redirect?: RequestInit['redirect']
}

export type FakeHandler = (call: RecordedCall) => Response | Promise<Response>

export interface FakeFetch {
  fetch: typeof fetch
  calls: RecordedCall[]
}

/** In-memory fetch: no socket is opened and every call is recorded. */
export function fakeFetch(handler: FakeHandler): FakeFetch {
  const calls: RecordedCall[] = []
  const impl = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const headers = new Headers(init?.headers)
    let body: string | undefined
    if (init?.body !== undefined) {
      body = typeof init.body === 'string'
        ? init.body
        : init.body instanceof Uint8Array
          ? new TextDecoder().decode(init.body)
          : String(init.body)
    }
    const call: RecordedCall = {
      method: init?.method ?? 'GET',
      url,
      headers,
      ...(body === undefined ? {} : { body }),
      ...(init?.signal ? { signal: init.signal } : {}),
      ...(init?.redirect ? { redirect: init.redirect } : {}),
    }
    calls.push(call)
    return handler(call)
  }) as typeof fetch
  return { fetch: impl, calls }
}

export const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

export const errorResponse = (status: number, error: string, message = 'provider error'): Response =>
  jsonResponse({ error, message }, status)

export const textResponse = (
  body: string,
  status = 200,
  headers: Record<string, string> = {},
): Response => new Response(body, { status, headers })

/** Route by `${method} ${pathname}`; an unexpected route is a loud 500. */
export function router(routes: Record<string, (call: RecordedCall) => Response | Promise<Response>>): FakeHandler {
  return call => {
    const path = new URL(call.url).pathname
    const route = routes[`${call.method} ${path}`]
    if (!route) return errorResponse(500, 'internal', `unexpected route ${call.method} ${path}`)
    return route(call)
  }
}

const tempDirs: string[] = []

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fer-m2b-'))
  tempDirs.push(dir)
  return dir
}
