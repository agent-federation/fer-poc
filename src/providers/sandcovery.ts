/**
 * Sandcovery adapter for FER v0.1.
 *
 * Sandcovery is a replaceable sandbox control plane. This adapter owns its API key,
 * always sends an explicit egress policy, and never puts provider credentials in the worker.
 */
import { createHash } from 'node:crypto'
import type {
  AdapterExecution,
  AdapterStatus,
  ArtifactStore,
  CollectedArtifact,
  ExecResult,
  ReconciliationAdapter,
} from '../adapter.ts'
import type { EgressPolicy, ExecutionCost, ExecutionRequest } from '../contract.ts'
import { AmbiguousCreateError, CleanupFailedError } from '../errors.ts'

export interface SandcoveryOptions {
  apiKey: string
  baseUrl?: string
  fetch?: typeof fetch
  /** How long to wait for a created sandbox to reach `running`. */
  waitTimeoutMs?: number
  pollIntervalMs?: number
  /** Environment variable names this adapter may forward. Default: none. */
  allowedEnv?: readonly string[]
}

export class SandcoveryError extends Error {
  constructor(message: string, readonly code: string, readonly status: number, readonly providerExecutionId?: string) {
    super(message)
    this.name = 'SandcoveryError'
  }
}

interface Sandbox {
  id: string
  status: 'creating' | 'running' | 'paused' | 'destroying' | 'destroyed' | 'failed'
  provider: string | null
  slug: string | null
  created_at: string
  started_at: string | null
  ended_at: string | null
  expires_at: string
  egress: EgressPolicy
  cost?: { estimated_micro_usd: number; hourly_micro_usd?: number; rate_card_version?: string }
  attempts?: unknown[]
  end_reason?: string | null
}

interface SandboxExecResult {
  exit_code: number
  stdout: string
  stderr: string
  duration_ms: number
}

const sha256 = (bytes: Uint8Array): string => `sha256:${createHash('sha256').update(bytes).digest('hex')}`

const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let settled = false

  const finish = (settle: () => void): void => {
    if (settled) return
    settled = true
    if (timer !== undefined) clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
    settle()
  }
  const onAbort = (): void => finish(() => reject(new Error('Aborted')))

  if (signal?.aborted) {
    settled = true
    reject(new Error('Aborted'))
    return
  }
  timer = setTimeout(() => finish(resolve), ms)
  signal?.addEventListener('abort', onAbort, { once: true })
  // The signal may have aborted between the check above and listener registration.
  if (signal?.aborted) onAbort()
})

const errorExecutionIds = new WeakMap<object, string>()

const rememberExecutionId = <T>(error: T, id: string): T => {
  if (error && typeof error === 'object') errorExecutionIds.set(error as object, id)
  return error
}

const executionIdOf = (error: unknown): string | undefined => {
  if (error instanceof SandcoveryError) return error.providerExecutionId
  if (error && typeof error === 'object') return errorExecutionIds.get(error)
  return undefined
}

const isAmbiguousCreate = (error: unknown): boolean =>
  error instanceof AmbiguousCreateError ||
  error instanceof TypeError ||
  (error instanceof Error && error.name === 'AbortError') ||
  (error instanceof SandcoveryError && error.status >= 500) ||
  (error instanceof SandcoveryError && error.code === 'create_timeout')

const toApiEgress = (egress: EgressPolicy): Record<string, unknown> => egress.mode === 'allowlist'
  ? { mode: 'allowlist', destinations: [...egress.destinations] }
  : { mode: egress.mode }

const toCost = (cost: Sandbox['cost']): ExecutionCost | undefined => cost ? {
  estimatedMicroUsd: cost.estimated_micro_usd,
  ...(cost.hourly_micro_usd === undefined ? {} : { hourlyMicroUsd: cost.hourly_micro_usd }),
  ...(cost.rate_card_version === undefined ? {} : { rateCardVersion: cost.rate_card_version }),
} : undefined

export class SandcoveryAdapter implements ReconciliationAdapter {
  readonly name = 'sandcovery'
  private readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly waitTimeoutMs: number
  private readonly pollIntervalMs: number
  private readonly allowedEnv: ReadonlySet<string>

  constructor(private readonly options: SandcoveryOptions) {
    if (!options.apiKey) throw new Error('Sandcovery API key is required')
    this.baseUrl = (options.baseUrl ?? 'https://www.sandcovery.com/api/v1').replace(/\/$/, '')
    this.fetchImpl = options.fetch ?? fetch
    this.waitTimeoutMs = options.waitTimeoutMs ?? 180_000
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000
    this.allowedEnv = new Set(options.allowedEnv ?? [])
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { Authorization: `Bearer ${this.options.apiKey}`, ...extra }
  }

  private async json<T>(path: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      ...init,
      ...(signal ? { signal } : {}),
      headers: this.headers({ 'Content-Type': 'application/json', ...(init.headers as Record<string, string> | undefined) }),
    })
    const text = await response.text()
    let body: unknown
    try { body = text ? JSON.parse(text) : undefined } catch { body = text }
    if (!response.ok) {
      const error = body as { error?: unknown; message?: unknown } | undefined
      throw new SandcoveryError(
        typeof error?.message === 'string' ? error.message : text || response.statusText,
        typeof error?.error === 'string' ? error.error : 'http_error',
        response.status,
      )
    }
    return body as T
  }

  private async upload(providerExecutionId: string, path: string, bytes: Uint8Array, _mediaType: string, signal?: AbortSignal): Promise<void> {
    const response = await this.fetchImpl(`${this.baseUrl}/sandboxes/${providerExecutionId}/files/content?path=${encodeURIComponent(path)}`, {
      method: 'PUT',
      ...(signal ? { signal } : {}),
      // Sandcovery's file API accepts the transport as raw octet-stream; the
      // FER media type stays metadata on the artifact, not the PUT content type.
      headers: this.headers({ 'Content-Type': 'application/octet-stream' }),
      body: bytes,
    })
    if (!response.ok) {
      const text = await response.text()
      throw new SandcoveryError(text || response.statusText, 'upload_failed', response.status)
    }
  }

  private async download(providerExecutionId: string, path: string, maxBytes: number, signal?: AbortSignal): Promise<{ bytes: Uint8Array; mediaType: string }> {
    const response = await this.fetchImpl(`${this.baseUrl}/sandboxes/${providerExecutionId}/files/content?path=${encodeURIComponent(path)}`, {
      ...(signal ? { signal } : {}),
      headers: this.headers(),
    })
    if (!response.ok) {
      const text = await response.text()
      throw new SandcoveryError(text || response.statusText, 'download_failed', response.status)
    }
    const tooLarge = (): SandcoveryError => new SandcoveryError(`Output ${path} exceeds the ${maxBytes}-byte limit`, 'output_too_large', 0)
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > maxBytes) {
      await response.body?.cancel().catch(() => { /* already closed */ })
      throw tooLarge()
    }
    if (!response.body) {
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length > maxBytes) throw tooLarge()
      return { bytes, mediaType: response.headers.get('content-type') ?? 'application/octet-stream' }
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        total += value.byteLength
        if (total > maxBytes) {
          await reader.cancel().catch(() => { /* already closed */ })
          throw tooLarge()
        }
        chunks.push(value)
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
    return { bytes, mediaType: response.headers.get('content-type') ?? 'application/octet-stream' }
  }

  private async waitRunning(id: string, signal?: AbortSignal): Promise<Sandbox> {
    const deadline = Date.now() + this.waitTimeoutMs
    while (Date.now() < deadline) {
      let sandbox: Sandbox
      try {
        sandbox = await this.json<Sandbox>(`/sandboxes/${id}`, {}, signal)
      } catch (error) {
        // The POST already returned this id. Keep it on the error so create() can clean up.
        throw error instanceof SandcoveryError
          ? new SandcoveryError(error.message, error.code, error.status, id)
          : new SandcoveryError(error instanceof Error ? error.message : String(error), 'wait_failed', 0, id)
      }
      if (sandbox.status === 'running') return sandbox
      if (sandbox.status === 'failed' || sandbox.status === 'destroyed') {
        throw new SandcoveryError(`Sandbox ${id} ended before running: ${sandbox.end_reason ?? sandbox.status}`, 'create_failed', 0, id)
      }
      try {
        await sleep(this.pollIntervalMs, signal)
      } catch (error) {
        // A caller abort during polling must still carry the id already returned by POST.
        throw rememberExecutionId(error, id)
      }
    }
    throw new SandcoveryError(`Sandbox ${id} did not reach running within ${this.waitTimeoutMs}ms`, 'create_timeout', 0, id)
  }

  private async destroySandbox(id: string, signal?: AbortSignal): Promise<Sandbox> {
    return this.json<Sandbox>(`/sandboxes/${id}`, { method: 'DELETE' }, signal)
  }

  private async submitCreate(request: ExecutionRequest, signal?: AbortSignal): Promise<Sandbox> {
    const env = request.env ?? {}
    const disallowed = Object.keys(env).filter(key => !this.allowedEnv.has(key))
    if (disallowed.length) {
      throw new SandcoveryError(`Environment variables are not allowed: ${disallowed.join(', ')}`, 'env_not_allowed', 0)
    }
    const body: Record<string, unknown> = {
      slug: request.placement?.slug ?? 'sandcovery/2x4',
      ttl_seconds: request.limits.ttlSeconds,
      egress: toApiEgress(request.egress),
    }
    if (request.placement?.providers) body.provider = { only: request.placement.providers }
    if (request.image) body.image = request.image
    if (Object.keys(env).length) body.env = env

    const created = await this.json<Sandbox>('/sandboxes', {
      method: 'POST',
      headers: { 'Idempotency-Key': request.executionId },
      body: JSON.stringify(body),
    }, signal)
    if (!created?.id) throw new AmbiguousCreateError('Sandcovery create returned no sandbox id', request.executionId)
    return created.status === 'running' ? created : await this.waitRunning(created.id, signal)
  }

  private toExecution(sandbox: Sandbox, request: ExecutionRequest): AdapterExecution {
    return {
      provider: sandbox.provider ?? 'unknown',
      slug: sandbox.slug ?? 'unknown',
      providerExecutionId: sandbox.id,
      request,
      createdAt: sandbox.created_at,
      ...(sandbox.started_at ? { startedAt: sandbox.started_at } : {}),
      expiresAt: sandbox.expires_at,
      egress: sandbox.egress,
      ...(toCost(sandbox.cost) ? { cost: toCost(sandbox.cost)! } : {}),
      ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
    }
  }

  async create(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution> {
    let sandboxId: string | undefined
    try {
      const sandbox = await this.submitCreate(request, signal)
      sandboxId = sandbox.id
      if (!sandbox.provider || !sandbox.slug) throw new SandcoveryError('Sandbox has no provider', 'provider_missing', 0)
      for (const input of request.inputs) {
        const bytes = await store.read(input.id)
        if (bytes.length !== input.bytes) throw new SandcoveryError(`Input ${input.id} changed before upload`, 'input_changed', 0)
        if (sha256(bytes) !== input.digest) throw new SandcoveryError(`Input ${input.id} does not match its digest`, 'input_digest_mismatch', 0)
        await this.upload(sandbox.id, input.path, bytes, input.mediaType, signal)
      }
      return this.toExecution(sandbox, request)
    } catch (error) {
      // A create that fails after provisioning must not leave a live sandbox behind.
      // Use an independent timeout: the caller's signal may already be aborted.
      sandboxId ??= executionIdOf(error)
      let cleanupError: unknown
      if (sandboxId) {
        try {
          const destroyed = await this.destroySandbox(sandboxId, AbortSignal.timeout(30_000))
          if (destroyed.status !== 'destroyed') {
            cleanupError = new SandcoveryError(`Teardown reported ${destroyed.status}`, 'cleanup_unconfirmed', 0)
          }
        } catch (failure) {
          cleanupError = failure
        }
      }
      if (cleanupError) throw new CleanupFailedError([error, cleanupError], 'Create failed and cleanup failed')
      if (!sandboxId && isAmbiguousCreate(error)) {
        throw new AmbiguousCreateError(`Sandcovery create result is unknown: ${error instanceof Error ? error.message : String(error)}`,
          request.executionId, { cause: error })
      }
      throw error
    }
  }

  /**
   * Retry the create with the same idempotency key. Sandcovery was observed to return the same
   * sandbox id for an identical retry (see tests/sandcovery.idempotency.e2e.test.ts); this method
   * does not upload inputs, because reconciliation only needs to terminate the resource.
   */
  async recover(request: ExecutionRequest, _store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution | undefined> {
    return this.toExecution(await this.submitCreate(request, signal), request)
  }

  async inspect(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus> {
    const sandbox = await this.json<Sandbox>(`/sandboxes/${execution.providerExecutionId}`, {}, signal)
    const state: AdapterStatus['state'] = sandbox.status === 'running' ? 'running'
      : sandbox.status === 'creating' ? 'provisioning'
      : sandbox.status === 'destroyed' ? 'completed'
      : 'failed'
    return {
      state,
      ...(sandbox.started_at ? { startedAt: sandbox.started_at } : {}),
      ...(sandbox.ended_at ? { endedAt: sandbox.ended_at } : {}),
      ...(sandbox.end_reason ? { endReason: sandbox.end_reason } : {}),
      ...(toCost(sandbox.cost) ? { cost: toCost(sandbox.cost)! } : {}),
      ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
    }
  }

  async exec(execution: AdapterExecution, command: string, timeoutSeconds: number, signal?: AbortSignal): Promise<ExecResult> {
    const result = await this.json<SandboxExecResult>(`/sandboxes/${execution.providerExecutionId}/exec`, {
      method: 'POST',
      body: JSON.stringify({ command, cwd: execution.request.cwd ?? undefined, timeout_seconds: timeoutSeconds }),
    }, signal)
    return {
      exitCode: result.exit_code,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.duration_ms,
    }
  }

  async collect(execution: AdapterExecution, paths: string[], maxBytes: number, signal?: AbortSignal): Promise<CollectedArtifact[]> {
    const artifacts: CollectedArtifact[] = []
    let remaining = maxBytes
    for (const path of paths) {
      const { bytes, mediaType } = await this.download(execution.providerExecutionId, path, remaining, signal)
      if (bytes.length > remaining) throw new SandcoveryError(`Output ${path} exceeds the remaining output budget`, 'output_too_large', 0)
      remaining -= bytes.length
      artifacts.push({ id: `output:${path}`, path, mediaType, bytes: bytes.length, digest: sha256(bytes), data: bytes })
    }
    return artifacts
  }

  async terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus> {
    try {
      const sandbox = await this.destroySandbox(execution.providerExecutionId, signal)
      return {
        state: sandbox.status === 'destroyed' ? 'completed' : 'failed',
        ...(sandbox.started_at ? { startedAt: sandbox.started_at } : {}),
        ...(sandbox.ended_at ? { endedAt: sandbox.ended_at } : {}),
        ...(sandbox.end_reason ? { endReason: sandbox.end_reason } : {}),
        ...(toCost(sandbox.cost) ? { cost: toCost(sandbox.cost)! } : {}),
        ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
      }
    } catch (error) {
      if (error instanceof SandcoveryError && error.status === 404) return { state: 'completed', endReason: 'already_destroyed' }
      throw error
    }
  }
}