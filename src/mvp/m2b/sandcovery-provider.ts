/**
 * Sandcovery `ExecutionProvider` for M2b.
 *
 * This is a new wrapper around the documented Sandcovery API. It does not
 * mutate the frozen v0.1 `SandcoveryAdapter` and it does not inherit that
 * adapter's termination mapping (404 → completed, non-destroyed → failed).
 *
 * Separation of outcomes:
 * - workload outcome comes from `exec()` only; a non-zero exit code is a result;
 * - teardown outcome comes from `terminate()` only, and only a documented
 *   destruction record is `confirmed`.
 *
 * No retries, no second sandbox, no recovery and no multi-provider routing.
 */
import { basename, dirname } from 'node:path'
import type {
  AdapterExecution,
  AdapterStatus,
  ArtifactStore,
  CollectedArtifact,
  ExecResult,
} from '../../adapter.ts'
import type { EgressPolicy, ExecutionCost, ExecutionRequest } from '../../contract.ts'
import { sha256Digest } from '../digest.ts'
import type { ExecutionProvider, ProviderCapabilities, TerminationResult } from '../termination.ts'
import { SandcoveryClient } from './client.ts'
import {
  M2bAmbiguousCreateError,
  M2bArtifactError,
  M2bConfigError,
  M2bCreateError,
  M2bExecError,
  SandcoveryApiError,
  boundedText,
  errorText,
  type SandboxEvidence,
} from './errors.ts'
import { assertSafeSandboxPath } from './paths.ts'
import type { SecretSource } from './secrets.ts'
import {
  ExecResultSchema,
  FileListSchema,
  SandboxSchema,
  type FileEntry,
  type SandboxRecord,
} from './types.ts'

const DEFAULT_POLL_INTERVAL_MS = 1_000
const DEFAULT_WAIT_TIMEOUT_MS = 30_000
const DEFAULT_CLEANUP_TIMEOUT_MS = 30_000
/** A DELETE attempt is bounded so reconciliation still fits inside M2a's teardown deadline. */
const DEFAULT_CLEANUP_ATTEMPT_TIMEOUT_MS = 10_000
/** Bounded reconciliation window after an inconclusive DELETE. */
const DEFAULT_RECONCILE_TIMEOUT_MS = 15_000
const DEFAULT_RECONCILE_INTERVAL_MS = 1_000

export interface SandcoveryProviderOptions {
  /** Placement slug from trusted configuration. Required: there is no default. */
  slug: string
  /**
   * OCI image from trusted configuration. Optional: when omitted, the provider
   * default image is used. E2B rejects custom images, so its default is the only
   * supported choice there.
   */
  image?: string
  secret: SecretSource
  /** Test seam; live configuration uses the pinned base URL. */
  fetch?: typeof fetch
  baseUrl?: string
  pollIntervalMs?: number
  waitTimeoutMs?: number
  cleanupTimeoutMs?: number
  clientTimeoutMs?: number
  /** One DELETE attempt's deadline before reconciliation starts. Default 10 s. */
  cleanupAttemptTimeoutMs?: number
  /** Total bounded window for polling the sandbox record after an inconclusive DELETE. Default 15 s. */
  reconcileTimeoutMs?: number
  /** Poll spacing during reconciliation. Default 1 s. */
  reconcileIntervalMs?: number
  nowMs?: () => number
  delay?: (ms: number, signal?: AbortSignal) => Promise<void>
}

const abortError = (signal?: AbortSignal): Error => {
  const reason = signal?.reason
  if (reason instanceof Error) return reason
  return new Error('The operation was aborted')
}

/** Abortable delay. The caller's signal never gets ignored. */
function delay(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError(signal))
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = (): void => {
      if (timer !== undefined) clearTimeout(timer)
      reject(abortError(signal))
    }
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Documented create error codes that leave resource existence unresolved.
 *
 * A code not listed here (for example `no_provider_available`) is a documented
 * refusal. A bare 5xx/409 without a recognizable code stays conservative.
 */
const AMBIGUOUS_CREATE_CODES = new Set([
  'internal',
  'provider_error',
  'unavailable',
  'conflict',
  'client_timeout',
  'client_aborted',
  'transport_error',
])

function isAmbiguousCreate(error: SandcoveryApiError): boolean {
  if (error.status === 0) return true
  if (AMBIGUOUS_CREATE_CODES.has(error.providerCode)) return true
  if (error.providerCode === 'http_error' && (error.status >= 500 || error.status === 409)) return true
  return false
}

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_.:-]{1,255}$/

function parseContentLength(value: string | null): number | undefined {
  if (value === null) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

const isoOrUndefined = (value: string | null | undefined): string | undefined =>
  value && !Number.isNaN(Date.parse(value)) ? value : undefined

const unknownTermination = (basis: 'ambiguous-404' | 'no-response', detail: string): TerminationResult =>
  ({ cleanup: 'unknown', basis, detail: boundedText(detail, 1000) })

const refusedTermination = (detail: string): TerminationResult =>
  ({ cleanup: 'failed', basis: 'provider-refused', detail: boundedText(detail, 1000) })

const terminationDetail = (result: TerminationResult): string =>
  result.cleanup === 'confirmed' ? result.basis : result.detail

export class SandcoveryProvider implements ExecutionProvider {
  readonly name = 'sandcovery'
  readonly capabilities: ProviderCapabilities = {
    id: 'sandcovery',
    termination: 'provider-status',
    cost: 'provider-reported',
    recoverBy: 'unsupported',
  }

  private readonly client: SandcoveryClient
  private readonly slug: string
  private readonly image?: string
  private readonly pollIntervalMs: number
  private readonly waitTimeoutMs: number
  private readonly cleanupTimeoutMs: number
  private readonly cleanupAttemptTimeoutMs: number
  private readonly reconcileTimeoutMs: number
  private readonly reconcileIntervalMs: number
  private readonly nowMs: () => number
  private readonly delay: (ms: number, signal?: AbortSignal) => Promise<void>

  constructor(options: SandcoveryProviderOptions) {
    const slug = options.slug?.trim()
    const image = options.image?.trim()
    if (!slug) throw new M2bConfigError('slug_missing', 'SandcoveryProvider requires a placement slug from trusted configuration')
    this.slug = slug
    this.image = image || undefined
    this.pollIntervalMs = Math.max(1, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS)
    this.waitTimeoutMs = Math.max(1, options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS)
    this.cleanupTimeoutMs = Math.max(1, options.cleanupTimeoutMs ?? DEFAULT_CLEANUP_TIMEOUT_MS)
    this.cleanupAttemptTimeoutMs = Math.max(1, options.cleanupAttemptTimeoutMs ?? DEFAULT_CLEANUP_ATTEMPT_TIMEOUT_MS)
    this.reconcileTimeoutMs = Math.max(1, options.reconcileTimeoutMs ?? DEFAULT_RECONCILE_TIMEOUT_MS)
    this.reconcileIntervalMs = Math.max(1, options.reconcileIntervalMs ?? DEFAULT_RECONCILE_INTERVAL_MS)
    this.nowMs = options.nowMs ?? Date.now
    this.delay = options.delay ?? delay
    this.client = new SandcoveryClient({
      secret: options.secret,
      ...(options.fetch ? { fetch: options.fetch } : {}),
      ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}),
      ...(options.clientTimeoutMs ? { timeoutMs: options.clientTimeoutMs } : {}),
    })
  }

  // ---------------------------------------------------------------- helpers

  private evidence(sandbox: SandboxRecord): SandboxEvidence {
    const cost = this.toCost(sandbox.cost)
    return {
      sandboxId: sandbox.id,
      expiresAt: sandbox.expires_at,
      ...(cost ? { cost } : {}),
      ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
    }
  }

  private toCost(cost: SandboxRecord['cost']): ExecutionCost | undefined {
    return cost
      ? {
          estimatedMicroUsd: cost.estimated_micro_usd,
          hourlyMicroUsd: cost.hourly_micro_usd,
          rateCardVersion: cost.rate_card_version,
        }
      : undefined
  }

  private async getSandbox(id: string, signal?: AbortSignal): Promise<SandboxRecord> {
    const raw = await this.client.json({
      method: 'GET',
      path: `/sandboxes/${encodeURIComponent(id)}`,
      ...(signal ? { signal } : {}),
    })
    const parsed = SandboxSchema.safeParse(raw)
    if (!parsed.success) {
      throw new M2bCreateError(
        `Sandcovery returned an invalid sandbox record for ${id}: ${parsed.error.issues.map(issue => issue.message).join('; ')}`,
        { sandboxId: id },
      )
    }
    return parsed.data
  }

  private assertRequestSupported(request: ExecutionRequest): void {
    if (!IDEMPOTENCY_KEY_PATTERN.test(request.executionId)) {
      throw new M2bCreateError(
        `executionId ${JSON.stringify(request.executionId)} cannot be used as an Idempotency-Key; expected 1-255 characters from [A-Za-z0-9_.:-]`)
    }
    if (request.egress.mode !== 'deny_all') {
      throw new M2bCreateError(
        `M2b sends an explicit deny_all egress policy; the request asked for ${request.egress.mode}`)
    }
    if (request.env && Object.keys(request.env).length > 0) {
      throw new M2bCreateError('M2b does not forward request environment variables to the sandbox')
    }
    if (request.image !== undefined) {
      if (this.image === undefined) {
        throw new M2bCreateError(
          `The request declares image ${request.image}, but the trusted configuration uses the provider default image`)
      }
      if (request.image !== this.image) {
        throw new M2bCreateError(
          `The request image ${request.image} does not match the trusted configured image`)
      }
    }
    if (request.placement?.slug !== undefined && request.placement.slug !== this.slug) {
      throw new M2bCreateError(
        `The request placement ${request.placement.slug} does not match the trusted configured slug ${this.slug}`)
    }
    if (request.placement?.providers?.length) {
      throw new M2bCreateError('M2b uses one trusted provider; placement.providers is not supported')
    }
  }

  /** Read and verify every input before any provider call. */
  private async readInputs(
    request: ExecutionRequest,
    store: ArtifactStore,
  ): Promise<Array<{ input: ExecutionRequest['inputs'][number]; bytes: Uint8Array }>> {
    const inputs: Array<{ input: ExecutionRequest['inputs'][number]; bytes: Uint8Array }> = []
    for (const input of request.inputs) {
      assertSafeSandboxPath(input.path, 'input.path')
      let bytes: Uint8Array
      try {
        bytes = await store.read(input.id)
      } catch (error) {
        throw new M2bCreateError(`Cannot read input ${input.id}: ${errorText(error)}`)
      }
      if (bytes.length !== input.bytes) {
        throw new M2bCreateError(`Input ${input.id} declares ${input.bytes} bytes but the store returned ${bytes.length}`)
      }
      const digest = sha256Digest(bytes)
      if (digest !== input.digest) {
        throw new M2bCreateError(`Input ${input.id} declares ${input.digest} but its bytes hash to ${digest}`)
      }
      inputs.push({ input, bytes })
    }
    return inputs
  }

  private async createSandbox(request: ExecutionRequest, signal?: AbortSignal): Promise<SandboxRecord> {
    const body = {
      slug: this.slug,
      ttl_seconds: request.limits.ttlSeconds,
      // Always explicit: never rely on a provider default.
      egress: { mode: 'deny_all' as const },
      ...(this.image === undefined ? {} : { image: this.image }),
    }
    try {
      const raw = await this.client.json({
        method: 'POST',
        path: '/sandboxes',
        body: JSON.stringify(body),
        contentType: 'application/json',
        headers: { 'Idempotency-Key': request.executionId },
        ...(signal ? { signal } : {}),
      })
      const parsed = SandboxSchema.safeParse(raw)
      if (!parsed.success) {
        throw new M2bAmbiguousCreateError(
          `Sandcovery create returned no usable sandbox identity (${parsed.error.issues.map(issue => issue.message).join('; ')}); allocation is ambiguous`,
          request.executionId,
        )
      }
      return parsed.data
    } catch (error) {
      if (error instanceof M2bCreateError || error instanceof M2bAmbiguousCreateError) throw error
      if (error instanceof SandcoveryApiError) {
        if (isAmbiguousCreate(error)) {
          throw new M2bAmbiguousCreateError(
            `Sandcovery create outcome is ambiguous (${error.providerCode}): ${error.message}`,
            request.executionId, {}, undefined, { cause: error })
        }
        throw new M2bCreateError(
          `Sandcovery create was refused (${error.providerCode}): ${error.message}`,
          {}, undefined, { cause: error })
      }
      throw new M2bAmbiguousCreateError(
        `Sandcovery create result is unknown: ${errorText(error)}`, request.executionId)
    }
  }

  /** Bounded wait for `running`. The record id is already known at this point. */
  private async waitForRunning(initial: SandboxRecord, signal?: AbortSignal): Promise<SandboxRecord> {
    let sandbox = initial
    const deadline = this.nowMs() + this.waitTimeoutMs
    while (sandbox.status !== 'running') {
      if (sandbox.status === 'destroyed' || sandbox.status === 'failed' || sandbox.status === 'destroying') {
        throw new M2bCreateError(
          `Sandbox ${sandbox.id} ended before running: ${sandbox.status}${sandbox.end_reason ? ` (${sandbox.end_reason})` : ''}`,
          this.evidence(sandbox),
        )
      }
      if (this.nowMs() >= deadline) {
        throw new M2bCreateError(
          `Sandbox ${sandbox.id} did not reach running within ${this.waitTimeoutMs} ms`,
          this.evidence(sandbox),
        )
      }
      await this.delay(this.pollIntervalMs, signal)
      sandbox = await this.getSandbox(sandbox.id, signal)
    }
    return sandbox
  }

  private assertEgressEcho(sandbox: SandboxRecord): void {
    if (sandbox.egress.mode !== 'deny_all') {
      throw new M2bCreateError(
        `Sandcovery echoed egress ${sandbox.egress.mode} but deny_all was requested`,
        this.evidence(sandbox),
      )
    }
  }

  private async uploadInputs(
    sandboxId: string,
    inputs: Array<{ input: ExecutionRequest['inputs'][number]; bytes: Uint8Array }>,
    signal?: AbortSignal,
  ): Promise<void> {
    for (const { input, bytes } of inputs) {
      await this.client.requestText({
        method: 'PUT',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}/files/content?path=${encodeURIComponent(input.path)}`,
        body: bytes,
        contentType: 'application/octet-stream',
        ...(signal ? { signal } : {}),
      })
    }
  }

  private toExecution(sandbox: SandboxRecord, request: ExecutionRequest): AdapterExecution {
    const cost = this.toCost(sandbox.cost)
    return {
      provider: sandbox.provider as string,
      slug: sandbox.slug as string,
      providerExecutionId: sandbox.id,
      request,
      createdAt: sandbox.created_at,
      ...(sandbox.started_at ? { startedAt: sandbox.started_at } : {}),
      expiresAt: sandbox.expires_at,
      egress: { mode: 'deny_all' },
      ...(cost ? { cost } : {}),
      ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
    }
  }

  // ------------------------------------------------------------- operations

  async create(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution> {
    this.assertRequestSupported(request)
    const inputs = await this.readInputs(request, store)
    let sandbox: SandboxRecord | undefined
    try {
      sandbox = await this.createSandbox(request, signal)
      sandbox = await this.waitForRunning(sandbox, signal)
      this.assertEgressEcho(sandbox)
      await this.uploadInputs(sandbox.id, inputs, signal)
      if (!sandbox.provider || !sandbox.slug) {
        throw new M2bCreateError(
          `Sandbox ${sandbox.id} is running without provider identity`, this.evidence(sandbox))
      }
      return this.toExecution(sandbox, request)
    } catch (error) {
      if (!sandbox) throw error
      // A create that fails after provisioning must not leave a sandbox behind.
      // Cleanup gets its own deadline: the caller's signal may already be aborted.
      const termination = await this.terminateResource(
        sandbox.id, sandbox.expires_at, AbortSignal.timeout(this.cleanupTimeoutMs))
      const evidence = this.evidence(sandbox)
      if (termination.cleanup === 'confirmed') {
        if (error instanceof M2bCreateError && error.termination) throw error
        throw new M2bCreateError(
          `${errorText(error)} (sandbox cleanup confirmed)`, evidence, termination, { cause: error })
      }
      if (error instanceof M2bAmbiguousCreateError && error.termination) throw error
      throw new M2bAmbiguousCreateError(
        `${errorText(error)}; cleanup ${termination.cleanup}: ${terminationDetail(termination)}`,
        request.executionId, evidence, termination, { cause: error })
    }
  }

  async inspect(execution: AdapterExecution, signal?: AbortSignal): Promise<AdapterStatus> {
    const sandbox = await this.getSandbox(execution.providerExecutionId, signal)
    // This is a read view, not a teardown classification. `paused`/`destroying`
    // still exist, so they are never reported as `failed` here.
    const state: AdapterStatus['state'] =
      sandbox.status === 'running' ? 'running'
        : sandbox.status === 'creating' ? 'provisioning'
          : sandbox.status === 'destroyed' ? 'completed'
            : sandbox.status === 'failed' ? 'failed'
              : 'running'
    const cost = this.toCost(sandbox.cost)
    const startedAt = isoOrUndefined(sandbox.started_at)
    const endedAt = isoOrUndefined(sandbox.ended_at)
    return {
      state,
      ...(startedAt ? { startedAt } : {}),
      ...(endedAt ? { endedAt } : {}),
      ...(sandbox.end_reason ? { endReason: boundedText(sandbox.end_reason, 512) } : {}),
      ...(cost ? { cost } : {}),
      ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
    }
  }

  async exec(
    execution: AdapterExecution,
    command: string,
    timeoutSeconds: number,
    signal?: AbortSignal,
  ): Promise<ExecResult> {
    const body = {
      command,
      ...(execution.request.cwd ? { cwd: execution.request.cwd } : {}),
      timeout_seconds: timeoutSeconds,
    }
    try {
      const raw = await this.client.json({
        method: 'POST',
        path: `/sandboxes/${encodeURIComponent(execution.providerExecutionId)}/exec`,
        body: JSON.stringify(body),
        contentType: 'application/json',
        ...(signal ? { signal } : {}),
      })
      const parsed = ExecResultSchema.safeParse(raw)
      if (!parsed.success) {
        throw new M2bExecError('invalid_response',
          `Sandcovery exec returned an invalid result: ${parsed.error.issues.map(issue => issue.message).join('; ')}`)
      }
      // A non-zero exit code is a result. `timed_out` is never inferred from 137.
      const stdout = parsed.data.stdout
      const stderr = parsed.data.stderr
      const outputBytes = Buffer.byteLength(stdout, 'utf8') + Buffer.byteLength(stderr, 'utf8')
      const outputBound = execution.request.limits.maxOutputBytes
      if (outputBytes > outputBound) {
        // ExecResult has no truncation flag, so an over-bound result is refused
        // rather than silently truncated or buffered as evidence.
        throw new M2bExecError('output_too_large',
          `Sandcovery exec output is ${outputBytes} bytes, exceeding the ${outputBound}-byte request bound`)
      }
      return {
        exitCode: parsed.data.exit_code,
        stdout,
        stderr,
        durationMs: parsed.data.duration_ms,
      }
    } catch (error) {
      if (error instanceof SandcoveryApiError && error.status === 422) {
        throw new M2bExecError('refused',
          `Sandcovery refused the command (422 ${error.providerCode}); no execution occurred: ${error.message}`,
          { cause: error })
      }
      throw error
    }
  }

  /** Best-effort size from `GET /files`. A failure means "unknown", not "zero". */
  private async declaredSize(sandboxId: string, path: string, signal?: AbortSignal): Promise<number | undefined> {
    let raw: unknown
    try {
      raw = await this.client.json({
        method: 'GET',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}/files?path=${encodeURIComponent(dirname(path))}`,
        ...(signal ? { signal } : {}),
      })
    } catch {
      return undefined
    }
    const parsed = FileListSchema.safeParse(raw)
    if (!parsed.success) return undefined
    let entries: FileEntry[]
    if (Array.isArray(parsed.data)) entries = parsed.data
    else if ('files' in parsed.data) entries = parsed.data.files
    else entries = parsed.data.entries
    const name = basename(path)
    const directory = dirname(path)
    const match = entries.find(entry =>
      entry.path === path
      || (entry.path === undefined && entry.name === name)
      || (entry.path !== undefined && dirname(entry.path) === directory && basename(entry.path) === name))
    return match?.size_bytes ?? undefined
  }

  private async download(
    sandboxId: string,
    path: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<{ data: Uint8Array; mediaType: string }> {
    return this.client.stream(
      {
        method: 'GET',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}/files/content?path=${encodeURIComponent(path)}`,
        ...(signal ? { signal } : {}),
      },
      async response => {
        const mediaType = (response.headers.get('content-type')?.split(';')[0]?.trim()
          || 'application/octet-stream').slice(0, 256)
        const declared = parseContentLength(response.headers.get('content-length'))
        if (declared !== undefined && declared > maxBytes) {
          await response.body?.cancel().catch(() => { /* already closed */ })
          throw new M2bArtifactError('artifact_too_large',
            `Output ${path} declares ${declared} bytes, exceeding the ${maxBytes}-byte cap`)
        }

        let data: Uint8Array
        if (!response.body) {
          const bytes = new Uint8Array(await response.arrayBuffer())
          if (bytes.length > maxBytes) {
            throw new M2bArtifactError('artifact_too_large',
              `Output ${path} is ${bytes.length} bytes, exceeding the ${maxBytes}-byte cap`)
          }
          data = bytes
        } else {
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
                throw new M2bArtifactError('artifact_too_large',
                  `Output ${path} exceeds the ${maxBytes}-byte cap`)
              }
              chunks.push(value)
            }
          } finally {
            reader.releaseLock()
          }
          data = new Uint8Array(total)
          let offset = 0
          for (const chunk of chunks) {
            data.set(chunk, offset)
            offset += chunk.byteLength
          }
        }

        if (declared !== undefined && data.length !== declared) {
          throw new M2bArtifactError(
            data.length < declared ? 'artifact_truncated' : 'artifact_integrity',
            `Output ${path} is ${data.length < declared ? 'truncated' : 'larger than declared'}: ${data.length} bytes received, ${declared} declared`,
          )
        }
        return { data, mediaType }
      },
    )
  }

  async collect(
    execution: AdapterExecution,
    paths: string[],
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<CollectedArtifact[]> {
    const artifacts: CollectedArtifact[] = []
    let remaining = maxBytes
    for (const path of paths) {
      assertSafeSandboxPath(path, 'expected output path')
      if (remaining <= 0) {
        throw new M2bArtifactError('artifact_too_large', `No output budget remains for ${path}`)
      }
      const declared = await this.declaredSize(execution.providerExecutionId, path, signal)
      if (declared !== undefined && declared > remaining) {
        throw new M2bArtifactError('artifact_too_large',
          `Output ${path} declares ${declared} bytes, exceeding the remaining ${remaining}-byte budget`)
      }
      const { data, mediaType } = await this.download(execution.providerExecutionId, path, remaining, signal)
      if (declared !== undefined && data.length !== declared) {
        throw new M2bArtifactError(
          data.length < declared ? 'artifact_truncated' : 'artifact_integrity',
          `Output ${path} is ${data.length < declared ? 'truncated' : 'larger than declared'}: ${data.length} bytes received, ${declared} declared`,
        )
      }
      remaining -= data.length
      // Metadata is never trusted: bytes and digest are recomputed here.
      artifacts.push({
        id: `output:${path}`,
        path,
        mediaType,
        bytes: data.length,
        digest: sha256Digest(data),
        data,
      })
    }
    return artifacts
  }

  async terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<TerminationResult> {
    return this.terminateResource(execution.providerExecutionId, execution.expiresAt, signal)
  }

  /** A destroyed record with a documented end reason is the only confirmed teardown. */
  private confirmedTermination(sandbox: SandboxRecord): TerminationResult | undefined {
    if (sandbox.status !== 'destroyed') return undefined
    if (sandbox.end_reason !== 'destroyed' && sandbox.end_reason !== 'expired') return undefined
    const cost = this.toCost(sandbox.cost)
    const startedAt = isoOrUndefined(sandbox.started_at)
    const endedAt = isoOrUndefined(sandbox.ended_at)
    return {
      cleanup: 'confirmed',
      basis: 'provider-destroyed',
      providerState: {
        state: 'completed',
        ...(startedAt ? { startedAt } : {}),
        ...(endedAt ? { endedAt } : {}),
        endReason: sandbox.end_reason,
        ...(cost ? { cost } : {}),
        ...(sandbox.attempts ? { attempts: sandbox.attempts } : {}),
      },
    }
  }

  /**
   * One bounded DELETE attempt.
   *
   * `confirmed` and `failed` are definite outcomes. Everything else keeps an `unknown`
   * fallback classification and is eligible for reconciliation: a lost or slow DELETE
   * response does not tell us whether the provider acted on it.
   */
  private async attemptDelete(
    sandboxId: string,
    resource: string,
    signal?: AbortSignal,
  ): Promise<{ confirmed?: TerminationResult; failed?: TerminationResult; fallback?: TerminationResult }> {
    try {
      const raw = await this.client.json({
        method: 'DELETE',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}`,
        ...(signal ? { signal } : {}),
        timeoutMs: this.cleanupAttemptTimeoutMs,
      })
      const parsed = SandboxSchema.safeParse(raw)
      if (!parsed.success) {
        return {
          fallback: unknownTermination('no-response',
            `DELETE returned a malformed sandbox record (${parsed.error.issues.map(issue => issue.message).join('; ')}); destruction is not confirmed; ${resource}`),
        }
      }
      const sandbox = parsed.data
      const confirmed = this.confirmedTermination(sandbox)
      if (confirmed) return { confirmed }
      return {
        fallback: unknownTermination('no-response',
          `DELETE returned status ${sandbox.status}${sandbox.end_reason ? ` (${sandbox.end_reason})` : ''}; destruction is not confirmed; resource=${sandbox.id} expires_at=${sandbox.expires_at}`),
      }
    } catch (error) {
      if (error instanceof SandcoveryApiError) {
        if (error.status === 404) {
          return {
            fallback: unknownTermination('ambiguous-404',
              `HTTP 404 means the resource does not exist or is not yours; destruction is not confirmed; ${resource}`),
          }
        }
        if (error.status === 409 || error.status === 408 || error.status === 0 || error.status >= 500) {
          return {
            fallback: unknownTermination('no-response',
              `DELETE was inconclusive (${error.status} ${error.providerCode}): ${error.message}; ${resource}`),
          }
        }
        if (error.status >= 400 && error.status < 500) {
          return {
            failed: refusedTermination(
              `DELETE was refused (${error.status} ${error.providerCode}): ${error.message}; ${resource}`),
          }
        }
        return {
          fallback: unknownTermination('no-response',
            `DELETE produced no usable response (${error.status} ${error.providerCode}): ${error.message}; ${resource}`),
        }
      }
      return {
        fallback: unknownTermination('no-response',
          `DELETE produced no usable response: ${errorText(error)}; ${resource}`),
      }
    }
  }

  /**
   * Reconcile an inconclusive teardown by polling the provider's own record, bounded in time.
   *
   * Only `destroyed` with `destroyed`/`expired` confirms. On timeout the original unknown
   * classification is kept and the last observation is appended; this never becomes a scheduler
   * and never claims a destroyed resource it did not observe.
   */
  private async reconcileTeardown(
    sandboxId: string,
    resource: string,
    fallback: TerminationResult,
    signal?: AbortSignal,
  ): Promise<TerminationResult> {
    const deadline = this.nowMs() + this.reconcileTimeoutMs
    let checks = 0
    let lastObservation = ''
    while (this.nowMs() < deadline && !signal?.aborted) {
      checks += 1
      const remaining = Math.max(1, deadline - this.nowMs())
      try {
        const raw = await this.client.json({
          method: 'GET',
          path: `/sandboxes/${encodeURIComponent(sandboxId)}`,
          ...(signal ? { signal } : {}),
          timeoutMs: Math.min(3_000, remaining),
        })
        const parsed = SandboxSchema.safeParse(raw)
        if (parsed.success) {
          const confirmed = this.confirmedTermination(parsed.data)
          if (confirmed) return confirmed
          lastObservation = `status ${parsed.data.status}${parsed.data.end_reason ? ` (${parsed.data.end_reason})` : ''}`
        } else {
          lastObservation = 'malformed sandbox record'
        }
      } catch (error) {
        if (error instanceof SandcoveryApiError && error.status === 404) {
          lastObservation = 'HTTP 404'
          break
        }
        lastObservation = errorText(error)
      }
      const pause = Math.min(this.reconcileIntervalMs, Math.max(0, deadline - this.nowMs()))
      if (pause <= 0) break
      try {
        await this.delay(pause, signal)
      } catch {
        break
      }
    }
    const basis = fallback.cleanup === 'unknown' ? fallback.basis : 'no-response'
    const previous = fallback.cleanup === 'unknown' ? `${fallback.detail} ` : ''
    return unknownTermination(basis,
      `${previous}Reconciliation checked ${checks} time(s) in ${this.reconcileTimeoutMs} ms without a confirmed destruction${lastObservation ? `; last observation: ${lastObservation}` : ''}; ${resource}`)
  }

  /**
   * Classify a teardown by what is known about the resource.
   *
   * `destroyed` with the documented `destroyed`/`expired` end reason is the only
   * confirmation. An explicit 4xx refusal is a failure. A 404, 5xx, transport loss or timeout is
   * inconclusive and starts a bounded reconciliation: the provider's own record is polled until it
   * reports destruction or the window closes. This never throws.
   */
  private async terminateResource(
    sandboxId: string,
    expiresAt: string | undefined,
    signal?: AbortSignal,
  ): Promise<TerminationResult> {
    const resource = `resource=${sandboxId}${expiresAt ? ` expires_at=${expiresAt}` : ''}`
    const attempt = await this.attemptDelete(sandboxId, resource, signal)
    if (attempt.confirmed) return attempt.confirmed
    if (attempt.failed) return attempt.failed
    if (!attempt.fallback) {
      return unknownTermination('no-response', `DELETE produced no usable response; ${resource}`)
    }
    return this.reconcileTeardown(sandboxId, resource, attempt.fallback, signal)
  }
}
