/**
 * Experimental provider interface and the typed termination producer
 * (readiness assessment §4.7).
 *
 * `TerminationResult` is produced by the experimental `ExecutionProvider`, not
 * by the v0.1 `ExecutionAdapter.terminate()`. The v0.1 adapter is not mutated;
 * a compatibility view is provided for the existing lifecycle code.
 */
import { z } from 'zod'
import {
  ADAPTER_STATES,
  type AdapterExecution,
  type AdapterStatus,
  type ArtifactStore,
  type ExecutionAdapter,
} from '../adapter.ts'
import { ExecutionCostSchema, type ExecutionRequest } from '../contract.ts'
import type { CleanupStatus, LifecyclePhase } from '../lifecycle.ts'
import { MvpValidationError } from './errors.ts'

/** Runtime schema for the v0.1 adapter status carried as provider evidence. */
export const AdapterStatusSchema = z.object({
  state: z.enum(ADAPTER_STATES),
  startedAt: z.string().datetime({ offset: true }).optional(),
  endedAt: z.string().datetime({ offset: true }).optional(),
  endReason: z.string().max(512).optional(),
  cost: ExecutionCostSchema.optional(),
  attempts: z.array(z.unknown()).max(16).optional(),
}).strict()

/**
 * Teardown outcome.
 *
 * - `confirmed` is only `provider-destroyed`: the provider reported that the
 *   resource was destroyed.
 * - `unknown` covers an ambiguous 404 and an unusable response. The resource
 *   may still exist and must be reconciled.
 * - `failed` is a definitive refusal or a confirmed operation failure.
 */
export const TerminationResultSchema = z.discriminatedUnion('cleanup', [
  z.object({
    cleanup: z.literal('confirmed'),
    basis: z.literal('provider-destroyed'),
    providerState: AdapterStatusSchema,
  }).strict(),
  z.object({
    cleanup: z.literal('unknown'),
    basis: z.enum(['ambiguous-404', 'no-response']),
    detail: z.string().min(1).max(1000),
  }).strict(),
  z.object({
    cleanup: z.literal('failed'),
    basis: z.enum(['provider-refused', 'operation-failed']),
    detail: z.string().min(1).max(1000),
  }).strict(),
]).superRefine((value, ctx) => {
  if (value.cleanup === 'confirmed' && value.providerState.state !== 'completed') {
    ctx.addIssue({
      code: 'custom',
      path: ['providerState', 'state'],
      message: 'A confirmed termination requires a completed provider state',
    })
  }
})
export type TerminationResult = z.infer<typeof TerminationResultSchema>

/** What the provider declares it can do. The registry checks it against members. */
export const ProviderCapabilitiesSchema = z.object({
  id: z.string().trim().min(1).max(64),
  termination: z.enum(['provider-status', 'documented-synchronous-delete', 'none']),
  cost: z.enum(['provider-reported', 'unavailable']),
  recoverBy: z.enum(['idempotency-key', 'known-id', 'unsupported']),
}).strict()
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>

/** The experimental provider boundary. `terminate` is the only termination producer. */
export interface ExecutionProvider extends Omit<ExecutionAdapter, 'terminate'> {
  readonly capabilities: ProviderCapabilities
  terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<TerminationResult>
  /** Required when `capabilities.recoverBy === 'idempotency-key'`. */
  recoverByKey?(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution | undefined>
  /** Required when `capabilities.recoverBy === 'known-id'`. */
  recoverById?(providerExecutionId: string, signal?: AbortSignal): Promise<AdapterExecution | undefined>
}

/** One-entry registry in the MVP: select by id, never route between providers. */
export interface ProviderRegistry {
  select(id: string): ExecutionProvider
}

/**
 * Construction-time capability/member validation.
 *
 * A declared recovery capability without its member is a construction error,
 * not a runtime surprise. `unsupported` must not carry either recovery member.
 */
export function validateProviderCapabilities(provider: ExecutionProvider): void {
  const parsed = ProviderCapabilitiesSchema.safeParse(provider.capabilities)
  if (!parsed.success) {
    const detail = parsed.error.issues.map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`).join('; ')
    throw new MvpValidationError('provider_capability_invalid',
      `Provider ${provider.name} has an invalid capabilities object: ${detail}`)
  }
  const capabilities = parsed.data
  const hasByKey = typeof provider.recoverByKey === 'function'
  const hasById = typeof provider.recoverById === 'function'
  if (capabilities.recoverBy === 'idempotency-key' && !hasByKey) {
    throw new MvpValidationError('provider_capability_invalid',
      `Provider ${capabilities.id} declares recoverBy 'idempotency-key' without recoverByKey`)
  }
  if (capabilities.recoverBy === 'known-id' && !hasById) {
    throw new MvpValidationError('provider_capability_invalid',
      `Provider ${capabilities.id} declares recoverBy 'known-id' without recoverById`)
  }
  if (capabilities.recoverBy === 'unsupported' && (hasByKey || hasById)) {
    throw new MvpValidationError('provider_capability_invalid',
      `Provider ${capabilities.id} declares recoverBy 'unsupported' but implements a recovery member`)
  }
}

/** Validated provider registry. It never falls back to another provider. */
export class ConfiguredProviderRegistry implements ProviderRegistry {
  private readonly providers = new Map<string, ExecutionProvider>()

  constructor(providers: Iterable<ExecutionProvider> = []) {
    for (const provider of providers) this.register(provider)
  }

  register(provider: ExecutionProvider): void {
    validateProviderCapabilities(provider)
    const id = provider.capabilities.id
    if (this.providers.has(id)) {
      throw new MvpValidationError('provider_capability_invalid', `Duplicate provider id: ${id}`)
    }
    this.providers.set(id, provider)
  }

  select(id: string): ExecutionProvider {
    const provider = this.providers.get(id)
    if (!provider) throw new MvpValidationError('provider_capability_invalid', `Unknown provider: ${id}`)
    return provider
  }

  ids(): string[] {
    return [...this.providers.keys()]
  }
}

/** What the provider wrapper observed while tearing a resource down. */
export type TerminationObservation =
  | { outcome: 'provider-destroyed'; providerState: AdapterStatus }
  | { outcome: 'http-404'; detail?: string }
  | { outcome: 'no-response'; detail: string }
  | { outcome: 'inconclusive-response'; detail: string }
  | { outcome: 'provider-refused'; detail: string }
  | { outcome: 'operation-failed'; detail: string }

export const AMBIGUOUS_404_DETAIL =
  'HTTP 404: absence is ambiguous (eventual consistency, wrong id, proxy, or a resource that never existed)'

/**
 * Classify a teardown observation by what is known about the resource, not by
 * whether the HTTP call returned an error.
 *
 * A 404 is never confirmation. A transport error or an inconclusive 5xx is
 * unknown, not failed.
 */
export function classifyTermination(observation: TerminationObservation): TerminationResult {
  switch (observation.outcome) {
    case 'provider-destroyed':
      return { cleanup: 'confirmed', basis: 'provider-destroyed', providerState: observation.providerState }
    case 'http-404':
      return { cleanup: 'unknown', basis: 'ambiguous-404', detail: observation.detail ?? AMBIGUOUS_404_DETAIL }
    case 'no-response':
      return { cleanup: 'unknown', basis: 'no-response', detail: observation.detail }
    case 'inconclusive-response':
      return { cleanup: 'unknown', basis: 'no-response', detail: observation.detail }
    case 'provider-refused':
      return { cleanup: 'failed', basis: 'provider-refused', detail: observation.detail }
    case 'operation-failed':
      return { cleanup: 'failed', basis: 'operation-failed', detail: observation.detail }
  }
}

/** Lifecycle fields derived from a typed termination result. */
export interface TerminationLifecyclePatch {
  cleanup: CleanupStatus
  phase?: LifecyclePhase
  lastError?: string
}

/**
 * The lifecycle translation from §4.7.
 *
 * `confirmed` leaves the workload phase untouched. Both unconfirmed outcomes are
 * recorded in the `cleanup_unknown` phase; the `cleanup` value keeps `unknown`
 * and `failed` distinct.
 */
export function terminationToLifecycle(result: TerminationResult): TerminationLifecyclePatch {
  switch (result.cleanup) {
    case 'confirmed':
      return { cleanup: 'cleanup_confirmed' }
    case 'unknown':
      return { cleanup: 'cleanup_unknown', phase: 'cleanup_unknown', lastError: `${result.basis}: ${result.detail}` }
    case 'failed':
      return { cleanup: 'cleanup_failed', phase: 'cleanup_unknown', lastError: `${result.basis}: ${result.detail}` }
  }
}

/**
 * Lossy v0.1 compatibility view for code that still consumes `AdapterStatus`.
 *
 * The typed result remains authoritative. This view never turns an ambiguous
 * 404 (or any unconfirmed teardown) into `completed`.
 *
 * `unknown` deliberately throws: the v0.1 `AdapterStatus` cannot represent
 * "cleanup unconfirmed" without collapsing it into `failed`, and
 * `reconcilePending` would record `cleanup_failed`. Callers that need the
 * unknown/failed distinction must use `terminationToLifecycle`.
 */
export function terminationToAdapterStatus(result: TerminationResult): AdapterStatus {
  switch (result.cleanup) {
    case 'confirmed':
      return result.providerState
    case 'failed':
      return { state: 'failed', endReason: `cleanup_failed:${result.basis}: ${result.detail}` }
    case 'unknown':
      throw new Error(
        'An unknown teardown has no lossless v0.1 AdapterStatus; use terminationToLifecycle',
      )
  }
}
