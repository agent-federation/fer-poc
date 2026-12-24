/**
 * M2a error classification and the wire-error builder.
 *
 * `MvpError.code` is an open string in the frozen M1 schema, so the M2a codes
 * below extend the vocabulary without changing the M1 modules.
 */
import type { Digest } from '../../contract.ts'
import { MvpErrorSchema, type MvpArtifact, type MvpError, type MvpReceipt, type MvpVerificationReport } from '../response.ts'
import { MVP_VERSION } from '../version.ts'

export type M2aErrorCode =
  | 'artifact_integrity_mismatch'
  | 'path_invalid'
  | 'output_limit_exceeded'
  | 'egress_mismatch'
  | 'execution_failed'
  | 'execution_timed_out'
  | 'output_collection_timed_out'
  | 'output_collection_failed'
  | 'execution_cancelled'
  | 'create_ambiguous'
  | 'usage_inconsistent'
  | 'response_too_large'
  | 'lifecycle_failed'
  | 'lifecycle_persistence_failed'
  | 'cleanup_timeout'
  | 'internal_error'

/** A bounded, classified M2a failure. */
export class M2aError extends Error {
  constructor(readonly code: M2aErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'M2aError'
  }
}

export const errorText = (error: unknown): string =>
  String(error instanceof Error ? error.message : error)

const MAX_CODE_BYTES = 128
const MAX_MESSAGE_BYTES = 4000
const TRUNCATION_MARKER = '...[truncated]'

const bound = (text: string, maxBytes: number): string => {
  const bytes = Buffer.byteLength(text)
  if (bytes <= maxBytes) return text
  let end = Math.min(text.length, maxBytes)
  while (end > 0 && Buffer.byteLength(text.slice(0, end)) > maxBytes) end -= 1
  return `${text.slice(0, end)}${TRUNCATION_MARKER}`
}

export interface MvpErrorInput {
  code: string
  message: string
  executionId?: string
  requestDigest?: Digest
  partial?: { receipt?: MvpReceipt; report?: MvpVerificationReport; artifacts?: MvpArtifact[] }
  lifecycle?: MvpError['lifecycle']
}

/** Build a schema-valid wire error with bounded code and message fields. */
export function buildMvpError(input: MvpErrorInput): MvpError {
  return MvpErrorSchema.parse({
    mvpVersion: MVP_VERSION,
    kind: 'error',
    ...(input.executionId ? { executionId: input.executionId } : {}),
    ...(input.requestDigest ? { requestDigest: input.requestDigest } : {}),
    code: bound(input.code.trim() || 'internal_error', MAX_CODE_BYTES),
    message: bound(input.message.trim() || 'Unspecified error', MAX_MESSAGE_BYTES),
    ...(input.partial && Object.keys(input.partial).length ? { partial: input.partial } : {}),
    ...(input.lifecycle ? { lifecycle: input.lifecycle } : {}),
  })
}
