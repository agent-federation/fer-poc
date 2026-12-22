/**
 * Identity taxonomy and adapter selection (readiness assessment §4.1, §4.9).
 *
 * Three concepts are kept separate:
 * - `adapterId`: the FER adapter, selected only from trusted configuration.
 * - `backendProvider`: the provider that actually ran the sandbox, reported by
 *   the backend. Evidence, never authority.
 * - `placement`: a request hint passed to the backend. It never selects an
 *   adapter and `placement.providers` is rejected by the MVP request profile.
 */
import { z } from 'zod'
import { ProviderMismatchError } from './errors.ts'
import { MVP_DEFAULT_ADAPTER_ID, MVP_PROVIDER_ENV } from './version.ts'

/** Placement as defined by §4.1. The MVP request profile rejects `providers`. */
export const ExecutionPlacementSchema = z.object({
  slug: z.string().trim().min(1).max(64).optional(),
  providers: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
}).strict()
export type ExecutionPlacement = z.infer<typeof ExecutionPlacementSchema>

/** The three identities recorded in the receipt. */
export const ExecutionIdentitySchema = z.object({
  adapterId: z.string().trim().min(1).max(64),
  backendProvider: z.string().trim().min(1).max(64),
  placement: ExecutionPlacementSchema,
}).strict()
export type ExecutionIdentity = z.infer<typeof ExecutionIdentitySchema>

/** Trusted configuration. It is not part of the request and is never merged into it. */
export interface TrustedAdapterConfig {
  adapterId?: string
}

/**
 * Resolve the adapter id from trusted configuration only.
 *
 * Precedence: explicit trusted config, then `FER_MVP_PROVIDER`, then
 * `sandcovery`. Nothing in the request is read here.
 */
export function resolveAdapterId(
  config: TrustedAdapterConfig = {},
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = config.adapterId ?? env[MVP_PROVIDER_ENV]
  const trimmed = configured?.trim()
  return trimmed ? trimmed : MVP_DEFAULT_ADAPTER_ID
}

/** The only request data involved in provider selection: an assertion to check. */
export interface ProviderAssertingRequest {
  experiment: { provider: string }
}

/**
 * Fail closed when the request's provider assertion disagrees with the adapter
 * selected from trusted configuration. Called before lifecycle persistence and
 * before any provider call.
 */
export function assertProviderAssertion(assertedProvider: string, adapterId: string): void {
  if (assertedProvider !== adapterId) throw new ProviderMismatchError(assertedProvider, adapterId)
}

export function assertRequestProvider(request: ProviderAssertingRequest, adapterId: string): void {
  assertProviderAssertion(request.experiment.provider, adapterId)
}

/** Build and validate the receipt identity. `backendProvider` is provider-reported. */
export function executionIdentity(input: {
  adapterId: string
  backendProvider: string
  placement?: ExecutionPlacement
}): ExecutionIdentity {
  return ExecutionIdentitySchema.parse({
    adapterId: input.adapterId,
    backendProvider: input.backendProvider,
    placement: input.placement ?? {},
  })
}
