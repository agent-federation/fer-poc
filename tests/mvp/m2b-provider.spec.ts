import { describe, expect, test } from 'bun:test'
import type { AdapterExecution } from '../../src/adapter.ts'
import { AmbiguousCreateError } from '../../src/errors.ts'
import { sha256Digest, utf8 } from '../../src/mvp/digest.ts'
import {
  M2bAmbiguousCreateError,
  M2bArtifactError,
  M2bConfigError,
  M2bCreateError,
  M2bExecError,
  SandcoveryApiError,
} from '../../src/mvp/m2b/errors.ts'
import {
  SandcoveryProvider,
  type SandcoveryProviderOptions,
} from '../../src/mvp/m2b/sandcovery-provider.ts'
import {
  errorResponse,
  executionRequest,
  EXPIRES_AT,
  fakeFetch,
  FIXED_NOW,
  IMAGE,
  jsonResponse,
  memoryStore,
  OUTPUT_PATH,
  router,
  SANDBOX_ID,
  sandbox,
  SLUG,
  TestSecretSource,
  textResponse,
  type FakeHandler,
  type RecordedCall,
} from './m2b-fixtures.ts'

const CREATE = 'POST /api/v1/sandboxes'
const GET_ONE = `GET /api/v1/sandboxes/${SANDBOX_ID}`
const DELETE_ONE = `DELETE /api/v1/sandboxes/${SANDBOX_ID}`
const EXEC = `POST /api/v1/sandboxes/${SANDBOX_ID}/exec`
const FILES = `GET /api/v1/sandboxes/${SANDBOX_ID}/files`
const FILE_CONTENT = `GET /api/v1/sandboxes/${SANDBOX_ID}/files/content`
const UPLOAD = `PUT /api/v1/sandboxes/${SANDBOX_ID}/files/content`

type ProviderOptions = Partial<Omit<SandcoveryProviderOptions, 'slug' | 'image' | 'secret' | 'fetch'>>

function setup(handler: FakeHandler, options: ProviderOptions = {}) {
  const http = fakeFetch(handler)
  const secret = new TestSecretSource()
  const provider = new SandcoveryProvider({
    slug: SLUG,
    image: IMAGE,
    secret,
    fetch: http.fetch,
    pollIntervalMs: 1,
    waitTimeoutMs: 50,
    cleanupTimeoutMs: 50,
    clientTimeoutMs: 200,
    ...options,
  })
  return { provider, http, secret, request: executionRequest(), store: memoryStore() }
}

function executionOf(request = executionRequest()): AdapterExecution {
  return {
    provider: 'sandcovery',
    slug: SLUG,
    providerExecutionId: SANDBOX_ID,
    request,
    createdAt: FIXED_NOW,
    expiresAt: EXPIRES_AT,
    egress: { mode: 'deny_all' },
  }
}

async function terminateWith(handler: FakeHandler, signal?: AbortSignal) {
  const env = setup(handler)
  const result = await env.provider.terminate(executionOf(), signal)
  return { ...env, result }
}

const createSuccessRoutes = (overrides: Record<string, (call: RecordedCall) => Response | Promise<Response>> = {}) => router({
  [CREATE]: () => jsonResponse(sandbox({ status: 'creating' }), 201),
  [GET_ONE]: () => jsonResponse(sandbox()),
  [UPLOAD]: () => new Response('', { status: 200 }),
  ...overrides,
})

describe('M2b Sandcovery provider: create', () => {
  test('declares only implemented capabilities', () => {
    const { provider } = setup(() => jsonResponse({}))
    expect(provider.capabilities).toEqual({
      id: 'sandcovery',
      termination: 'provider-status',
      cost: 'provider-reported',
      recoverBy: 'unsupported',
    })
  })

  test('sends explicit deny_all, TTL, slug, image and the execution id as idempotency key', async () => {
    const { provider, http, secret, request, store } = setup(createSuccessRoutes())
    const execution = await provider.create(request, store)

    expect(execution.providerExecutionId).toBe(SANDBOX_ID)
    expect(execution.expiresAt).toBe(EXPIRES_AT)
    expect(execution.cost).toEqual({
      estimatedMicroUsd: 120,
      hourlyMicroUsd: 1_440_000,
      rateCardVersion: 'rc-1',
    })
    expect(execution.attempts).toEqual([{ attempt: 1 }])
    expect(execution.egress).toEqual({ mode: 'deny_all' })

    const create = http.calls.find(call => call.method === 'POST' && new URL(call.url).pathname.endsWith('/sandboxes'))!
    expect(JSON.parse(create.body!)).toEqual({
      slug: SLUG,
      ttl_seconds: 300,
      egress: { mode: 'deny_all' },
      image: IMAGE,
    })
    expect(create.headers.get('idempotency-key')).toBe(request.executionId)
    // The key is an Authorization header only: never in the body and never forwarded to the sandbox.
    expect(create.body).not.toContain(secret.value)
    expect(JSON.parse(create.body!)).not.toHaveProperty('env')
    expect(create.headers.get('authorization')).toBe(`Bearer ${secret.value}`)
  })

  test('omits image when the trusted configuration selects the provider default', async () => {
    const http = fakeFetch(createSuccessRoutes())
    const secret = new TestSecretSource()
    const provider = new SandcoveryProvider({
      slug: SLUG,
      secret,
      fetch: http.fetch,
      pollIntervalMs: 1,
      waitTimeoutMs: 50,
      cleanupTimeoutMs: 50,
      clientTimeoutMs: 200,
    })
    const request = executionRequest()
    await provider.create(request, memoryStore())
    const create = http.calls.find(call => call.method === 'POST' && new URL(call.url).pathname.endsWith('/sandboxes'))!
    expect(JSON.parse(create.body!)).toEqual({
      slug: SLUG,
      ttl_seconds: 300,
      egress: { mode: 'deny_all' },
    })
    expect(create.body).not.toContain('"image"')
  })

  test('sends template_id and no image when a template is configured', async () => {
    const http = fakeFetch(createSuccessRoutes())
    const provider = new SandcoveryProvider({
      slug: SLUG,
      templateId: 'tpl_test',
      secret: new TestSecretSource(),
      fetch: http.fetch,
      pollIntervalMs: 1,
      waitTimeoutMs: 50,
      cleanupTimeoutMs: 50,
      clientTimeoutMs: 200,
    })
    await provider.create(executionRequest(), memoryStore())
    const create = http.calls.find(call => call.method === 'POST' && new URL(call.url).pathname.endsWith('/sandboxes'))!
    expect(JSON.parse(create.body!)).toEqual({
      slug: SLUG,
      ttl_seconds: 300,
      egress: { mode: 'deny_all' },
      template_id: 'tpl_test',
    })
    expect(create.body).not.toContain('"image"')
  })

  test('refuses an image and a template configured together', () => {
    expect(() => new SandcoveryProvider({
      slug: SLUG,
      image: IMAGE,
      templateId: 'tpl_test',
      secret: new TestSecretSource(),
      fetch: fakeFetch(createSuccessRoutes()).fetch,
    })).toThrow('not both')
  })

  test('refuses a request image when the trusted configuration uses the provider default', async () => {
    const http = fakeFetch(createSuccessRoutes())
    const provider = new SandcoveryProvider({
      slug: SLUG,
      secret: new TestSecretSource(),
      fetch: http.fetch,
      pollIntervalMs: 1,
      waitTimeoutMs: 50,
      cleanupTimeoutMs: 50,
      clientTimeoutMs: 200,
    })
    const request = executionRequest({ image: 'other:latest' })
    const error = await provider.create(request, memoryStore()).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error.message).toContain('provider default image')
    expect(http.calls).toHaveLength(0)
  })

  test('refuses a request image that differs from the configured image', async () => {
    const { provider, http, store } = setup(createSuccessRoutes())
    const request = executionRequest({ image: 'other:latest' })
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error.message).toContain('does not match the trusted configured image')
    expect(http.calls).toHaveLength(0)
  })

  test('a 503 unavailable is an ambiguous create, classified by code', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => errorResponse(503, 'unavailable', 'the call was cut off'),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bAmbiguousCreateError)
    expect(error).toBeInstanceOf(AmbiguousCreateError)
  })

  test('a 503 no_provider_available is a documented refusal, not ambiguous', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => errorResponse(503, 'no_provider_available', 'nothing can serve this'),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error).not.toBeInstanceOf(AmbiguousCreateError)
  })

  test('a 409 conflict stays ambiguous because a sandbox may exist', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => errorResponse(409, 'conflict', 'idempotency key reused'),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bAmbiguousCreateError)
  })

  test('a 402 spend_limit_reached is a documented refusal', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => errorResponse(402, 'spend_limit_reached', 'limit reached'),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error).not.toBeInstanceOf(AmbiguousCreateError)
  })

  test('a timeout after a successful create preserves id/expires and an ambiguous 404 cleanup', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => jsonResponse(sandbox({ status: 'creating' }), 201),
      [GET_ONE]: () => jsonResponse(sandbox({ status: 'creating' })),
      [DELETE_ONE]: () => errorResponse(404, 'not_found', 'gone or never yours'),
    }), { waitTimeoutMs: 5 })
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bAmbiguousCreateError)
    expect(error.evidence).toMatchObject({ sandboxId: SANDBOX_ID, expiresAt: EXPIRES_AT })
    expect(error.termination).toMatchObject({ cleanup: 'unknown', basis: 'ambiguous-404' })
  })

  test('a timeout after a successful create with confirmed cleanup is a definite failure', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => jsonResponse(sandbox({ status: 'creating' }), 201),
      [GET_ONE]: () => jsonResponse(sandbox({ status: 'creating' })),
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroyed', end_reason: 'destroyed' })),
    }), { waitTimeoutMs: 5 })
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error.evidence).toMatchObject({ sandboxId: SANDBOX_ID, expiresAt: EXPIRES_AT })
    expect(error.termination).toMatchObject({ cleanup: 'confirmed', basis: 'provider-destroyed' })
  })

  test('an egress echo mismatch fails the create and tears the sandbox down', async () => {
    const { provider, http, request, store } = setup(createSuccessRoutes({
      [CREATE]: () => jsonResponse(sandbox({ egress: { mode: 'allow_all' } }), 201),
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroyed', end_reason: 'destroyed' })),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(String(error.message)).toContain('egress')
    expect(http.calls.some(call => call.method === 'DELETE')).toBe(true)
  })

  test('rejects a non-deny_all request before any provider call', async () => {
    const { provider, http, store } = setup(() => jsonResponse({}))
    const error = await provider.create(
      executionRequest({ egress: { mode: 'allow_all' } }), store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(http.calls).toHaveLength(0)
  })

  test('rejects a placement that disagrees with trusted configuration', async () => {
    const { provider, http, store } = setup(() => jsonResponse({}))
    const error = await provider.create(
      executionRequest({ placement: { slug: 'other/2x4' } }), store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(http.calls).toHaveLength(0)
  })

  test('rejects an executionId that is not a legal Idempotency-Key before the call', async () => {
    const { provider, http, store } = setup(() => jsonResponse({}))
    const error = await provider.create(
      executionRequest({ executionId: 'bad/id with spaces' }), store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(http.calls).toHaveLength(0)
  })

  test('a bare 400 with no provider code is a definite refusal', async () => {
    const { provider, request, store } = setup(router({
      [CREATE]: () => new Response('bad request', { status: 400 }),
    }))
    const error = await provider.create(request, store).catch(value => value)
    expect(error).toBeInstanceOf(M2bCreateError)
    expect(error).not.toBeInstanceOf(AmbiguousCreateError)
  })

  test('requires a slug; the image is optional and falls back to the provider default', () => {
    const secret = new TestSecretSource()
    const fetchImpl = fakeFetch(() => jsonResponse({})).fetch
    expect(() => new SandcoveryProvider({ slug: '', secret, fetch: fetchImpl }))
      .toThrow(M2bConfigError)
    expect(() => new SandcoveryProvider({ slug: SLUG, image: ' ', secret, fetch: fetchImpl }))
      .not.toThrow()
  })
})

describe('M2b Sandcovery provider: exec', () => {
  test('maps the documented result and keeps exit 137 as an exit code', async () => {
    const { provider } = setup(router({
      [EXEC]: () => jsonResponse({ exit_code: 137, stdout: 'partial', stderr: 'killed', duration_ms: 42 }),
    }))
    const result = await provider.exec(executionOf(), 'sleep 999', 60)
    expect(result).toEqual({ exitCode: 137, stdout: 'partial', stderr: 'killed', durationMs: 42 })
    expect(result).not.toHaveProperty('timedOut')
  })

  test('a 422 means no execution and is a refusal, not a workload timeout', async () => {
    const { provider } = setup(router({
      [EXEC]: () => errorResponse(422, 'unsupported', 'timeout too large for this provider'),
    }))
    const error = await provider.exec(executionOf(), 'true', 60).catch(value => value)
    expect(error).toBeInstanceOf(M2bExecError)
    expect(error.code).toBe('refused')
  })

  test('refuses an exec result larger than the request output bound', async () => {
    const { provider } = setup(router({
      [EXEC]: () => jsonResponse({ exit_code: 0, stdout: '123456789', stderr: '', duration_ms: 1 }),
    }))
    const error = await provider.exec(
      executionOf(executionRequest({ maxOutputBytes: 8 })), 'true', 60).catch(value => value)
    expect(error).toBeInstanceOf(M2bExecError)
    expect(error.code).toBe('output_too_large')
  })
})

describe('M2b Sandcovery provider: collect', () => {
  test('recomputes bytes and digest from the transported body', async () => {
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([{ path: OUTPUT_PATH, size_bytes: 5 }]),
      [FILE_CONTENT]: () => textResponse('hello', 200, { 'content-type': 'text/plain; charset=utf-8' }),
    }))
    const artifacts = await provider.collect(executionOf(), [OUTPUT_PATH], 1024)
    expect(artifacts).toHaveLength(1)
    expect(artifacts[0]).toMatchObject({
      id: `output:${OUTPUT_PATH}`,
      path: OUTPUT_PATH,
      mediaType: 'text/plain',
      bytes: 5,
      digest: sha256Digest(utf8('hello')),
    })
  })

  test('rejects a traversal path before any provider call', async () => {
    const { provider, http } = setup(() => jsonResponse({}))
    const error = await provider.collect(executionOf(), ['/sandbox/../etc/passwd'], 1024).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('path_invalid')
    expect(http.calls).toHaveLength(0)
  })

  test('rejects a download larger than the cap while streaming', async () => {
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([]),
      [FILE_CONTENT]: () => textResponse('hello'),
    }))
    const error = await provider.collect(executionOf(), [OUTPUT_PATH], 4).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('artifact_too_large')
  })

  test('rejects a body shorter than its declared content-length', async () => {
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([]),
      [FILE_CONTENT]: () => new Response('short', { headers: { 'content-length': '10' } }),
    }))
    const error = await provider.collect(executionOf(), [OUTPUT_PATH], 1024).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('artifact_truncated')
  })

  test('rejects a body shorter than the size reported by GET /files', async () => {
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([{ path: OUTPUT_PATH, size_bytes: 10 }]),
      [FILE_CONTENT]: () => textResponse('short'),
    }))
    const error = await provider.collect(executionOf(), [OUTPUT_PATH], 1024).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('artifact_truncated')
  })

  test('a same-basename file in another directory is not used as the size check', async () => {
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([{ path: '/other/place/out.txt', size_bytes: 10 }]),
      [FILE_CONTENT]: () => textResponse('short'),
    }))
    const artifacts = await provider.collect(executionOf(), [OUTPUT_PATH], 1024)
    expect(artifacts[0]?.bytes).toBe(5)
  })

  test('one transient download failure is retried and still yields the artifact', async () => {
    let downloads = 0
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([]),
      [FILE_CONTENT]: () => {
        downloads += 1
        return downloads === 1
          ? errorResponse(503, 'unavailable', 'storage busy')
          : textResponse('hello')
      },
    }))
    const artifacts = await provider.collect(executionOf(), [OUTPUT_PATH], 1024)
    expect(artifacts[0]).toMatchObject({ bytes: 5, digest: sha256Digest(utf8('hello')) })
    expect(downloads).toBe(2)
  })

  test('a persistent transient failure ends as artifact_unavailable with the attempt count', async () => {
    let downloads = 0
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([]),
      [FILE_CONTENT]: () => { downloads += 1; return errorResponse(503, 'unavailable', 'storage busy') },
    }))
    const error = await provider.collect(executionOf(), [OUTPUT_PATH], 1024).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('artifact_unavailable')
    expect(error.message).toContain('2 attempt(s)')
    expect(downloads).toBe(2)
  })

  test('a missing artifact (404) is not retried', async () => {
    let downloads = 0
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([]),
      [FILE_CONTENT]: () => { downloads += 1; return errorResponse(404, 'not_found', 'no file') },
    }))
    const error = await provider.collect(executionOf(), [OUTPUT_PATH], 1024).catch(value => value)
    expect(error).toBeInstanceOf(SandcoveryApiError)
    expect(error.status).toBe(404)
    expect(downloads).toBe(1)
  })

  test('a second artifact is refused when the output budget is exhausted', async () => {
    const second = '/sandbox/fer/out2.txt'
    const { provider } = setup(router({
      [FILES]: () => jsonResponse([
        { path: OUTPUT_PATH, size_bytes: 5 },
        { path: second, size_bytes: 5 },
      ]),
      [FILE_CONTENT]: () => textResponse('hello'),
    }))
    const error = await provider.collect(
      executionOf(), [OUTPUT_PATH, second], 5).catch(value => value)
    expect(error).toBeInstanceOf(M2bArtifactError)
    expect(error.code).toBe('artifact_too_large')
  })
})

describe('M2b Sandcovery provider: terminate', () => {
  test('a destroyed record with end_reason destroyed is confirmed', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroyed', end_reason: 'destroyed' })),
    }))
    expect(result).toMatchObject({
      cleanup: 'confirmed',
      basis: 'provider-destroyed',
      providerState: {
        state: 'completed',
        endReason: 'destroyed',
        cost: { estimatedMicroUsd: 120, hourlyMicroUsd: 1_440_000, rateCardVersion: 'rc-1' },
      },
    })
  })

  test('a destroyed record with end_reason expired is confirmed', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroyed', end_reason: 'expired' })),
    }))
    expect(result).toMatchObject({ cleanup: 'confirmed', basis: 'provider-destroyed' })
  })

  test('a destroyed record with end_reason gone stays unknown', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroyed', end_reason: 'gone' })),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('a destroying record stays unknown', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'destroying', end_reason: null })),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('a running record stays unknown', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'running' })),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('a failed record is not a cleanup outcome', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse(sandbox({ status: 'failed', end_reason: 'create_failed' })),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('a malformed 200 stays unknown', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => jsonResponse({ id: SANDBOX_ID }),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('HTTP 404 is ambiguous and preserves the resource id and expiry', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => errorResponse(404, 'not_found', 'does not exist or is not yours'),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'ambiguous-404' })
    if (result.cleanup === 'confirmed') throw new Error('Expected an unconfirmed teardown')
    expect(result.detail).toContain(SANDBOX_ID)
    expect(result.detail).toContain(EXPIRES_AT)
  })

  test('HTTP 500 is inconclusive', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => errorResponse(500, 'internal', 'boom'),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('HTTP 503 unavailable is inconclusive', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => errorResponse(503, 'unavailable', 'the call was cut off'),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('HTTP 409 conflict is inconclusive, not a refusal', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => errorResponse(409, 'conflict', 'not running'),
    }))
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('an explicit 403 refusal is a failed cleanup', async () => {
    const { result } = await terminateWith(router({
      [DELETE_ONE]: () => errorResponse(403, 'forbidden', 'delete is not permitted'),
    }))
    expect(result).toMatchObject({ cleanup: 'failed', basis: 'provider-refused' })
  })

  test('a transport failure is inconclusive', async () => {
    const { result } = await terminateWith(() => {
      throw new TypeError('fetch failed')
    })
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('a timeout is inconclusive', async () => {
    const { result } = await terminateWith(
      call => new Promise((_resolve, reject) => {
        call.signal?.addEventListener('abort', () => reject(call.signal?.reason), { once: true })
      }),
      AbortSignal.timeout(10),
    )
    expect(result).toMatchObject({ cleanup: 'unknown', basis: 'no-response' })
  })

  test('the key never appears in a termination detail', async () => {
    const secret = new TestSecretSource()
    const http = fakeFetch(router({
      [DELETE_ONE]: () => errorResponse(403, 'forbidden', `upstream echoed ${secret.value}`),
    }))
    const provider = new SandcoveryProvider({
      slug: SLUG, image: IMAGE, secret, fetch: http.fetch,
    })
    const result = await provider.terminate(executionOf())
    expect(result.cleanup).toBe('failed')
    expect(JSON.stringify(result)).not.toContain(secret.value)
    expect(JSON.stringify(result)).toContain('[redacted]')
  })
})

/**
 * A local server that reproduces the custodian's ~16 KB cutoff: a file body
 * (mounted at `<sandbox>/files/content`) delivers at most `CUTOFF_BYTES` on each
 * connection and then goes silent — no close, no error, no more bytes. Only a
 * fresh connection makes progress, and a `Range` request on one resumes where
 * the frozen one stopped. The size listing answers normally, as the provider's
 * own size lookup is #61's concern, not this cutoff's.
 */
const CUTOFF_BYTES = 16 * 1024

function cutoffServer(body: Uint8Array) {
  const state = { connections: 0, requests: [] as Array<{ path: string; range: string | null; status: number }> }
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch(request) {
      state.connections += 1
      const url = new URL(request.url)
      if (url.pathname.endsWith('/files')) return jsonResponse([])
      const range = request.headers.get('range')
      const match = range ? /^bytes=(\d+)-$/.exec(range) : null
      const start = match ? Number(match[1]) : 0
      state.requests.push({ path: url.pathname, range, status: start > 0 ? 206 : 200 })
      const rest = body.subarray(start)
      const headers: Record<string, string> = {
        'content-length': String(rest.length),
        'content-type': 'application/octet-stream',
      }
      if (start > 0) headers['content-range'] = `bytes ${start}-${body.length - 1}/${body.length}`
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(rest.subarray(0, Math.min(CUTOFF_BYTES, rest.length)))
          // Frozen on purpose: the connection stays open and delivers nothing more.
        },
      })
      return new Response(stream, { status: start > 0 ? 206 : 200, headers })
    },
  })
  return { server, state, url: `http://127.0.0.1:${server.port}` }
}

const cutoffBody = (): Uint8Array => {
  const body = new Uint8Array(60 * 1024)
  for (let index = 0; index < body.length; index += 1) body[index] = (index * 31 + 7) % 251
  return body
}

describe('M2b Sandcovery provider: ~16 KB connection cutoff', () => {
  test('collects a >16 KB artifact from a server that freezes each connection at ~16 KB', async () => {
    const body = cutoffBody()
    const { server, state, url } = cutoffServer(body)
    try {
      const provider = new SandcoveryProvider({
        slug: SLUG,
        image: IMAGE,
        secret: new TestSecretSource(),
        baseUrl: url,
        collectionAttempts: 6,
        collectionAttemptTimeoutMs: 150,
        collectionRetryDelayMs: 5,
      })
      const artifacts = await provider.collect(executionOf(), [OUTPUT_PATH], 256 * 1024)
      expect(artifacts).toHaveLength(1)
      expect(artifacts[0]!.bytes).toBe(body.length)
      expect(artifacts[0]!.digest).toBe(sha256Digest(body))
      expect(Buffer.from(artifacts[0]!.data).equals(Buffer.from(body))).toBe(true)
      // Each frozen connection resumed the transfer instead of restarting it.
      expect(state.requests.filter(entry => entry.status === 206).length).toBeGreaterThan(0)
      expect(state.connections).toBeGreaterThan(1)
    } finally {
      void server.stop(true)
    }
  }, 20_000)

  test('a frozen connection ends at the no-progress deadline, not at the whole-call timeout', async () => {
    const body = cutoffBody()
    const { server, state, url } = cutoffServer(body)
    try {
      const provider = new SandcoveryProvider({
        slug: SLUG,
        image: IMAGE,
        secret: new TestSecretSource(),
        baseUrl: url,
        clientTimeoutMs: 2_000,
        collectionAttempts: 2,
        collectionAttemptTimeoutMs: 150,
        collectionRetryDelayMs: 5,
      })
      state.requests.length = 0
      const started = Date.now()
      const error = await provider.collect(executionOf(), [OUTPUT_PATH], 256 * 1024).catch(value => value)
      expect(error).toBeInstanceOf(M2bArtifactError)
      expect(error.code).toBe('artifact_truncated')
      // One download attempt per configured try, and no more.
      expect(state.requests.length).toBe(2)
      // The stall deadline ends each attempt, not the 2 s whole-call timeout.
      expect(Date.now() - started).toBeLessThan(1_500)
    } finally {
      void server.stop(true)
    }
  }, 20_000)
})
