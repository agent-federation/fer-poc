/**
 * Experimental wire response schemas (readiness assessment §4.5).
 *
 * Runtime schemas, not TypeScript interfaces alone: the wire is a discriminated
 * union validated at ingress. Cross-field authority predicates live in
 * `predicates.ts`, not here.
 */
import { z } from 'zod'
import {
  ArtifactRefSchema,
  DigestSchema,
  ExecutionReceiptSchema,
  FER_VERSION,
} from '../contract.ts'
import { CLEANUP_STATUSES, LIFECYCLE_PHASES } from '../lifecycle.ts'
import { ExecutionIdentitySchema } from './identity.ts'
import { TerminationResultSchema } from './termination.ts'
import { MVP_VERSION } from './version.ts'

/** Mirrors `VerificationReport` from the v0.1 verifier without importing its runtime. */
export const VerificationCheckSchema = z.object({
  id: z.string().min(1),
  outcome: z.enum(['PASS', 'FAIL', 'NOT_EVALUATED']),
  detail: z.string().optional(),
}).strict()

export const VerificationLimitationSchema = z.object({
  code: z.string().min(1),
  detail: z.string(),
}).strict()

export const VerificationReportSchema = z.object({
  ferVersion: z.literal(FER_VERSION),
  executionId: z.string().min(1),
  verdict: z.enum(['PASS', 'FAIL', 'INCOMPLETE']),
  checks: z.array(VerificationCheckSchema),
  limitations: z.array(VerificationLimitationSchema),
}).strict()

/** A collected output artifact together with its transported bytes. */
export const MvpArtifactSchema = ArtifactRefSchema.extend({
  encoding: z.literal('base64'),
  data: z.string(),
})

/**
 * Authoritative workload outcome.
 *
 * The §4.5 sketch writes `exitCode: number`, while the §4.8 authority table says
 * it is required when `status === 'completed'`. §4.8 is the authority for
 * workload fields, so it is optional here and required for `completed`; a
 * timed-out or cancelled command may have no exit code.
 */
export const WorkloadResultSchema = z.object({
  status: z.enum(['completed', 'failed', 'timed_out', 'cancelled']),
  exitCode: z.number().int().optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
  endedAt: z.string().datetime({ offset: true }).optional(),
  durationMs: z.number().int().nonnegative(),
}).strict().superRefine((value, ctx) => {
  if (value.status === 'completed' && value.exitCode === undefined) {
    ctx.addIssue({ code: 'custom', path: ['exitCode'], message: 'exitCode is required when status is completed' })
  }
  if (value.startedAt && value.endedAt && Date.parse(value.startedAt) > Date.parse(value.endedAt)) {
    ctx.addIssue({ code: 'custom', path: ['endedAt'], message: 'endedAt precedes startedAt' })
  }
})

/**
 * Usage is mixed measured/claim data. `costSource` says which: `provider`
 * requires the provider-reported amount, `unavailable` must not invent one.
 */
export const MvpUsageSchema = z.object({
  commandDurationMs: z.number().int().nonnegative(),
  wallMs: z.number().int().nonnegative(),
  outputBytes: z.number().int().nonnegative(),
  providerCostMicroUsd: z.number().int().nonnegative().optional(),
  costSource: z.enum(['provider', 'unavailable']),
}).strict().superRefine((value, ctx) => {
  if (value.costSource === 'provider' && value.providerCostMicroUsd === undefined) {
    ctx.addIssue({ code: 'custom', path: ['providerCostMicroUsd'], message: 'costSource provider requires providerCostMicroUsd' })
  }
  if (value.costSource === 'unavailable' && value.providerCostMicroUsd !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['providerCostMicroUsd'], message: 'costSource unavailable cannot carry a provider cost' })
  }
})

export const MvpReceiptSchema = z.object({
  mvpVersion: z.literal(MVP_VERSION),
  requestDigest: DigestSchema,
  identity: ExecutionIdentitySchema,
  /** Nested v0.1 receipt: compatibility only, never authoritative for teardown. */
  execution: ExecutionReceiptSchema,
  /** Authoritative workload outcome. */
  workload: WorkloadResultSchema,
  /** Teardown outcome, independent of the workload. */
  termination: TerminationResultSchema,
  usage: MvpUsageSchema,
}).strict()

export const MvpResultSchema = z.object({
  mvpVersion: z.literal(MVP_VERSION),
  kind: z.literal('result'),
  executionId: z.string().trim().min(1).max(128),
  requestDigest: DigestSchema,
  receipt: MvpReceiptSchema,
  report: VerificationReportSchema,
  artifacts: z.array(MvpArtifactSchema).max(64),
}).strict()

/**
 * What a caller can do about an incomplete execution.
 *
 * `supported: false` is a complete answer: it states that this runtime cannot re-collect the
 * artifact, so the caller must not read a log line to guess. A future collect-only operation
 * fills `providerExecutionId` and `retentionUntil` instead of inventing a second execution.
 */
export const MvpReconcileSchema = z.object({
  supported: z.boolean(),
  reason: z.string().min(1).max(1000),
  providerExecutionId: z.string().min(1).max(256).optional(),
  retentionUntil: z.string().datetime({ offset: true }).optional(),
}).strict()

export const MvpPartialEvidenceSchema = z.object({
  receipt: MvpReceiptSchema.optional(),
  report: VerificationReportSchema.optional(),
  artifacts: z.array(MvpArtifactSchema).max(64).optional(),
  reconcile: MvpReconcileSchema.optional(),
}).strict()

const MvpLifecycleSnapshotSchema = z.object({
  phase: z.enum(LIFECYCLE_PHASES),
  cleanup: z.enum(CLEANUP_STATUSES),
}).strict()

export const MvpErrorSchema = z.object({
  mvpVersion: z.literal(MVP_VERSION),
  kind: z.literal('error'),
  executionId: z.string().trim().min(1).max(128).optional(),
  requestDigest: DigestSchema.optional(),
  code: z.string().trim().min(1).max(128),
  message: z.string().min(1).max(4000),
  partial: MvpPartialEvidenceSchema.optional(),
  lifecycle: MvpLifecycleSnapshotSchema.optional(),
}).strict()

export const MvpResponseSchema = z.discriminatedUnion('kind', [MvpResultSchema, MvpErrorSchema])

export type MvpVerificationReport = z.infer<typeof VerificationReportSchema>
export type MvpArtifact = z.infer<typeof MvpArtifactSchema>
export type WorkloadResult = z.infer<typeof WorkloadResultSchema>
export type MvpUsage = z.infer<typeof MvpUsageSchema>
export type MvpReceipt = z.infer<typeof MvpReceiptSchema>
export type MvpResult = z.infer<typeof MvpResultSchema>
export type MvpPartialEvidence = z.infer<typeof MvpPartialEvidenceSchema>
export type MvpReconcile = z.infer<typeof MvpReconcileSchema>
export type MvpError = z.infer<typeof MvpErrorSchema>
export type MvpResponse = z.infer<typeof MvpResponseSchema>
