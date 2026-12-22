/**
 * Thin Sandcovery HTTP client for M2b.
 *
 * It owns exactly four things: the pinned base URL, the bearer header read from
 * an injected `SecretSource`, one `AbortSignal` per call (caller signal + a
 * client deadline), and typed errors carrying the HTTP status and provider
 * error code. It never consults an SDK or an environment variable for the key.
 */
import { M2bArtifactError, SandcoveryApiError, boundedText, errorText } from './errors.ts'
import type { SecretSource } from './secrets.ts'

/** Pinned API base. Live configuration never overrides it from the environment. */
export const SANDCOVERY_API_BASE_URL = 'https://www.sandcovery.com/api/v1'

const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_MAX_JSON_BYTES = 4 * 1024 * 1024

export interface SandcoveryClientOptions {
  secret: SecretSource
  /** Test seam only; live configuration keeps the pinned default. */
  baseUrl?: string
  fetch?: typeof fetch
  /** Per-call deadline. The runner's signal can shorten it, never lengthen it. */
  timeoutMs?: number
  maxJsonBytes?: number
}

export interface SandcoveryRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  path: string
  body?: string | Uint8Array
  contentType?: string
  headers?: Record<string, string>
  signal?: AbortSignal
  timeoutMs?: number
}

interface CallSignal {
  signal: AbortSignal
  timedOut(): boolean
  dispose(): void
}

/** One fresh AbortSignal per call, linked to the caller and to a deadline. */
function createCallSignal(caller: AbortSignal | undefined, timeoutMs: number): CallSignal {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new Error('Sandcovery request timed out'))
  }, timeoutMs)
  const onAbort = (): void => controller.abort(caller?.reason)
  if (caller?.aborted) onAbort()
  else caller?.addEventListener('abort', onAbort, { once: true })
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    dispose: () => {
      clearTimeout(timer)
      caller?.removeEventListener('abort', onAbort)
    },
  }
}

/** Replace a credential (raw or URL-encoded) before persisting provider text. */
export function redactSecret(text: string, secret: string): string {
  if (!secret) return text
  let redacted = text.split(secret).join('[redacted]')
  const encoded = encodeURIComponent(secret)
  if (encoded !== secret) redacted = redacted.split(encoded).join('[redacted]')
  return redacted
}

export class SandcoveryClient {
  readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly timeoutMs: number
  private readonly maxJsonBytes: number

  constructor(private readonly options: SandcoveryClientOptions) {
    this.baseUrl = (options.baseUrl ?? SANDCOVERY_API_BASE_URL).replace(/\/$/, '')
    this.fetchImpl = options.fetch ?? fetch
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.maxJsonBytes = options.maxJsonBytes ?? DEFAULT_MAX_JSON_BYTES
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new RangeError('Sandcovery client timeoutMs must be a positive, finite number')
    }
  }

  private url(path: string): string {
    if (!path.startsWith('/')) throw new Error(`Sandcovery request path must be absolute: ${path}`)
    return `${this.baseUrl}${path}`
  }

  private async withCall<T>(
    caller: AbortSignal | undefined,
    timeoutMs: number | undefined,
    operation: (signal: AbortSignal, timedOut: () => boolean) => Promise<T>,
  ): Promise<T> {
    const call = createCallSignal(caller, timeoutMs ?? this.timeoutMs)
    try {
      return await operation(call.signal, call.timedOut)
    } finally {
      call.dispose()
    }
  }

  private headers(key: string, request: SandcoveryRequest): Record<string, string> {
    return {
      ...(request.headers ?? {}),
      Authorization: `Bearer ${key}`,
      ...(request.contentType ? { 'Content-Type': request.contentType } : {}),
    }
  }

  private transportError(error: unknown, timedOut: boolean, aborted: boolean): SandcoveryApiError {
    if (timedOut) return new SandcoveryApiError('Sandcovery request timed out', 0, 'client_timeout')
    if (aborted || (error instanceof Error && error.name === 'AbortError')) {
      return new SandcoveryApiError('Sandcovery request was aborted', 0, 'client_aborted')
    }
    return new SandcoveryApiError(
      `Sandcovery transport failed: ${boundedText(errorText(error), 300)}`, 0, 'transport_error')
  }

  private apiError(status: number, text: string, key: string): SandcoveryApiError {
    let providerCode = 'http_error'
    let message = text
    try {
      const body = JSON.parse(text) as { error?: unknown; message?: unknown }
      if (typeof body.error === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(body.error.trim())) {
        providerCode = body.error.trim()
      }
      if (typeof body.message === 'string' && body.message.trim()) message = body.message
    } catch {
      // Not JSON: the redacted raw text is still useful.
    }
    const safe = boundedText(redactSecret(message || `HTTP ${status}`, key), 800)
    return new SandcoveryApiError(`Sandcovery HTTP ${status} (${providerCode}): ${safe}`, status, providerCode)
  }

  /** Send one request and return its bounded text body. Non-2xx becomes a typed error. */
  async requestText(request: SandcoveryRequest): Promise<string> {
    return this.withCall(request.signal, request.timeoutMs, async (signal, timedOut) => {
      const key = await this.options.secret.read()
      let response: Response
      try {
        response = await this.fetchImpl(this.url(request.path), {
          method: request.method,
          headers: this.headers(key, request),
          redirect: 'error',
          ...(request.body === undefined ? {} : { body: request.body }),
          signal,
        })
      } catch (error) {
        throw this.transportError(error, timedOut(), signal.aborted)
      }
      let body: { text: string; truncated: boolean }
      try {
        body = await this.readBounded(response, response.ok ? this.maxJsonBytes : 64 * 1024)
      } catch (error) {
        throw this.transportError(error, timedOut(), signal.aborted)
      }
      if (!response.ok) throw this.apiError(response.status, body.text, key)
      if (body.truncated) {
        throw new SandcoveryApiError(
          `Sandcovery response exceeds the ${this.maxJsonBytes}-byte client cap`, response.status, 'response_too_large')
      }
      return body.text
    })
  }

  /**
   * Read a body with a running cap instead of buffering it first.
   *
   * A successful response that exceeds the cap is reported as truncated (the
   * caller turns that into a typed error); an error response keeps the bounded
   * prefix for redacted diagnostics.
   */
  private async readBounded(response: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
    if (!response.body) return { text: '', truncated: false }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    let truncated = false
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        if (total + value.byteLength > maxBytes) {
          const remaining = maxBytes - total
          if (remaining > 0) chunks.push(value.subarray(0, remaining))
          total = maxBytes
          truncated = true
          await reader.cancel().catch(() => { /* already closed */ })
          break
        }
        chunks.push(value)
        total += value.byteLength
      }
    } finally {
      reader.releaseLock()
    }
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return { text: new TextDecoder().decode(bytes), truncated }
  }

  /** Parse a JSON body. An empty body is `undefined`; malformed JSON is a typed error. */
  async json(request: SandcoveryRequest): Promise<unknown> {
    const text = await this.requestText(request)
    if (!text.trim()) return undefined
    try {
      return JSON.parse(text) as unknown
    } catch {
      throw new SandcoveryApiError('Sandcovery returned a non-JSON response body', 0, 'invalid_response')
    }
  }

  /**
   * Send one request and consume a successful body inside the same call scope,
   * so the per-call signal and its deadline stay alive while the body streams.
   */
  async stream<T>(
    request: SandcoveryRequest,
    consume: (response: Response, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    return this.withCall(request.signal, request.timeoutMs, async (signal, timedOut) => {
      const key = await this.options.secret.read()
      let response: Response
      try {
        response = await this.fetchImpl(this.url(request.path), {
          method: request.method,
          headers: this.headers(key, request),
          redirect: 'error',
          signal,
        })
      } catch (error) {
        throw this.transportError(error, timedOut(), signal.aborted)
      }
      if (!response.ok) {
        let text = ''
        try {
          text = await response.text()
        } catch {
          // The status and code are still usable.
        }
        throw this.apiError(response.status, text, key)
      }
      try {
        return await consume(response, signal)
      } catch (error) {
        if (error instanceof SandcoveryApiError || error instanceof M2bArtifactError) throw error
        if (timedOut() || signal.aborted
          || (error instanceof Error && error.name === 'AbortError')) {
          throw this.transportError(error, timedOut(), signal.aborted)
        }
        throw error
      }
    })
  }
}
