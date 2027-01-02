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
import { PartialTransfer, SandcoveryClient } from './client.ts'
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
const DEFAULT_CLIENT_TIMEOUT_MS = 30_000
const DEFAULT_COLLECTION_ATTEMPTS = 2
const DEFAULT_COLLECTION_RETRY_DELAY_MS = 250
/** One download attempt may use this share of the client timeout before it is retried. */
const COLLECTION_ATTEMPT_SHARE = 0.25
/** Best-effort size check: it never blocks collection for the full client deadline. */
const DECLARED_SIZE_TIMEOUT_MS = 5_000

export interface SandcoveryProviderOptions {
  /** Placement slug from trusted configuration. Required: there is no default. */
  slug: string
  /**
   * OCI image from trusted configuration. Optional: when omitted, the provider
   * default image is used. E2B rejects custom images, so its default is the only
   * supported choice there.
   */
  image?: string
  /**
   * Provider template from trusted configuration (E2B custom templates use
   * `template_id`, not an OCI image). Mutually exclusive with `image`.
   */
  templateId?: string
  secret: SecretSource
  /** Test seam; live configuration uses the pinned base URL. */
  fetch?: typeof fetch
  baseUrl?: string
  pollIntervalMs?: number
  waitTimeoutMs?: number
  cleanupTimeoutMs?: number
  clientTimeoutMs?: number
  /** Downloads per artifact before collection is declared failed. Default 2 (one retry). */
  collectionAttempts?: number
  /**
   * No-progress deadline for one download attempt. A frozen connection never
   * rejects, so an attempt that receives nothing for this long is ended and
   * retried. Default: a quarter of `clientTimeoutMs` (min. 1 s).
   */
  collectionAttemptTimeoutMs?: number
  /** First retry delay; attempts back off linearly. Default 250 ms. */
  collectionRetryDelayMs?: number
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

/** A transport/5xx failure may succeed on retry; a 4xx/missing path is definite. */
const isTransientCollectionError = (error: unknown): boolean =>
  error instanceof SandcoveryApiError
  && (error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500)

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
  private readonly templateId?: string
  private readonly pollIntervalMs: number
  private readonly waitTimeoutMs: number
  private readonly cleanupTimeoutMs: number
  private readonly collectionAttempts: number
  private readonly collectionAttemptTimeoutMs: number
  private readonly collectionRetryDelayMs: number
  private readonly nowMs: () => number
  private readonly delay: (ms: number, signal?: AbortSignal) => Promise<void>

  constructor(options: SandcoveryProviderOptions) {
    const slug = options.slug?.trim()
    const image = options.image?.trim()
    if (!slug) throw new M2bConfigError('slug_missing', 'SandcoveryProvider requires a placement slug from trusted configuration')
    this.slug = slug
    this.image = image || undefined
    this.templateId = options.templateId?.trim() || undefined
    if (this.image !== undefined && this.templateId !== undefined) {
      throw new M2bConfigError('placement_conflict',
        'SandcoveryProvider accepts either an image or a templateId, not both')
    }
    this.pollIntervalMs = Math.max(1, options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS)
    this.waitTimeoutMs = Math.max(1, options.waitTimeoutMs ?? DEFAULT_WAIT_TIMEOUT_MS)
    this.cleanupTimeoutMs = Math.max(1, options.cleanupTimeoutMs ?? DEFAULT_CLEANUP_TIMEOUT_MS)
    this.collectionAttempts = Math.max(1, Math.floor(options.collectionAttempts ?? DEFAULT_COLLECTION_ATTEMPTS))
    this.collectionAttemptTimeoutMs = Math.max(1, Math.floor(
      options.collectionAttemptTimeoutMs
        ?? Math.max(1_000, (options.clientTimeoutMs ?? DEFAULT_CLIENT_TIMEOUT_MS) * COLLECTION_ATTEMPT_SHARE)))
    this.collectionRetryDelayMs = Math.max(0, options.collectionRetryDelayMs ?? DEFAULT_COLLECTION_RETRY_DELAY_MS)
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
      ...(this.templateId === undefined ? {} : { template_id: this.templateId }),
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
        timeoutMs: DECLARED_SIZE_TIMEOUT_MS,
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

  /**
   * Download one artifact, resuming from `offset` bytes already held.
   *
   * One attempt on one fresh connection. A connection that freezes mid-transfer
   * never errors, so the attempt's no-progress deadline ends it and the bytes it
   * did receive are reported back for the next attempt to resume after.
   */
  private async download(
    sandboxId: string,
    path: string,
    maxBytes: number,
    resume: { offset: number; total: number | undefined; prefix: Uint8Array[] },
    signal?: AbortSignal,
  ): Promise<{ data: Uint8Array; mediaType: string }> {
    const body = await this.client.download(
      {
        method: 'GET',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}/files/content?path=${encodeURIComponent(path)}`,
        ...(signal ? { signal } : {}),
      },
      {
        maxBytes,
        offset: resume.offset,
        prefix: resume.prefix,
        attemptTimeoutMs: this.collectionAttemptTimeoutMs,
        ...(resume.total === undefined ? {} : { expectedBytes: resume.total }),
      },
    )
    return { data: body.data, mediaType: body.mediaType }
  }

  /**
   * Download one artifact with a bounded, stall-aware retry.
   *
   * Only transient failures are retried: a missing path, a size violation or an
   * integrity mismatch is a definite result. A retry fires for a rejected
   * promise *and* for a transfer that stopped arriving — a frozen socket never
   * rejects, so the attempt's no-progress deadline is what ends it, and the
   * bytes it received are kept and resumed with `Range` on a fresh connection.
   * The retry never re-runs the workload and never loosens the remaining byte
   * budget; the caller's signal and execution budget still bound the whole call.
   */
  private async downloadWithRetry(
    sandboxId: string,
    path: string,
    maxBytes: number,
    signal?: AbortSignal,
  ): Promise<{ data: Uint8Array; mediaType: string }> {
    const prefix: Uint8Array[] = []
    let received = 0
    let total: number | undefined
    let lastError: unknown
    for (let attempt = 1; attempt <= this.collectionAttempts; attempt += 1) {
      try {
        return await this.download(sandboxId, path, maxBytes, { offset: received, total, prefix }, signal)
      } catch (error) {
        if (error instanceof PartialTransfer) {
          // The transfer stalled: keep its bytes and resume after them.
          prefix.push(...error.received)
          received = error.extent.received
          total = error.extent.total ?? total
          lastError = error
        } else if (signal?.aborted || !isTransientCollectionError(error)) {
          // A definite result (missing path, size, integrity) or an abort keeps its own classification.
          throw error
        } else {
          lastError = error
        }
        if (attempt === this.collectionAttempts) {
          throw new M2bArtifactError(
            total !== undefined && received < total ? 'artifact_truncated' : 'artifact_unavailable',
            `Output ${path} could not be collected after ${attempt} attempt(s)`
            + `${received > 0 ? ` (${received} of ${total ?? 'unknown'} bytes received)` : ''}: ${errorText(lastError)}`,
            { cause: lastError instanceof Error ? lastError : undefined })
        }
        await this.delay(this.collectionRetryDelayMs * attempt, signal).catch(() => { /* aborted */ })
      }
    }
    throw new M2bArtifactError('artifact_unavailable',
      `Output ${path} could not be collected: ${errorText(lastError)}`,
      { cause: lastError instanceof Error ? lastError : undefined })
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
      const { data, mediaType } = await this.downloadWithRetry(execution.providerExecutionId, path, remaining, signal)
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

  /**
   * Classify a DELETE by what is known about the resource.
   *
   * `destroyed` with the documented `destroyed`/`expired` end reason is the only
   * confirmation. A 404 is never confirmation; 5xx, transport loss and timeout
   * are inconclusive; an explicit 4xx refusal is a failure. `gone`, `destroying`
   * and any other non-destroyed record stay unknown. This never throws.
   */
  private async terminateResource(
    sandboxId: string,
    expiresAt: string | undefined,
    signal?: AbortSignal,
  ): Promise<TerminationResult> {
    const resource = `resource=${sandboxId}${expiresAt ? ` expires_at=${expiresAt}` : ''}`
    try {
      const raw = await this.client.json({
        method: 'DELETE',
        path: `/sandboxes/${encodeURIComponent(sandboxId)}`,
        ...(signal ? { signal } : {}),
      })
      const parsed = SandboxSchema.safeParse(raw)
      if (!parsed.success) {
        return unknownTermination('no-response',
          `DELETE returned a malformed sandbox record (${parsed.error.issues.map(issue => issue.message).join('; ')}); destruction is not confirmed; ${resource}`)
      }
      const sandbox = parsed.data
      const observed = `resource=${sandbox.id} expires_at=${sandbox.expires_at}`
      if (sandbox.status === 'destroyed') {
        // These are the documented enum members for a destroyed record, not
        // free-form string matching: `gone` means the provider lost it.
        if (sandbox.end_reason === 'destroyed' || sandbox.end_reason === 'expired') {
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
        return unknownTermination('no-response',
          `DELETE returned status destroyed with an unconfirmed end reason ${JSON.stringify(sandbox.end_reason)}; ${observed}`)
      }
      return unknownTermination('no-response',
        `DELETE returned status ${sandbox.status}${sandbox.end_reason ? ` (${sandbox.end_reason})` : ''}; destruction is not confirmed; ${observed}`)
    } catch (error) {
      if (error instanceof SandcoveryApiError) {
        if (error.status === 404) {
          return unknownTermination('ambiguous-404',
            `HTTP 404 means the resource does not exist or is not yours; destruction is not confirmed; ${resource}`)
        }
        if (error.status === 409 || error.status === 408 || error.status === 0 || error.status >= 500) {
          return unknownTermination('no-response',
            `DELETE was inconclusive (${error.status} ${error.providerCode}): ${error.message}; ${resource}`)
        }
        if (error.status >= 400 && error.status < 500) {
          return refusedTermination(
            `DELETE was refused (${error.status} ${error.providerCode}): ${error.message}; ${resource}`)
        }
        return unknownTermination('no-response',
          `DELETE produced no usable response (${error.status} ${error.providerCode}): ${error.message}; ${resource}`)
      }
      return unknownTermination('no-response',
        `DELETE produced no usable response: ${errorText(error)}; ${resource}`)
    }
  }
}
