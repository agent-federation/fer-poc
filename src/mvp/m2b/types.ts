/**
 * Sandcovery wire shapes used by the M2b wrapper.
 *
 * These are deliberately narrow: only the fields the wrapper classifies on are
 * modelled, and every field is treated as untrusted provider metadata. Unknown
 * fields are ignored (zod strips them) so a provider addition does not break
 * parsing, while a malformed required field is a typed failure.
 */
import { z } from 'zod'

export const SandboxStatusSchema = z.enum([
  'creating',
  'running',
  'paused',
  'destroying',
  'destroyed',
  'failed',
])
export type SandboxStatus = z.infer<typeof SandboxStatusSchema>

export const SandboxCostSchema = z.object({
  estimated_micro_usd: z.number().int().nonnegative(),
  hourly_micro_usd: z.number().int().nonnegative(),
  rate_card_version: z.string().min(1),
})
export type SandboxCost = z.infer<typeof SandboxCostSchema>

/** The egress policy as echoed by the provider. Compared with the request. */
export const EgressEchoSchema = z.object({
  mode: z.enum(['deny_all', 'allow_all', 'allowlist']),
  destinations: z.array(z.string()).optional(),
})
export type EgressEcho = z.infer<typeof EgressEchoSchema>

/**
 * The subset of `Sandbox` the wrapper reads.
 *
 * `end_reason` is kept as an open string on purpose: the documented enum for a
 * destroyed record is `destroyed | expired | gone`, but a new value must be
 * classified conservatively as unknown, not rejected or guessed.
 */
export const SandboxSchema = z.object({
  id: z.string().min(1),
  status: SandboxStatusSchema,
  provider: z.string().nullable().optional(),
  slug: z.string().nullable().optional(),
  created_at: z.string().min(1),
  started_at: z.string().nullable().optional(),
  ended_at: z.string().nullable().optional(),
  expires_at: z.string().min(1),
  egress: EgressEchoSchema,
  cost: SandboxCostSchema.optional(),
  attempts: z.array(z.unknown()).optional(),
  end_reason: z.string().nullable().optional(),
})
export type SandboxRecord = z.infer<typeof SandboxSchema>

export const ExecResultSchema = z.object({
  exit_code: z.number().int(),
  stdout: z.string(),
  stderr: z.string(),
  duration_ms: z.number().int().nonnegative(),
})
export type SandboxExecResult = z.infer<typeof ExecResultSchema>

export const FileEntrySchema = z.object({
  path: z.string().optional(),
  name: z.string().optional(),
  size_bytes: z.number().int().nonnegative().nullable().optional(),
})
export type FileEntry = z.infer<typeof FileEntrySchema>

/** `GET /files` is documented to list `FileEntry`; accept a bare list or a wrapper. */
export const FileListSchema = z.union([
  z.array(FileEntrySchema),
  z.object({ files: z.array(FileEntrySchema) }),
  z.object({ entries: z.array(FileEntrySchema) }),
])
export type FileList = z.infer<typeof FileListSchema>
