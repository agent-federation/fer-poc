/**
 * M2b errors: configuration, secret custody, provider transport and artifacts.
 *
 * Every message is bounded and none of them may contain a credential. Provider
 * error text is redacted before it is stored in an error (see `client.ts`).
 */

import type { ExecutionCost } from '../../contract.ts'
import { AmbiguousCreateError } from '../../errors.ts'
import type { TerminationResult } from '../termination.ts'

export type M2bConfigErrorCode =
  | 'provider_missing'
  | 'provider_unknown'
  | 'live_flag_missing'
  | 'slug_missing'
  | 'image_missing'
  | 'placement_conflict'
  | 'key_source_missing'
  | 'key_source_ambiguous'
  | 'key_source_invalid'
  | 'spend_cap_missing'
  | 'spend_cap_invalid'

/** Trusted-configuration failure. Fails closed, before any provider object exists. */
export class M2bConfigError extends Error {
  constructor(readonly code: M2bConfigErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'M2bConfigError'
  }
}

export type M2bSecretErrorCode = 'empty' | 'invalid' | 'file_mode' | 'file_type' | 'fd_invalid' | 'read_failed'

/** Key-custody failure. The message names the source, never its contents. */
export class M2bSecretError extends Error {
  constructor(readonly code: M2bSecretErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'M2bSecretError'
  }
}

/**
 * A typed Sandcovery API failure.
 *
 * `status` is the HTTP status, or 0 when no HTTP response was usable.
 * `providerCode` is the documented `error` code when the body carried one, else
 * a client classification (`transport_error`, `client_timeout`,
 * `client_aborted`, `invalid_response`, `http_error`).
 */
export class SandcoveryApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly providerCode: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'SandcoveryApiError'
  }
}

export type M2bArtifactErrorCode =
  | 'path_invalid'
  | 'artifact_too_large'
  | 'artifact_truncated'
  | 'artifact_integrity'
  | 'artifact_unavailable'

/** Artifact collection failure. Bytes and digests are always recomputed locally. */
export class M2bArtifactError extends Error {
  constructor(readonly code: M2bArtifactErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'M2bArtifactError'
  }
}

export type M2bExecErrorCode = 'invalid_response' | 'refused' | 'output_too_large'

/** Exec failure. A non-zero exit code is a result and never reaches this error. */
export class M2bExecError extends Error {
  constructor(readonly code: M2bExecErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'M2bExecError'
  }
}

/** Provider evidence preserved on a create failure (never a credential). */
export interface SandboxEvidence {
  sandboxId?: string
  expiresAt?: string
  cost?: ExecutionCost
  attempts?: unknown[]
}

/** A definite create failure that may still carry a sandbox record for cleanup evidence. */
export class M2bCreateError extends Error {
  constructor(
    message: string,
    readonly evidence: SandboxEvidence = {},
    readonly termination?: TerminationResult,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'M2bCreateError'
  }
}

/**
 * A create whose resource existence is unresolved.
 *
 * It extends the frozen `AmbiguousCreateError` so the M2a runner records
 * `cleanup_unknown` instead of claiming that nothing was created.
 */
export class M2bAmbiguousCreateError extends AmbiguousCreateError {
  constructor(
    message: string,
    executionId: string,
    readonly evidence: SandboxEvidence = {},
    readonly termination?: TerminationResult,
    options?: ErrorOptions,
  ) {
    super(message, executionId, options)
    this.name = 'M2bAmbiguousCreateError'
  }
}

export const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Bound a diagnostic string without splitting a UTF-16 surrogate pair. */
export function boundedText(text: string, maxChars = 800): string {
  if (text.length <= maxChars) return text
  const marker = '...[truncated]'
  let end = Math.max(0, maxChars - marker.length)
  const code = text.charCodeAt(end - 1)
  if (code >= 0xd800 && code <= 0xdbff) end -= 1
  return `${text.slice(0, end)}${marker}`
}
