/**
 * Bounded provider-lifecycle reconciliation.
 *
 * This state machine reconciles FER's own provider resources after an ambiguous create or an
 * unconfirmed teardown. It does not retry or re-execute tasks, and it is not a scheduler.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { ArtifactStore, ReconciliationAdapter } from './adapter.ts'
import type { ExecutionRequest } from './contract.ts'

export const CLEANUP_STATUSES = ['cleanup_pending', 'cleanup_confirmed', 'cleanup_unknown', 'cleanup_failed'] as const
export type CleanupStatus = typeof CLEANUP_STATUSES[number]

export const LIFECYCLE_PHASES = ['creating', 'created', 'running', 'completed', 'failed', 'cleanup_unknown', 'reconciled'] as const
export type LifecyclePhase = typeof LIFECYCLE_PHASES[number]

export interface LifecycleRecord {
  executionId: string
  taskId: string
  /** The request is persisted so reconciliation can retry the same idempotency key. No credentials. */
  request: ExecutionRequest
  phase: LifecyclePhase
  cleanup: CleanupStatus
  idempotencyKey: string
  createdAt: string
  updatedAt: string
  deadlineAt: string
  attempts: number
  providerExecutionId?: string
  lastError?: string
  lastAttemptAt?: string
  /** In-process claim; a live lease prevents a second reconciliation pass from processing the record. */
  leaseUntil?: string
}

export type LifecyclePatch = Partial<Omit<LifecycleRecord, 'executionId' | 'request' | 'createdAt'>>

export type ClaimResult =
  | { status: 'claimed'; record: LifecycleRecord }
  | { status: 'skipped'; record: LifecycleRecord }
  | { status: 'expired'; record: LifecycleRecord }
  | { status: 'missing' }

interface SharedLifecycleState {
  records: Map<string, LifecycleRecord>
  loaded: boolean
  loading?: Promise<void>
  tail: Promise<void>
}

const sharedStates = new Map<string, SharedLifecycleState>()

const sharedState = (path: string): SharedLifecycleState => {
  const key = resolve(path)
  let state = sharedStates.get(key)
  if (!state) {
    state = { records: new Map(), loaded: false, tail: Promise.resolve() }
    sharedStates.set(key, state)
  }
  return state
}

/** Atomic JSON file store. All instances for the same normalized path share state and a lock in this process. */
export class JsonLifecycleStore {
  private readonly shared: SharedLifecycleState

  constructor(private readonly path: string) {
    this.shared = sharedState(path)
  }

  private async ensureLoaded(): Promise<void> {
    if (this.shared.loaded) return
    this.shared.loading ??= this.loadFile()
    await this.shared.loading
    this.shared.loaded = true
  }

  private async loadFile(): Promise<void> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
      throw error
    }
    const parsed = JSON.parse(text) as { version?: number; records?: unknown }
    if (!Array.isArray(parsed.records)) throw new Error(`Invalid lifecycle store: ${this.path}`)
    for (const value of parsed.records) {
      const record = value as LifecycleRecord
      if (typeof record?.executionId === 'string') this.shared.records.set(record.executionId, record)
    }
  }

  private async withLock<T>(work: () => Promise<T>): Promise<T> {
    const run = this.shared.tail.then(work, work)
    this.shared.tail = run.then(() => undefined, () => undefined)
    return run
  }

  private async persist(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`
    const body = { version: 1, records: [...this.shared.records.values()] }
    await writeFile(temporary, `${JSON.stringify(body, null, 2)}\n`, 'utf8')
    await rename(temporary, this.path)
  }

  async begin(request: ExecutionRequest, deadlineMs = 10 * 60_000, now = new Date()): Promise<LifecycleRecord> {
    await this.ensureLoaded()
    return this.withLock(async () => {
      if (this.shared.records.has(request.executionId)) throw new Error(`Lifecycle record already exists: ${request.executionId}`)
      const timestamp = now.toISOString()
      const record: LifecycleRecord = {
        executionId: request.executionId,
        taskId: request.taskId,
        request: structuredClone(request),
        phase: 'creating',
        cleanup: 'cleanup_pending',
        idempotencyKey: request.executionId,
        createdAt: timestamp,
        updatedAt: timestamp,
        deadlineAt: new Date(now.getTime() + deadlineMs).toISOString(),
        attempts: 0,
      }
      this.shared.records.set(record.executionId, record)
      await this.persist()
      return structuredClone(record)
    })
  }

  async update(executionId: string, patch: LifecyclePatch, now = new Date()): Promise<LifecycleRecord> {
    await this.ensureLoaded()
    return this.withLock(async () => {
      const current = this.shared.records.get(executionId)
      if (!current) throw new Error(`Unknown lifecycle record: ${executionId}`)
      const updated: LifecycleRecord = this.recordUpdate(current, patch, now)
      this.shared.records.set(executionId, updated)
      await this.persist()
      return structuredClone(updated)
    })
  }

  /** Atomically claim one reconciliation attempt under the shared write lock. */
  async claimAttempt(executionId: string, maxAttempts: number, leaseMs: number, now = new Date()): Promise<ClaimResult> {
    await this.ensureLoaded()
    return this.withLock(async () => {
      const current = this.shared.records.get(executionId)
      if (!current) return { status: 'missing' }
      if (current.cleanup === 'cleanup_confirmed' || current.phase === 'reconciled') {
        return { status: 'skipped', record: structuredClone(current) }
      }
      const lease = current.leaseUntil ? Date.parse(current.leaseUntil) : Number.NaN
      if (Number.isFinite(lease) && lease > now.getTime()) return { status: 'skipped', record: structuredClone(current) }

      const deadline = Date.parse(current.deadlineAt)
      if (!Number.isFinite(deadline) || deadline <= now.getTime()) {
        const expired = this.recordUpdate(current, {
          phase: 'cleanup_unknown', cleanup: 'cleanup_unknown', leaseUntil: undefined,
          lastAttemptAt: now.toISOString(), lastError: 'reconciliation deadline expired',
        }, now)
        this.shared.records.set(executionId, expired)
        await this.persist()
        return { status: 'expired', record: structuredClone(expired) }
      }
      if (current.attempts >= maxAttempts) return { status: 'skipped', record: structuredClone(current) }

      const claimed = this.recordUpdate(current, {
        attempts: current.attempts + 1,
        lastAttemptAt: now.toISOString(),
        leaseUntil: new Date(now.getTime() + leaseMs).toISOString(),
      }, now)
      this.shared.records.set(executionId, claimed)
      await this.persist()
      return { status: 'claimed', record: structuredClone(claimed) }
    })
  }

  private recordUpdate(current: LifecycleRecord, patch: LifecyclePatch, now: Date): LifecycleRecord {
    return { ...current, ...patch, executionId: current.executionId, request: current.request, createdAt: current.createdAt,
      updatedAt: now.toISOString() }
  }

  async get(executionId: string): Promise<LifecycleRecord | undefined> {
    await this.ensureLoaded()
    await this.shared.tail
    const record = this.shared.records.get(executionId)
    return record ? structuredClone(record) : undefined
  }

  async list(): Promise<LifecycleRecord[]> {
    await this.ensureLoaded()
    await this.shared.tail
    return [...this.shared.records.values()].map(record => structuredClone(record))
  }

  /** Records that may still own provider resources, including cleanup failures worth retrying. */
  async pending(): Promise<LifecycleRecord[]> {
    return (await this.list()).filter(record => record.cleanup !== 'cleanup_confirmed' && record.phase !== 'reconciled')
  }
}

export type ReconcileOutcome = 'recovered' | 'unknown' | 'failed' | 'expired' | 'skipped'

export interface ReconcileResult {
  executionId: string
  outcome: ReconcileOutcome
  record: LifecycleRecord
}

export interface ReconcileOptions {
  maxAttempts?: number
  now?: Date
  signal?: AbortSignal
}

const CLEANUP_TIMEOUT_MS = 30_000

const errorText = (error: unknown): string => String(error instanceof Error ? error.message : error).slice(0, 1000)

/**
 * One bounded reconciliation pass. Each pending record gets at most one recovery attempt per call;
 * attempts and the absolute deadline bound the total work. No task is re-executed.
 */
export async function reconcilePending(
  adapter: ReconciliationAdapter,
  lifecycle: JsonLifecycleStore,
  artifacts: ArtifactStore,
  options: ReconcileOptions = {},
): Promise<ReconcileResult[]> {
  const maxAttempts = Math.max(1, options.maxAttempts ?? 3)
  const now = options.now ?? new Date()
  const results: ReconcileResult[] = []
  for (const record of await lifecycle.pending()) {
    const deadline = Date.parse(record.deadlineAt)
    const leaseMs = Math.max(30_000, Number.isFinite(deadline) ? deadline - now.getTime() + 30_000 : 30_000)
    const claim = await lifecycle.claimAttempt(record.executionId, maxAttempts, leaseMs, now)
    if (claim.status === 'missing') continue
    if (claim.status === 'skipped') {
      results.push({ executionId: record.executionId, outcome: 'skipped', record: claim.record })
      continue
    }
    if (claim.status === 'expired') {
      results.push({ executionId: record.executionId, outcome: 'expired', record: claim.record })
      continue
    }

    const claimed = claim.record
    const attempt = claimed.attempts
    const attemptedAt = claimed.lastAttemptAt ?? now.toISOString()
    const claimedDeadline = Date.parse(claimed.deadlineAt)
    const remaining = Math.max(1, Number.isFinite(claimedDeadline) ? claimedDeadline - now.getTime() : 1)
    const attemptSignal = AbortSignal.timeout(remaining)
    const signal = options.signal ? AbortSignal.any([options.signal, attemptSignal]) : attemptSignal
    try {
      const execution = await adapter.recover(claimed.request, artifacts, signal)
      if (!execution) {
        const updated = await lifecycle.update(record.executionId, {
          phase: 'cleanup_unknown', cleanup: 'cleanup_unknown', attempts: attempt, lastAttemptAt: attemptedAt,
          leaseUntil: undefined, lastError: 'Provider could not confirm whether the resource exists',
        }, now)
        results.push({ executionId: record.executionId, outcome: 'unknown', record: updated })
        continue
      }
      try {
        // Recovery may follow an aborted caller, but teardown gets its own bounded signal.
        const termination = await adapter.terminate(execution, AbortSignal.timeout(CLEANUP_TIMEOUT_MS))
        if (termination.state !== 'completed') {
          const updated = await lifecycle.update(record.executionId, {
            phase: 'cleanup_unknown', cleanup: 'cleanup_failed', attempts: attempt, lastAttemptAt: attemptedAt,
            leaseUntil: undefined, providerExecutionId: execution.providerExecutionId,
            lastError: `Teardown reported ${termination.state}${termination.endReason ? `: ${termination.endReason}` : ''}`,
          }, now)
          results.push({ executionId: record.executionId, outcome: 'failed', record: updated })
          continue
        }
        const updated = await lifecycle.update(record.executionId, {
          phase: 'reconciled', cleanup: 'cleanup_confirmed', attempts: attempt, lastAttemptAt: attemptedAt,
          leaseUntil: undefined, providerExecutionId: execution.providerExecutionId,
        }, now)
        results.push({ executionId: record.executionId, outcome: 'recovered', record: updated })
      } catch (error) {
        const updated = await lifecycle.update(record.executionId, {
          phase: 'cleanup_unknown', cleanup: 'cleanup_failed', attempts: attempt, lastAttemptAt: attemptedAt,
          leaseUntil: undefined, lastError: errorText(error),
        }, now)
        results.push({ executionId: record.executionId, outcome: 'failed', record: updated })
      }
    } catch (error) {
      const updated = await lifecycle.update(record.executionId, {
        phase: 'cleanup_unknown', cleanup: 'cleanup_unknown', attempts: attempt, lastAttemptAt: attemptedAt,
        leaseUntil: undefined, lastError: errorText(error),
      }, now)
      results.push({ executionId: record.executionId, outcome: 'unknown', record: updated })
    }
  }
  return results
}
