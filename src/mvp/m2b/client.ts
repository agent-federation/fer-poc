/**
 * Thin Sandcovery HTTP client for M2b.
 *
 * It owns exactly four things: the pinned base URL, the bearer header read from
 * an injected `SecretSource`, one `AbortSignal` per call (caller signal + a
 * client deadline), and typed errors carrying the HTTP status and provider
 * error code. It never consults an SDK or an environment variable for the key.
 *
 * Transport (issue #66): some networks freeze a long-lived connection to
 * Cloudflare after about 16 KB. The socket stays open and nothing arrives, so a
 * rejection-based retry never fires. Every request therefore runs on its own
 * connection (`keepalive: false`, `Connection: close`), and a body read is
 * bounded by the call's own deadline from inside, so a frozen connection is
 * reported instead of hanging. A download reports the bytes it did receive so
 * the caller can resume with `Range`.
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

/** A body that stopped arriving. `received` holds the bytes of this attempt. */
export class PartialTransfer extends Error {
  constructor(
    readonly received: Uint8Array[],
    readonly mediaType: string,
    readonly extent: { received: number; total: number | undefined },
  ) {
    super(`Sandcovery transfer stalled after ${extent.received} bytes`)
    this.name = 'PartialTransfer'
  }
}

export interface DownloadOptions {
  /** Running cap on the assembled body. */
  maxBytes?: number
  /** Size the caller trusts from metadata; used when the server declares none. */
  expectedBytes?: number
  /** Bytes the caller already holds; the attempt resumes from here with `Range`. */
  offset?: number
  /**
   * Bytes the caller already holds. Passed through so a complete body includes
   * them; `offset` alone is enough for the request itself.
   */
  prefix?: Uint8Array[]
  /** How long this attempt may run without completing. Defaults to the call deadline. */
  attemptTimeoutMs?: number
}

export interface DownloadedBody {
  data: Uint8Array
  mediaType: string
  bytes: number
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

  /**
   * Send one request on its own connection.
   *
   * `Connection: close` and `keepalive: false` mean a connection carries one
   * request: the connection that delivered ~16 KB and froze is not reused for
   * the next step of a run.
   */
  private send(
    request: SandcoveryRequest,
    key: string,
    signal: AbortSignal,
  ): Promise<Response> {
    return this.fetchImpl(this.url(request.path), {
      method: request.method,
      headers: { Connection: 'close', ...this.headers(key, request) },
      redirect: 'error',
      keepalive: false,
      ...(request.body === undefined ? {} : { body: request.body }),
      signal,
    })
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
        response = await this.send(request, key, signal)
      } catch (error) {
        throw this.transportError(error, timedOut(), signal.aborted)
      }
      let body: { text: string; truncated: boolean }
      try {
        body = await this.readBounded(response, response.ok ? this.maxJsonBytes : 64 * 1024, signal)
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
   *
   * Every read is raced against `signal`: a frozen socket leaves `read()`
   * pending forever and never rejects, so the call's deadline is the only thing
   * that can end it.
   */
  private async readBounded(
    response: Response,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<{ text: string; truncated: boolean }> {
    if (!response.body) return { text: '', truncated: false }
    const read = await readCapped(response.body, signal, maxBytes)
    if (read.stalled) throw new StallError()
    return { text: new TextDecoder().decode(joinBytes(read.chunks, read.total)), truncated: read.truncated }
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
   * Download a body on one fresh connection, resuming from `options.offset`.
   *
   * The call deadline also ends a body that stopped arriving: a frozen socket
   * never rejects on its own, so the deadline is what turns it into a result.
   * Bytes that arrive before that are returned in a `PartialTransfer` so the
   * caller can resume with `Range` instead of downloading the prefix again.
   */
  async download(request: SandcoveryRequest, options: DownloadOptions = {}): Promise<DownloadedBody> {
    if (request.method !== 'GET') throw new Error('Sandcovery download must use GET')
    const maxBytes = options.maxBytes ?? this.maxJsonBytes
    return this.withCall(
      request.signal,
      options.attemptTimeoutMs ?? request.timeoutMs,
      async (signal, timedOut) => {
        const key = await this.options.secret.read()
        const prefix = options.prefix ?? []
        const offset = options.offset ?? 0
        const headers = { ...(request.headers ?? {}) }
        if (offset > 0) headers.Range = `bytes=${offset}-`
        let response: Response
        try {
          response = await this.send({ ...request, headers }, key, signal)
        } catch (error) {
          throw this.transportError(error, timedOut(), signal.aborted)
        }
        if (!response.ok) {
          if (response.status === 416 && offset > 0) {
            // Nothing left to send: the caller's own extent decides, not us.
            await response.body?.cancel().catch(() => { /* already closed */ })
            throw new M2bArtifactError('artifact_truncated',
              `Sandcovery reports no content beyond byte ${offset}`)
          }
          let text = ''
          try {
            text = (await this.readBounded(response, 64 * 1024, signal)).text
          } catch {
            // The status and code are still usable.
          }
          throw this.apiError(response.status, text, key)
        }
        const declared = parseContentLength(response.headers.get('content-length'))
        const ranged = response.status === 206
        const contentRange = ranged ? parseContentRange(response.headers.get('content-range')) : undefined
        const partType = response.headers.get('content-type')?.split(';')[0]?.trim()
        const mediaType = (partType || 'application/octet-stream').slice(0, 256)
        let start = 0
        let total: number | undefined
        if (ranged) {
          if (contentRange === undefined) {
            await response.body?.cancel().catch(() => { /* already closed */ })
            throw new M2bArtifactError('artifact_integrity',
              'Sandcovery answered a ranged request without a usable Content-Range')
          }
          start = contentRange.start
          total = contentRange.total
        } else if (declared !== undefined) {
          // A plain 200 means the server ignored `Range`: the body starts at zero.
          total = declared
        }
        const expected = total ?? options.expectedBytes
        if (expected !== undefined && expected > maxBytes) {
          await response.body?.cancel().catch(() => { /* already closed */ })
          throw new M2bArtifactError('artifact_too_large',
            `Output declares ${expected} bytes, exceeding the ${maxBytes}-byte cap`)
        }
        // The cap applies to the whole artifact, not to one attempt's slice.
        const read = response.body
          ? await readCapped(response.body, signal, Math.max(0, maxBytes - start))
          : { chunks: [] as Uint8Array[], total: 0, truncated: false, stalled: false }
        const received = start + read.total
        if (read.truncated) {
          throw new M2bArtifactError('artifact_too_large',
            `Output exceeds the ${maxBytes}-byte cap`)
        }
        if (expected !== undefined && received > expected) {
          throw new M2bArtifactError('artifact_integrity',
            `Output is larger than declared: ${received} bytes received, ${expected} declared`)
        }
        // Every declared byte arrived: complete even if the server never closed
        // the connection. Anything shorter — a stall, or a body that just paused
        // — is reported so the caller resumes it.
        const complete = expected !== undefined ? received === expected : !read.stalled
        if (complete) {
          const data = joinBytes([...prefix, ...read.chunks], received)
          return { data, mediaType, bytes: received }
        }
        throw new PartialTransfer(read.chunks, mediaType, { received, total })
      },
    )
  }

  /**
   * Send one request and consume a successful body inside the same call scope,
   * so the per-call signal and its deadline stay alive while the body streams.
   *
   * This path does not resume: a body that stops arriving surfaces as a
   * `client_timeout`, the same classification it had before. Downloads use
   * `download`, which reports the bytes it received and can be resumed.
   */
  async stream<T>(
    request: SandcoveryRequest,
    consume: (response: Response, signal: AbortSignal) => Promise<T>,
  ): Promise<T> {
    return this.withCall(request.signal, request.timeoutMs, async (signal, timedOut) => {
      const key = await this.options.secret.read()
      let response: Response
      try {
        response = await this.send(request, key, signal)
      } catch (error) {
        throw this.transportError(error, timedOut(), signal.aborted)
      }
      if (!response.ok) {
        let text = ''
        try {
          text = await this.readBounded(response, 64 * 1024, signal)
            .then(body => body.text, () => '')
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

/** Raised when a body stopped arriving and the call deadline or the caller ended it. */
export class StallError extends Error {
  constructor() {
    super('Sandcovery connection stalled')
    this.name = 'StallError'
  }
}

/** One settled body read, or the deadline that abandoned it. */
type Raced = { done: boolean; value?: Uint8Array } | { stalled: true }

/**
 * Read a body, capped, until it ends or `signal` aborts.
 *
 * Every read is raced against the signal: a frozen socket leaves `read()`
 * pending forever and never rejects. The abandoned read is swallowed so a
 * stall never surfaces as an unhandled rejection.
 */
async function readCapped(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  maxBytes: number,
): Promise<{ chunks: Uint8Array[]; total: number; truncated: boolean; stalled: boolean }> {
  const reader = body.getReader()
  let onAbort: (() => void) | undefined
  const stalled = new Promise<{ stalled: true }>(resolve => {
    onAbort = (): void => resolve({ stalled: true })
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  const chunks: Uint8Array[] = []
  let total = 0
  let ended = false
  try {
    while (true) {
      if (signal.aborted) return { chunks, total, truncated: false, stalled: true }
      const read = reader.read()
      // A body that errors and a body that freezes both stop delivering: keep
      // what arrived and let the caller decide whether to resume.
      read.catch(() => { /* a body error is reported as a stall, below */ })
      const settled = read.then<Raced>(value => value)
      const next = await Promise.race([
        settled.catch((): Raced => ({ stalled: true })),
        stalled,
      ])
      if ('stalled' in next) return { chunks, total, truncated: false, stalled: true }
      if (next.done) {
        ended = true
        return { chunks, total, truncated: false, stalled: false }
      }
      if (!next.value) continue
      if (total + next.value.byteLength > maxBytes) {
        const remaining = maxBytes - total
        if (remaining > 0) chunks.push(next.value.subarray(0, remaining))
        return { chunks, total: maxBytes, truncated: true, stalled: false }
      }
      chunks.push(next.value)
      total += next.value.byteLength
    }
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort)
    reader.releaseLock()
    if (!ended) await reader.cancel().catch(() => { /* already closed */ })
  }
}

function joinBytes(chunks: Uint8Array[], total: number): Uint8Array {
  if (chunks.length === 1) return chunks[0]!
  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return joined
}

function parseContentLength(value: string | null): number | undefined {
  if (value === null) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

/** `bytes <start>-<end>/<total>` — only a complete, satisfiable range is accepted. */
function parseContentRange(value: string | null): { start: number; end: number; total: number } | undefined {
  const match = value === null ? null : /^bytes (\d+)-(\d+)\/(\d+)$/.exec(value.trim())
  if (!match) return undefined
  const [start, end, total] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (![start, end, total].every(Number.isSafeInteger) || end < start || total <= end) return undefined
  return { start, end, total }
}
