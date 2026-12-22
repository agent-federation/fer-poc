import { describe, expect, test } from 'bun:test'
import { SandcoveryApiError } from '../../src/mvp/m2b/errors.ts'
import { SandcoveryClient, SANDCOVERY_API_BASE_URL } from '../../src/mvp/m2b/client.ts'
import {
  errorResponse,
  fakeFetch,
  jsonResponse,
  runtimeSecret,
  TestSecretSource,
} from './m2b-fixtures.ts'

const failure = async (promise: Promise<unknown>): Promise<SandcoveryApiError> => {
  try {
    await promise
  } catch (error) {
    return error as SandcoveryApiError
  }
  throw new Error('Expected a rejection')
}

describe('M2b Sandcovery client', () => {
  test('uses the pinned base URL, the injected key and the idempotency header', async () => {
    const secret = runtimeSecret()
    const http = fakeFetch(() => jsonResponse({ ok: true }))
    const client = new SandcoveryClient({ secret: new TestSecretSource(secret), fetch: http.fetch })
    await client.json({
      method: 'POST',
      path: '/sandboxes',
      body: '{}',
      contentType: 'application/json',
      headers: { 'Idempotency-Key': 'exec-1' },
    })
    const call = http.calls[0]!
    expect(call.url).toBe(`${SANDCOVERY_API_BASE_URL}/sandboxes`)
    expect(call.headers.get('authorization')).toBe(`Bearer ${secret}`)
    expect(call.headers.get('idempotency-key')).toBe('exec-1')
    expect(call.redirect).toBe('error')
  })

  test('a typed error carries the HTTP status and provider error code', async () => {
    const http = fakeFetch(() => errorResponse(503, 'unavailable', 'the call was cut off'))
    const client = new SandcoveryClient({ secret: new TestSecretSource(), fetch: http.fetch })
    const error = await failure(client.json({ method: 'GET', path: '/sandboxes/x' }))
    expect(error).toBeInstanceOf(SandcoveryApiError)
    expect(error.status).toBe(503)
    expect(error.providerCode).toBe('unavailable')
    expect(String(error.message)).toContain('the call was cut off')
  })

  test('provider error text is redacted before it is stored in an error', async () => {
    const secret = runtimeSecret()
    const http = fakeFetch(() => errorResponse(500, 'internal', `upstream echoed ${secret}`))
    const client = new SandcoveryClient({ secret: new TestSecretSource(secret), fetch: http.fetch })
    const error = await failure(client.json({ method: 'GET', path: '/sandboxes/x' }))
    expect(String(error.message)).not.toContain(secret)
    expect(String(error.message)).toContain('[redacted]')
  })

  test('every call gets its own AbortSignal', async () => {
    const http = fakeFetch(() => jsonResponse({}))
    const client = new SandcoveryClient({ secret: new TestSecretSource(), fetch: http.fetch })
    await client.json({ method: 'GET', path: '/sandboxes/a' })
    await client.json({ method: 'GET', path: '/sandboxes/b' })
    expect(http.calls[0]!.signal).toBeDefined()
    expect(http.calls[1]!.signal).toBeDefined()
    expect(http.calls[0]!.signal).not.toBe(http.calls[1]!.signal)
  })

  test('the per-call deadline aborts a hanging request', async () => {
    const http = fakeFetch(call => new Promise((_resolve, reject) => {
      call.signal?.addEventListener('abort', () => reject(call.signal?.reason), { once: true })
    }))
    const client = new SandcoveryClient({
      secret: new TestSecretSource(),
      fetch: http.fetch,
      timeoutMs: 10,
    })
    const error = await failure(client.json({ method: 'GET', path: '/sandboxes/x' }))
    expect(error).toBeInstanceOf(SandcoveryApiError)
    expect(error.status).toBe(0)
    expect(error.providerCode).toBe('client_timeout')
  })

  test('a malformed JSON body is a typed invalid response', async () => {
    const http = fakeFetch(() => new Response('not json', { status: 200 }))
    const client = new SandcoveryClient({ secret: new TestSecretSource(), fetch: http.fetch })
    const error = await failure(client.json({ method: 'GET', path: '/sandboxes/x' }))
    expect(error).toBeInstanceOf(SandcoveryApiError)
    expect(error.providerCode).toBe('invalid_response')
  })

  test('an oversized body is cut off at the client cap instead of buffered whole', async () => {
    const http = fakeFetch(() => new Response('123456789', { status: 200 }))
    const client = new SandcoveryClient({
      secret: new TestSecretSource(),
      fetch: http.fetch,
      maxJsonBytes: 4,
    })
    const error = await failure(client.json({ method: 'GET', path: '/sandboxes/x' }))
    expect(error).toBeInstanceOf(SandcoveryApiError)
    expect(error.providerCode).toBe('response_too_large')
  })
})
