/**
 * FER v0.1 execution contract: a bounded task envelope and an execution receipt.
 *
 * The contract is deliberately provider-neutral. Provider-specific guarantees are
 * claims in the receipt, not properties of the contract.
 */
import { z } from 'zod'

export const FER_VERSION = '0.1' as const
export const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/
export const DigestSchema = z.string().regex(DIGEST_PATTERN, 'Expected sha256:<64 lowercase hex>')
export type Digest = z.infer<typeof DigestSchema>

const AbsolutePathSchema = z.string().regex(/^\//, 'Expected an absolute sandbox path')

/** A content-addressed input or output artifact. `path` is where the worker sees it. */
export const ArtifactRefSchema = z.object({
  id: z.string().trim().min(1).max(256),
  path: AbsolutePathSchema,
  digest: DigestSchema,
  bytes: z.number().int().nonnegative(),
  mediaType: z.string().trim().min(1).max(256).default('application/octet-stream'),
}).strict()
export type ArtifactRef = z.infer<typeof ArtifactRefSchema>

/** Outbound network policy. `deny_all` is the FER default and must be explicit. */
export const EgressPolicySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('deny_all') }).strict(),
  z.object({ mode: z.literal('allow_all') }).strict(),
  z.object({ mode: z.literal('allowlist'), destinations: z.array(z.string().trim().min(1)).min(1) }).strict(),
])
export type EgressPolicy = z.infer<typeof EgressPolicySchema>

export const ExecutionLimitsSchema = z.object({
  ttlSeconds: z.number().int().min(60).max(86_400),
  commandTimeoutSeconds: z.number().int().min(1).max(86_400),
  maxOutputBytes: z.number().int().min(1).max(64 * 1024 * 1024),
}).strict()
export type ExecutionLimits = z.infer<typeof ExecutionLimitsSchema>

/** The task envelope sent to an execution backend. It grants nothing outside its inputs. */
export const ExecutionRequestSchema = z.object({
  ferVersion: z.literal(FER_VERSION),
  executionId: z.string().trim().min(1).max(128),
  taskId: z.string().trim().min(1).max(128),
  policyVersion: z.string().trim().min(1).max(128),
  inputs: z.array(ArtifactRefSchema).min(1).max(16),
  command: z.string().min(1).max(64 * 1024),
  cwd: AbsolutePathSchema.optional(),
  /** Non-secret environment only. Never place credentials here. */
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string()).optional(),
  image: z.string().trim().min(1).max(512).optional(),
  limits: ExecutionLimitsSchema,
  egress: EgressPolicySchema,
  /** Optional placement policy. Adapters must fail closed when they cannot honor it. */
  placement: z.object({
    slug: z.string().trim().min(1).max(64).optional(),
    providers: z.array(z.string().trim().min(1).max(64)).max(16).optional(),
  }).strict().optional(),
  expectedOutput: z.object({
    paths: z.array(AbsolutePathSchema).max(16).optional(),
    schema: z.string().trim().min(1).max(128).optional(),
  }).strict().optional(),
}).strict().superRefine((request, ctx) => {
  const ids = new Set(request.inputs.map(input => input.id))
  if (ids.size !== request.inputs.length) ctx.addIssue({ code: 'custom', message: 'Duplicate input artifact IDs' })
  const paths = new Set(request.inputs.map(input => input.path))
  if (paths.size !== request.inputs.length) ctx.addIssue({ code: 'custom', message: 'Duplicate input artifact paths' })
})
export type ExecutionRequest = z.infer<typeof ExecutionRequestSchema>

export const TERMINAL_STATUSES = ['completed', 'failed', 'timed_out', 'cancelled'] as const
export const ExecutionStatusSchema = z.enum(TERMINAL_STATUSES)
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>

/** A producer's assertion about a check. Never a verifier result. */
export const ProducerClaimSchema = z.object({
  checkId: z.string().regex(/^fer\.claim\.[a-z0-9-]+$/),
  outcome: z.enum(['PASS', 'FAIL', 'UNSUPPORTED', 'NOT_EVALUATED']),
  detail: z.string().max(1000).optional(),
}).strict()
export const ProducerClaimsSchema = z.object({
  checkerId: z.string().trim().min(1).max(128),
  checkerVersion: z.string().trim().min(1).max(64),
  claims: z.array(ProducerClaimSchema).max(32),
}).strict()
export type ProducerClaims = z.infer<typeof ProducerClaimsSchema>

export const ExecutionCostSchema = z.object({
  estimatedMicroUsd: z.number().int().nonnegative(),
  hourlyMicroUsd: z.number().int().nonnegative().optional(),
  rateCardVersion: z.string().trim().min(1).max(64).optional(),
}).strict()
export type ExecutionCost = z.infer<typeof ExecutionCostSchema>

/** What the backend reports after an execution ends. */
export const ExecutionReceiptSchema = z.object({
  ferVersion: z.literal(FER_VERSION),
  executionId: z.string().trim().min(1).max(128),
  taskId: z.string().trim().min(1).max(128),
  status: ExecutionStatusSchema,
  provider: z.string().trim().min(1).max(64),
  slug: z.string().trim().min(1).max(128),
  providerExecutionId: z.string().trim().min(1).max(256),
  createdAt: z.string().datetime({ offset: true }),
  startedAt: z.string().datetime({ offset: true }).optional(),
  endedAt: z.string().datetime({ offset: true }).optional(),
  endReason: z.string().max(512).optional(),
  exitCode: z.number().int().optional(),
  durationMs: z.number().int().nonnegative().optional(),
  egress: EgressPolicySchema,
  inputDigests: z.record(z.string(), DigestSchema),
  outputs: z.array(ArtifactRefSchema).max(64),
  cost: ExecutionCostSchema.optional(),
  attempts: z.array(z.unknown()).max(16).optional(),
  producerClaims: ProducerClaimsSchema,
  limitations: z.array(z.string().max(512)).max(32).optional(),
}).strict()
export type ExecutionReceipt = z.infer<typeof ExecutionReceiptSchema>

export function isDigest(value: unknown): value is Digest {
  return typeof value === 'string' && DIGEST_PATTERN.test(value)
}