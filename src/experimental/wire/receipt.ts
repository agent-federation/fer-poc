/**
 * EXPERIMENTAL / NON-NORMATIVE: strict structural ingress for the FER v0.2
 * ExecutionReceipt.
 *
 * SOURCE: pinned FER execution contract v0.2.3.3.11 §3.1 (receipt and
 * supporting types), §7 (CleanupSubject), §8/§8.1 (termination and cleanup
 * evidence), §9 (output limits and stream evidence), §10.1 step 1 (producer
 * structural validation rejects the whole input) and §11.4 (strict JSON
 * parsing). The B-1/B-2/B-3 boundaries follow the E1b owner decisions
 * recorded on PR #41.
 *
 * Structural ingress only. This module evaluates no semantic predicate,
 * computes no digest, canonicalizes nothing, resolves no registry entry and
 * imports no provider, lifecycle, ledger, evaluator or report code.
 * `ok: true` means structurally well-formed, never conformant or verified.
 */
import type { Limitation } from '../fer-types.ts'
import {
  DEFAULT_MAX_JSON_BYTES,
  DEFAULT_MAX_JSON_DEPTH,
  isWellFormedUnicode,
  parseStrictJson,
  type JsonObject,
  type JsonValue,
  type StrictJsonProblem,
} from './strict-json.ts'
import type { ArtifactRef, Digest, EgressPolicy } from './execution-request.ts'

// ---------------------------------------------------------------------------
// Wire types (§3.1, §7, §8, §8.1, §9)
// ---------------------------------------------------------------------------

/** §2 `FerVersion`. Its semver content is a `contract/1` predicate, not ingress. */
export type FerVersion = string

export type ActualPlacement = {
  provider: string
  slug: string
  providerApiVersion: string
  configurationDigest?: Digest
}

export type ExecutionCost = {
  estimatedMicroUsd: number
  hourlyMicroUsd?: number
  rateCardVersion?: string
}

export const ADAPTER_STATUS_STATES = [
  'provisioning', 'running', 'completed', 'failed', 'timed_out', 'cancelled',
] as const
export type AdapterStatusState = (typeof ADAPTER_STATUS_STATES)[number]

export type AdapterStatus = {
  state: AdapterStatusState
  startedAt?: string
  endedAt?: string
  endReason?: string
  cost?: ExecutionCost
  attempts?: unknown[]
}

export const PRODUCER_CLAIM_CHECK_IDS = ['fer.claim.exit-code', 'fer.claim.egress-policy'] as const
export type ProducerClaimCheckId = (typeof PRODUCER_CLAIM_CHECK_IDS)[number]

export const PRODUCER_CLAIM_OUTCOMES = ['PASS', 'FAIL', 'UNSUPPORTED', 'NOT_EVALUATED'] as const
export type ProducerClaimOutcome = (typeof PRODUCER_CLAIM_OUTCOMES)[number]

export type ExitCodeClaim = {
  checkId: 'fer.claim.exit-code'
  outcome: ProducerClaimOutcome
  detail?: string
}

export type EgressClaim = {
  checkId: 'fer.claim.egress-policy'
  outcome: ProducerClaimOutcome
  detail?: string
}

export type ProducerClaims = {
  checkerId: string
  checkerVersion: string
  claims: [ExitCodeClaim, EgressClaim]
}

export type CleanupSubject =
  | { kind: 'provider_resource'; providerExecutionId: string }
  | { kind: 'execution_lookup'; executionId: string }

export const REGISTRY_ENTRY_TYPES = [
  'absence_policy', 'response_shape', 'schema_artifact', 'conformance_evidence',
  'policy_status', 'stream_evidence', 'destruction_observation',
] as const
export type RegistryEntryType = (typeof REGISTRY_ENTRY_TYPES)[number]

export type RegistryRef = {
  registryId: string
  registryVersion: string
  entryType: RegistryEntryType
  entryId: string
  entryDigest: Digest
}

export type AbsenceObservation = {
  observedAt: string
  responseDigest: Digest
}

export type ConfirmedEvidence =
  | { kind: 'provider_confirmed_destruction'; providerExecutionId: string; bindingDigest: Digest; providerApiVersion: string; destructionObservationId: string; destructionObservationDigest: Digest; observedAt: string }
  | { kind: 'provider_confirmed_absent'; subject: CleanupSubject; registryRef: RegistryRef; policyRef: string; policyDigest: Digest; providerApiVersion: string; responseDigest: Digest; observedAt: string }
  | { kind: 'documented_synchronous_deletion'; providerExecutionId: string; registryRef: RegistryRef; policyRef: string; policyDigest: Digest; providerApiVersion: string; responseDigest: Digest; observedAt: string }
  | { kind: 'documented_absent'; subject: CleanupSubject; registryRef: RegistryRef; policyRef: string; policyDigest: Digest; providerApiVersion: string; responseDigest: Digest; observedAt: string }
  | { kind: 'observed_absent_after_termination'; providerExecutionId: string; registryRef: RegistryRef; policyRef: string; policyDigest: Digest; providerApiVersion: string; observations: AbsenceObservation[] }

export type UnknownEvidence =
  | { kind: 'ambiguous_404'; subject: CleanupSubject; observedAt: string; operation: 'delete' | 'lookup' | 'inspect'; detail: string }
  | { kind: 'insufficient_absence'; subject: CleanupSubject; observedAt: string; detail: string }
  | { kind: 'teardown_unknown'; providerExecutionId?: string; observedAt: string; detail: string }
  | { kind: 'ownership_unverified'; subject: CleanupSubject; observedAt: string; detail: string }

export type FailedEvidence = {
  kind: 'teardown_failed'
  providerExecutionId: string
  observedAt: string
  detail: string
}

export type CleanupNotAttemptedEvidence =
  | { kind: 'preflight_validation'; detail: string }
  | { kind: 'not_created'; reason: 'adapter_confirmed_no_resource' | 'provider_rejected_before_resource'; policyRef?: string }

export const CONFIRMED_EVIDENCE_KINDS = [
  'provider_confirmed_destruction', 'provider_confirmed_absent',
  'documented_synchronous_deletion', 'documented_absent',
  'observed_absent_after_termination',
] as const

export const UNKNOWN_EVIDENCE_KINDS = [
  'ambiguous_404', 'insufficient_absence', 'teardown_unknown', 'ownership_unverified',
] as const

export const FAILED_EVIDENCE_KINDS = ['teardown_failed'] as const
export const NOT_ATTEMPTED_EVIDENCE_KINDS = ['preflight_validation', 'not_created'] as const

export const EVIDENCE_KINDS = [
  ...CONFIRMED_EVIDENCE_KINDS,
  ...UNKNOWN_EVIDENCE_KINDS,
  ...FAILED_EVIDENCE_KINDS,
  ...NOT_ATTEMPTED_EVIDENCE_KINDS,
] as const
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number]

export type EvidenceFamily = 'confirmed' | 'unknown' | 'failed' | 'not_attempted'

/** §8/§8.1 evidence families. The cleanup discriminator must agree with this. */
export const EVIDENCE_FAMILY: Readonly<Record<EvidenceKind, EvidenceFamily>> = Object.freeze({
  provider_confirmed_destruction: 'confirmed',
  provider_confirmed_absent: 'confirmed',
  documented_synchronous_deletion: 'confirmed',
  documented_absent: 'confirmed',
  observed_absent_after_termination: 'confirmed',
  ambiguous_404: 'unknown',
  insufficient_absence: 'unknown',
  teardown_unknown: 'unknown',
  ownership_unverified: 'unknown',
  teardown_failed: 'failed',
  preflight_validation: 'not_attempted',
  not_created: 'not_attempted',
})

export type TerminationResult =
  | { cleanup: 'confirmed'; evidence: ConfirmedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'unknown'; evidence: UnknownEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'failed'; evidence: FailedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'not_attempted'; evidence: CleanupNotAttemptedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }

/** §3.1: a receipt represents a created resource, so `not_attempted` is excluded. */
export type ReceiptCleanupResult = TerminationResult & {
  cleanup: 'confirmed' | 'unknown' | 'failed'
}

export const STREAM_COMPLETENESS_KINDS = ['provider_reported', 'adapter_enforced', 'unknown'] as const
export type StreamCompletenessKind = (typeof STREAM_COMPLETENESS_KINDS)[number]

export type StreamCompletenessEvidence =
  | { kind: 'provider_reported'; value: 'complete' | 'truncated'; providerEvidenceId: string; providerEvidenceDigest: Digest }
  | { kind: 'adapter_enforced'; value: 'truncated'; reason: 'adapter_budget'; limitBytes: number }
  | { kind: 'unknown'; reason: 'no_provider_length' | 'no_provider_statement' | 'unverifiable' }

export type StreamLimitEvidence = {
  retainedBytes: number
  observedBytes: number
  providerTotalBytes?: number
  completeness: StreamCompletenessEvidence
}

export const ENFORCEMENT_MODES = ['adapter', 'provider', 'both', 'unsupported'] as const
export type EnforcementMode = (typeof ENFORCEMENT_MODES)[number]

export type OutputLimitEvidence = {
  maxOutputBytes: number
  artifactBytes: number
  maxStdoutBytes: number
  stdout: StreamLimitEvidence
  maxStderrBytes: number
  stderr: StreamLimitEvidence
  enforcement: EnforcementMode
}

export const EXECUTION_STATUSES = ['completed', 'failed', 'timed_out', 'cancelled'] as const
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number]

/**
 * §3.1 `ExecutionReceipt`.
 *
 * `contractVersion` is a plain string here because structural ingress accepts
 * every well-formed string except the `'0.1'` legacy route; `'0.2'` is the
 * normal path and other strings are left to the `contract/1` predicate.
 */
export type ExecutionReceipt = {
  contractVersion: string
  ferVersion: FerVersion
  requestDigest: Digest
  executionId: string
  taskId: string
  policyVersion: string
  status: ExecutionStatus
  actualPlacement: ActualPlacement
  providerExecutionId: string
  capabilityDigest: Digest
  createdAt: string
  startedAt?: string
  endedAt?: string
  endReason?: string
  exitCode?: number
  durationMs?: number
  egress: EgressPolicy
  inputDigests: Record<string, Digest>
  outputs: ArtifactRef[]
  outputLimits: OutputLimitEvidence
  cleanup: ReceiptCleanupResult
  cost?: ExecutionCost
  attempts?: unknown[]
  producerClaims: ProducerClaims
  limitations: Limitation[]
}

// ---------------------------------------------------------------------------
// Problems and results
// ---------------------------------------------------------------------------

export type ReceiptValidationPhase = 'strict-schema' | 'cleanup-legality'

export type ReceiptProblemCode =
  | 'receipt-not-object'
  | 'unknown-field'
  | 'missing-field'
  | 'null-not-allowed'
  | 'type-mismatch'
  | 'invalid-discriminant'
  | 'digest-invalid'
  | 'unicode-invalid'
  | 'numeric-domain'
  | 'provider-execution-id-empty'
  | 'duplicate-allowlist-destination'
  | 'cleanup-not-attempted'
  | 'cleanup-evidence-mismatch'

export type ReceiptProblem = {
  phase: ReceiptValidationPhase
  code: ReceiptProblemCode
  path: string
  detail: string
}

export type ExecutionReceiptRejection = {
  phase: ReceiptValidationPhase
  detail: string
  problems: ReceiptProblem[]
  /** Echoed only when `executionId` is a well-formed string; never a validation claim. */
  executionId?: string
}

/**
 * `'0.1'` is a defined legacy wire version. E1b does not own the legacy path,
 * so it hands the value back instead of validating a v0.1 receipt as v0.2.
 */
export type ExecutionReceiptLegacyRoute = {
  ok: false
  disposition: 'legacy'
  contractVersion: '0.1'
  detail: string
}

export type ExecutionReceiptValidationResult =
  | { ok: true; receipt: ExecutionReceipt }
  | ExecutionReceiptLegacyRoute
  | { ok: false; disposition: 'rejected'; rejection: ExecutionReceiptRejection }

export type ExecutionReceiptIngressResult =
  | { ok: true; receipt: ExecutionReceipt }
  | ExecutionReceiptLegacyRoute
  | { ok: false; disposition: 'json'; problem: StrictJsonProblem }
  | { ok: false; disposition: 'rejected'; rejection: ExecutionReceiptRejection }

export type ParseExecutionReceiptOptions = {
  maxBytes?: number
  maxDepth?: number
}

/** Explicit ingress cap for one receipt document; not a contract value. */
export const MAX_EXECUTION_RECEIPT_BYTES = DEFAULT_MAX_JSON_BYTES

// ---------------------------------------------------------------------------
// Closed value sets
// ---------------------------------------------------------------------------

const EXECUTION_STATUS_SET: ReadonlySet<string> = new Set(EXECUTION_STATUSES)
const ADAPTER_STATUS_STATE_SET: ReadonlySet<string> = new Set(ADAPTER_STATUS_STATES)
const ENFORCEMENT_MODE_SET: ReadonlySet<string> = new Set(ENFORCEMENT_MODES)
const PRODUCER_CLAIM_CHECK_ID_SET: ReadonlySet<string> = new Set(PRODUCER_CLAIM_CHECK_IDS)
const PRODUCER_CLAIM_OUTCOME_SET: ReadonlySet<string> = new Set(PRODUCER_CLAIM_OUTCOMES)
const REGISTRY_ENTRY_TYPE_SET: ReadonlySet<string> = new Set(REGISTRY_ENTRY_TYPES)
const CLEANUP_WIRE_VALUE_SET: ReadonlySet<string> = new Set(['confirmed', 'unknown', 'failed', 'not_attempted'])
const PROVIDER_REPORTED_VALUE_SET: ReadonlySet<string> = new Set(['complete', 'truncated'])
const ADAPTER_TRUNCATION_VALUE_SET: ReadonlySet<string> = new Set(['truncated'])
const ADAPTER_TRUNCATION_REASON_SET: ReadonlySet<string> = new Set(['adapter_budget'])
const UNKNOWN_COMPLETENESS_REASON_SET: ReadonlySet<string> = new Set(['no_provider_length', 'no_provider_statement', 'unverifiable'])
const AMBIGUOUS_404_OPERATION_SET: ReadonlySet<string> = new Set(['delete', 'lookup', 'inspect'])
const NOT_CREATED_REASON_SET: ReadonlySet<string> = new Set(['adapter_confirmed_no_resource', 'provider_rejected_before_resource'])

// ---------------------------------------------------------------------------
// Exact-key sets
// ---------------------------------------------------------------------------

const RECEIPT_KEYS: ReadonlySet<string> = new Set([
  'contractVersion', 'ferVersion', 'requestDigest', 'executionId', 'taskId', 'policyVersion',
  'status', 'actualPlacement', 'providerExecutionId', 'capabilityDigest', 'createdAt',
  'startedAt', 'endedAt', 'endReason', 'exitCode', 'durationMs', 'egress', 'inputDigests',
  'outputs', 'outputLimits', 'cleanup', 'cost', 'attempts', 'producerClaims', 'limitations',
])
const RECEIPT_REQUIRED = [
  'contractVersion', 'ferVersion', 'requestDigest', 'executionId', 'taskId', 'policyVersion',
  'status', 'actualPlacement', 'providerExecutionId', 'capabilityDigest', 'createdAt',
  'egress', 'inputDigests', 'outputs', 'outputLimits', 'cleanup', 'producerClaims', 'limitations',
]

const ACTUAL_PLACEMENT_KEYS: ReadonlySet<string> = new Set(['provider', 'slug', 'providerApiVersion', 'configurationDigest'])
const ACTUAL_PLACEMENT_REQUIRED = ['provider', 'slug', 'providerApiVersion']

const EXECUTION_COST_KEYS: ReadonlySet<string> = new Set(['estimatedMicroUsd', 'hourlyMicroUsd', 'rateCardVersion'])
const EXECUTION_COST_REQUIRED = ['estimatedMicroUsd']

const ADAPTER_STATUS_KEYS: ReadonlySet<string> = new Set(['state', 'startedAt', 'endedAt', 'endReason', 'cost', 'attempts'])
const ADAPTER_STATUS_REQUIRED = ['state']

const PRODUCER_CLAIMS_KEYS: ReadonlySet<string> = new Set(['checkerId', 'checkerVersion', 'claims'])
const PRODUCER_CLAIMS_REQUIRED = ['checkerId', 'checkerVersion', 'claims']

const PRODUCER_CLAIM_KEYS: ReadonlySet<string> = new Set(['checkId', 'outcome', 'detail'])
const PRODUCER_CLAIM_REQUIRED = ['checkId', 'outcome']

const CLEANUP_KEYS: ReadonlySet<string> = new Set(['cleanup', 'evidence', 'providerStatus', 'limitations'])
const CLEANUP_REQUIRED = ['cleanup', 'evidence']

const LIMITATION_KEYS: ReadonlySet<string> = new Set(['code', 'detail'])
const LIMITATION_REQUIRED = ['code']

const ARTIFACT_KEYS: ReadonlySet<string> = new Set(['id', 'path', 'digest', 'bytes', 'mediaType'])
const ARTIFACT_REQUIRED = ['id', 'path', 'digest', 'bytes', 'mediaType']

const OUTPUT_LIMIT_KEYS: ReadonlySet<string> = new Set([
  'maxOutputBytes', 'artifactBytes', 'maxStdoutBytes', 'stdout',
  'maxStderrBytes', 'stderr', 'enforcement',
])
const OUTPUT_LIMIT_REQUIRED = [...OUTPUT_LIMIT_KEYS]

const STREAM_LIMIT_KEYS: ReadonlySet<string> = new Set(['retainedBytes', 'observedBytes', 'providerTotalBytes', 'completeness'])
const STREAM_LIMIT_REQUIRED = ['retainedBytes', 'observedBytes', 'completeness']

const PROVIDER_REPORTED_KEYS: ReadonlySet<string> = new Set(['kind', 'value', 'providerEvidenceId', 'providerEvidenceDigest'])
const PROVIDER_REPORTED_REQUIRED = [...PROVIDER_REPORTED_KEYS]
const ADAPTER_ENFORCED_KEYS: ReadonlySet<string> = new Set(['kind', 'value', 'reason', 'limitBytes'])
const ADAPTER_ENFORCED_REQUIRED = [...ADAPTER_ENFORCED_KEYS]
const UNKNOWN_COMPLETENESS_KEYS: ReadonlySet<string> = new Set(['kind', 'reason'])
const UNKNOWN_COMPLETENESS_REQUIRED = ['kind', 'reason']

const CLEANUP_SUBJECT_PROVIDER_KEYS: ReadonlySet<string> = new Set(['kind', 'providerExecutionId'])
const CLEANUP_SUBJECT_PROVIDER_REQUIRED = ['kind', 'providerExecutionId']
const CLEANUP_SUBJECT_LOOKUP_KEYS: ReadonlySet<string> = new Set(['kind', 'executionId'])
const CLEANUP_SUBJECT_LOOKUP_REQUIRED = ['kind', 'executionId']

const REGISTRY_REF_KEYS: ReadonlySet<string> = new Set(['registryId', 'registryVersion', 'entryType', 'entryId', 'entryDigest'])
const REGISTRY_REF_REQUIRED = [...REGISTRY_REF_KEYS]

const ABSENCE_OBSERVATION_KEYS: ReadonlySet<string> = new Set(['observedAt', 'responseDigest'])
const ABSENCE_OBSERVATION_REQUIRED = ['observedAt', 'responseDigest']

const EVIDENCE_KEY_SETS: Readonly<Record<EvidenceKind, { keys: ReadonlySet<string>; required: readonly string[] }>> = {
  provider_confirmed_destruction: {
    keys: new Set(['kind', 'providerExecutionId', 'bindingDigest', 'providerApiVersion', 'destructionObservationId', 'destructionObservationDigest', 'observedAt']),
    required: ['kind', 'providerExecutionId', 'bindingDigest', 'providerApiVersion', 'destructionObservationId', 'destructionObservationDigest', 'observedAt'],
  },
  provider_confirmed_absent: {
    keys: new Set(['kind', 'subject', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt']),
    required: ['kind', 'subject', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt'],
  },
  documented_synchronous_deletion: {
    keys: new Set(['kind', 'providerExecutionId', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt']),
    required: ['kind', 'providerExecutionId', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt'],
  },
  documented_absent: {
    keys: new Set(['kind', 'subject', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt']),
    required: ['kind', 'subject', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'responseDigest', 'observedAt'],
  },
  observed_absent_after_termination: {
    keys: new Set(['kind', 'providerExecutionId', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'observations']),
    required: ['kind', 'providerExecutionId', 'registryRef', 'policyRef', 'policyDigest', 'providerApiVersion', 'observations'],
  },
  ambiguous_404: {
    keys: new Set(['kind', 'subject', 'observedAt', 'operation', 'detail']),
    required: ['kind', 'subject', 'observedAt', 'operation', 'detail'],
  },
  insufficient_absence: {
    keys: new Set(['kind', 'subject', 'observedAt', 'detail']),
    required: ['kind', 'subject', 'observedAt', 'detail'],
  },
  teardown_unknown: {
    keys: new Set(['kind', 'providerExecutionId', 'observedAt', 'detail']),
    required: ['kind', 'observedAt', 'detail'],
  },
  ownership_unverified: {
    keys: new Set(['kind', 'subject', 'observedAt', 'detail']),
    required: ['kind', 'subject', 'observedAt', 'detail'],
  },
  teardown_failed: {
    keys: new Set(['kind', 'providerExecutionId', 'observedAt', 'detail']),
    required: ['kind', 'providerExecutionId', 'observedAt', 'detail'],
  },
  preflight_validation: {
    keys: new Set(['kind', 'detail']),
    required: ['kind', 'detail'],
  },
  not_created: {
    keys: new Set(['kind', 'reason', 'policyRef']),
    required: ['kind', 'reason'],
  },
}

// ---------------------------------------------------------------------------
// Shared structural helpers
// ---------------------------------------------------------------------------

type Problems = ReceiptProblem[]

function addProblem(
  problems: Problems,
  phase: ReceiptValidationPhase,
  code: ReceiptProblemCode,
  path: string,
  detail: string,
): void {
  problems.push({ phase, code, path, detail })
}

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function checkExactKeys(
  object: JsonObject,
  allowed: ReadonlySet<string>,
  required: readonly string[],
  path: string,
  problems: Problems,
): void {
  for (const key of Object.keys(object)) {
    if (allowed.has(key)) continue
    addProblem(problems, 'strict-schema', 'unknown-field', `${path}.${key}`, `unknown field ${JSON.stringify(key)}`)
  }
  for (const key of required) {
    if (!Object.hasOwn(object, key)) {
      addProblem(problems, 'strict-schema', 'missing-field', `${path}.${key}`, 'required field is missing')
    }
  }
}

function checkString(value: JsonValue, path: string, problems: Problems): string | undefined {
  if (value === null) {
    addProblem(problems, 'strict-schema', 'null-not-allowed', path, 'explicit null is not a valid string')
    return undefined
  }
  if (typeof value !== 'string') {
    addProblem(problems, 'strict-schema', 'type-mismatch', path, `expected a string, got ${typeof value}`)
    return undefined
  }
  if (!isWellFormedUnicode(value)) {
    addProblem(problems, 'strict-schema', 'unicode-invalid', path, 'string is not a valid Unicode scalar sequence')
    return undefined
  }
  return value
}

function checkNumber(value: JsonValue, path: string, problems: Problems): number | undefined {
  if (value === null) {
    addProblem(problems, 'strict-schema', 'null-not-allowed', path, 'explicit null is not a valid number')
    return undefined
  }
  if (typeof value !== 'number') {
    addProblem(problems, 'strict-schema', 'type-mismatch', path, `expected a number, got ${typeof value}`)
    return undefined
  }
  if (!Number.isFinite(value)) {
    addProblem(problems, 'strict-schema', 'type-mismatch', path, 'number must be finite')
    return undefined
  }
  return value
}

function checkArray(value: JsonValue, path: string, problems: Problems): JsonValue[] | undefined {
  if (value === null) {
    addProblem(problems, 'strict-schema', 'null-not-allowed', path, 'explicit null is not a valid array')
    return undefined
  }
  if (!Array.isArray(value)) {
    addProblem(problems, 'strict-schema', 'type-mismatch', path, 'expected an array')
    return undefined
  }
  return value
}

function checkObject(value: JsonValue, path: string, problems: Problems): JsonObject | undefined {
  if (value === null) {
    addProblem(problems, 'strict-schema', 'null-not-allowed', path, 'explicit null is not a valid object')
    return undefined
  }
  if (!isRecord(value)) {
    addProblem(problems, 'strict-schema', 'type-mismatch', path, 'expected an object')
    return undefined
  }
  return value
}

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/

function checkDigest(value: JsonValue, path: string, problems: Problems): void {
  const digest = checkString(value, path, problems)
  if (digest !== undefined && !DIGEST_PATTERN.test(digest)) {
    addProblem(problems, 'strict-schema', 'digest-invalid', path, 'expected sha256: followed by 64 lowercase hex characters')
  }
}

function checkEnum(
  value: JsonValue,
  allowed: ReadonlySet<string>,
  path: string,
  problems: Problems,
): string | undefined {
  const text = checkString(value, path, problems)
  if (text === undefined) return undefined
  if (!allowed.has(text)) {
    addProblem(problems, 'strict-schema', 'invalid-discriminant', path, `unknown value ${JSON.stringify(text)}`)
    return undefined
  }
  return text
}

function fieldString(object: JsonObject, key: string, path: string, problems: Problems): void {
  if (Object.hasOwn(object, key)) checkString(object[key]!, `${path}.${key}`, problems)
}

function fieldNumber(object: JsonObject, key: string, path: string, problems: Problems): void {
  if (Object.hasOwn(object, key)) checkNumber(object[key]!, `${path}.${key}`, problems)
}

function fieldDigest(object: JsonObject, key: string, path: string, problems: Problems): void {
  if (Object.hasOwn(object, key)) checkDigest(object[key]!, `${path}.${key}`, problems)
}

function fieldValue(
  object: JsonObject,
  key: string,
  path: string,
  problems: Problems,
  validate: (value: JsonValue, path: string, problems: Problems) => void,
): void {
  if (Object.hasOwn(object, key)) validate(object[key]!, `${path}.${key}`, problems)
}

function fieldArray(
  object: JsonObject,
  key: string,
  path: string,
  problems: Problems,
  validate: (value: JsonValue, path: string, problems: Problems) => void,
): void {
  if (!Object.hasOwn(object, key)) return
  const array = checkArray(object[key]!, `${path}.${key}`, problems)
  array?.forEach((entry, index) => validate(entry, `${path}.${key}[${index}]`, problems))
}

/**
 * B-3 owner decision: explicit null, non-number JSON types, negative,
 * fractional and unsafe integers are structural failures for the fields whose
 * contract domain is a non-negative safe integer. Range relations stay B.
 */
function checkByteCount(value: JsonValue, path: string, problems: Problems): void {
  const count = checkNumber(value, path, problems)
  if (count === undefined) return
  if (count < 0) {
    addProblem(problems, 'strict-schema', 'numeric-domain', path, `must be non-negative, got ${count}`)
  } else if (!Number.isInteger(count)) {
    addProblem(problems, 'strict-schema', 'numeric-domain', path, `must be an integer, got ${count}`)
  } else if (!Number.isSafeInteger(count)) {
    addProblem(problems, 'strict-schema', 'numeric-domain', path, `must be a safe integer, got ${count}`)
  }
}

// ---------------------------------------------------------------------------
// §9 output limits and stream evidence
// ---------------------------------------------------------------------------

function checkStreamCompleteness(value: JsonValue, path: string, problems: Problems): void {
  const completeness = checkObject(value, path, problems)
  if (!completeness) return
  if (!Object.hasOwn(completeness, 'kind')) {
    addProblem(problems, 'strict-schema', 'missing-field', `${path}.kind`, 'required field is missing')
    return
  }
  const kind = checkString(completeness.kind!, `${path}.kind`, problems)
  if (kind === undefined) return

  switch (kind) {
    case 'provider_reported':
      checkExactKeys(completeness, PROVIDER_REPORTED_KEYS, PROVIDER_REPORTED_REQUIRED, path, problems)
      if (Object.hasOwn(completeness, 'value')) checkEnum(completeness.value!, PROVIDER_REPORTED_VALUE_SET, `${path}.value`, problems)
      fieldString(completeness, 'providerEvidenceId', path, problems)
      fieldDigest(completeness, 'providerEvidenceDigest', path, problems)
      break
    case 'adapter_enforced':
      checkExactKeys(completeness, ADAPTER_ENFORCED_KEYS, ADAPTER_ENFORCED_REQUIRED, path, problems)
      if (Object.hasOwn(completeness, 'value')) checkEnum(completeness.value!, ADAPTER_TRUNCATION_VALUE_SET, `${path}.value`, problems)
      if (Object.hasOwn(completeness, 'reason')) checkEnum(completeness.reason!, ADAPTER_TRUNCATION_REASON_SET, `${path}.reason`, problems)
      fieldNumber(completeness, 'limitBytes', path, problems)
      break
    case 'unknown':
      checkExactKeys(completeness, UNKNOWN_COMPLETENESS_KEYS, UNKNOWN_COMPLETENESS_REQUIRED, path, problems)
      if (Object.hasOwn(completeness, 'reason')) checkEnum(completeness.reason!, UNKNOWN_COMPLETENESS_REASON_SET, `${path}.reason`, problems)
      break
    default:
      addProblem(problems, 'strict-schema', 'invalid-discriminant', `${path}.kind`, `unknown stream completeness kind ${JSON.stringify(kind)}`)
  }
}

function checkStreamLimitEvidence(value: JsonValue, path: string, problems: Problems): void {
  const stream = checkObject(value, path, problems)
  if (!stream) return
  checkExactKeys(stream, STREAM_LIMIT_KEYS, STREAM_LIMIT_REQUIRED, path, problems)
  if (Object.hasOwn(stream, 'retainedBytes')) checkByteCount(stream.retainedBytes!, `${path}.retainedBytes`, problems)
  if (Object.hasOwn(stream, 'observedBytes')) checkByteCount(stream.observedBytes!, `${path}.observedBytes`, problems)
  // B-3 applies to providerTotalBytes; absence is the only "not provided" form.
  if (Object.hasOwn(stream, 'providerTotalBytes')) checkByteCount(stream.providerTotalBytes!, `${path}.providerTotalBytes`, problems)
  fieldValue(stream, 'completeness', path, problems, checkStreamCompleteness)
}

function checkOutputLimitEvidence(value: JsonValue, path: string, problems: Problems): void {
  const limits = checkObject(value, path, problems)
  if (!limits) return
  checkExactKeys(limits, OUTPUT_LIMIT_KEYS, OUTPUT_LIMIT_REQUIRED, path, problems)
  // No stated integer/safe domain for the maxima or limitBytes: plain finite numbers only.
  fieldNumber(limits, 'maxOutputBytes', path, problems)
  fieldNumber(limits, 'artifactBytes', path, problems)
  fieldNumber(limits, 'maxStdoutBytes', path, problems)
  fieldValue(limits, 'stdout', path, problems, checkStreamLimitEvidence)
  fieldNumber(limits, 'maxStderrBytes', path, problems)
  fieldValue(limits, 'stderr', path, problems, checkStreamLimitEvidence)
  if (Object.hasOwn(limits, 'enforcement')) checkEnum(limits.enforcement!, ENFORCEMENT_MODE_SET, `${path}.enforcement`, problems)
}

// ---------------------------------------------------------------------------
// §3.1, §7, §8, §8.1 cleanup and supporting evidence
// ---------------------------------------------------------------------------

function checkExecutionCost(value: JsonValue, path: string, problems: Problems): void {
  const cost = checkObject(value, path, problems)
  if (!cost) return
  checkExactKeys(cost, EXECUTION_COST_KEYS, EXECUTION_COST_REQUIRED, path, problems)
  fieldNumber(cost, 'estimatedMicroUsd', path, problems)
  fieldNumber(cost, 'hourlyMicroUsd', path, problems)
  fieldString(cost, 'rateCardVersion', path, problems)
}

function checkAdapterStatus(value: JsonValue, path: string, problems: Problems): void {
  const status = checkObject(value, path, problems)
  if (!status) return
  checkExactKeys(status, ADAPTER_STATUS_KEYS, ADAPTER_STATUS_REQUIRED, path, problems)
  if (Object.hasOwn(status, 'state')) checkEnum(status.state!, ADAPTER_STATUS_STATE_SET, `${path}.state`, problems)
  fieldString(status, 'startedAt', path, problems)
  fieldString(status, 'endedAt', path, problems)
  fieldString(status, 'endReason', path, problems)
  fieldValue(status, 'cost', path, problems, checkExecutionCost)
  // `attempts` is `unknown[]`: only the array shape is validated, never its elements.
  if (Object.hasOwn(status, 'attempts')) checkArray(status.attempts!, `${path}.attempts`, problems)
}

function checkLimitations(value: JsonValue, path: string, problems: Problems): void {
  const limitations = checkArray(value, path, problems)
  if (!limitations) return
  limitations.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`
    const limitation = checkObject(entry, entryPath, problems)
    if (!limitation) return
    checkExactKeys(limitation, LIMITATION_KEYS, LIMITATION_REQUIRED, entryPath, problems)
    fieldString(limitation, 'code', entryPath, problems)
    fieldString(limitation, 'detail', entryPath, problems)
  })
}

function checkCleanupSubject(value: JsonValue, path: string, problems: Problems): void {
  const subject = checkObject(value, path, problems)
  if (!subject) return
  if (!Object.hasOwn(subject, 'kind')) {
    addProblem(problems, 'strict-schema', 'missing-field', `${path}.kind`, 'required field is missing')
    return
  }
  const kind = checkString(subject.kind!, `${path}.kind`, problems)
  if (kind === undefined) return
  switch (kind) {
    case 'provider_resource':
      checkExactKeys(subject, CLEANUP_SUBJECT_PROVIDER_KEYS, CLEANUP_SUBJECT_PROVIDER_REQUIRED, path, problems)
      fieldString(subject, 'providerExecutionId', path, problems)
      break
    case 'execution_lookup':
      // A confirmed absence with an execution_lookup subject is accepted here;
      // §11.0 cleanup/1 is what FAILs it. That is a B predicate, not ingress.
      checkExactKeys(subject, CLEANUP_SUBJECT_LOOKUP_KEYS, CLEANUP_SUBJECT_LOOKUP_REQUIRED, path, problems)
      fieldString(subject, 'executionId', path, problems)
      break
    default:
      addProblem(problems, 'strict-schema', 'invalid-discriminant', `${path}.kind`, `unknown cleanup subject kind ${JSON.stringify(kind)}`)
  }
}

function checkRegistryRef(value: JsonValue, path: string, problems: Problems): void {
  const reference = checkObject(value, path, problems)
  if (!reference) return
  checkExactKeys(reference, REGISTRY_REF_KEYS, REGISTRY_REF_REQUIRED, path, problems)
  fieldString(reference, 'registryId', path, problems)
  fieldString(reference, 'registryVersion', path, problems)
  // N-6 is unresolved: only the declared enum is enforced here, not the
  // §8.1 "absence_policy for absence evidence" value constraint.
  if (Object.hasOwn(reference, 'entryType')) checkEnum(reference.entryType!, REGISTRY_ENTRY_TYPE_SET, `${path}.entryType`, problems)
  fieldString(reference, 'entryId', path, problems)
  fieldDigest(reference, 'entryDigest', path, problems)
}

function checkAbsenceObservation(value: JsonValue, path: string, problems: Problems): void {
  const observation = checkObject(value, path, problems)
  if (!observation) return
  checkExactKeys(observation, ABSENCE_OBSERVATION_KEYS, ABSENCE_OBSERVATION_REQUIRED, path, problems)
  fieldString(observation, 'observedAt', path, problems)
  fieldDigest(observation, 'responseDigest', path, problems)
}

/**
 * Validate one cleanup evidence variant. Returns the evidence kind when it is a
 * well-formed string, so the caller can check the branch/evidence pairing.
 */
function checkEvidence(value: JsonValue, path: string, problems: Problems): string | undefined {
  const evidence = checkObject(value, path, problems)
  if (!evidence) return undefined
  if (!Object.hasOwn(evidence, 'kind')) {
    addProblem(problems, 'strict-schema', 'missing-field', `${path}.kind`, 'required field is missing')
    return undefined
  }
  const kind = checkString(evidence.kind!, `${path}.kind`, problems)
  if (kind === undefined) return undefined

  if (!(kind in EVIDENCE_KEY_SETS)) {
    addProblem(problems, 'strict-schema', 'invalid-discriminant', `${path}.kind`, `unknown cleanup evidence kind ${JSON.stringify(kind)}`)
    return kind
  }
  const spec = EVIDENCE_KEY_SETS[kind as EvidenceKind]
  checkExactKeys(evidence, spec.keys, spec.required, path, problems)

  switch (kind) {
    case 'provider_confirmed_destruction':
      fieldString(evidence, 'providerExecutionId', path, problems)
      fieldDigest(evidence, 'bindingDigest', path, problems)
      fieldString(evidence, 'providerApiVersion', path, problems)
      fieldString(evidence, 'destructionObservationId', path, problems)
      fieldDigest(evidence, 'destructionObservationDigest', path, problems)
      fieldString(evidence, 'observedAt', path, problems)
      break
    case 'provider_confirmed_absent':
    case 'documented_absent':
      fieldValue(evidence, 'subject', path, problems, checkCleanupSubject)
      fieldValue(evidence, 'registryRef', path, problems, checkRegistryRef)
      fieldString(evidence, 'policyRef', path, problems)
      fieldDigest(evidence, 'policyDigest', path, problems)
      fieldString(evidence, 'providerApiVersion', path, problems)
      fieldDigest(evidence, 'responseDigest', path, problems)
      fieldString(evidence, 'observedAt', path, problems)
      break
    case 'documented_synchronous_deletion':
      fieldString(evidence, 'providerExecutionId', path, problems)
      fieldValue(evidence, 'registryRef', path, problems, checkRegistryRef)
      fieldString(evidence, 'policyRef', path, problems)
      fieldDigest(evidence, 'policyDigest', path, problems)
      fieldString(evidence, 'providerApiVersion', path, problems)
      fieldDigest(evidence, 'responseDigest', path, problems)
      fieldString(evidence, 'observedAt', path, problems)
      break
    case 'observed_absent_after_termination':
      fieldString(evidence, 'providerExecutionId', path, problems)
      fieldValue(evidence, 'registryRef', path, problems, checkRegistryRef)
      fieldString(evidence, 'policyRef', path, problems)
      fieldDigest(evidence, 'policyDigest', path, problems)
      fieldString(evidence, 'providerApiVersion', path, problems)
      fieldArray(evidence, 'observations', path, problems, checkAbsenceObservation)
      break
    case 'ambiguous_404':
      fieldValue(evidence, 'subject', path, problems, checkCleanupSubject)
      fieldString(evidence, 'observedAt', path, problems)
      if (Object.hasOwn(evidence, 'operation')) checkEnum(evidence.operation!, AMBIGUOUS_404_OPERATION_SET, `${path}.operation`, problems)
      fieldString(evidence, 'detail', path, problems)
      break
    case 'insufficient_absence':
    case 'ownership_unverified':
      fieldValue(evidence, 'subject', path, problems, checkCleanupSubject)
      fieldString(evidence, 'observedAt', path, problems)
      fieldString(evidence, 'detail', path, problems)
      break
    case 'teardown_unknown':
      fieldString(evidence, 'providerExecutionId', path, problems)
      fieldString(evidence, 'observedAt', path, problems)
      fieldString(evidence, 'detail', path, problems)
      break
    case 'teardown_failed':
      fieldString(evidence, 'providerExecutionId', path, problems)
      fieldString(evidence, 'observedAt', path, problems)
      fieldString(evidence, 'detail', path, problems)
      break
    case 'preflight_validation':
      fieldString(evidence, 'detail', path, problems)
      break
    case 'not_created':
      if (Object.hasOwn(evidence, 'reason')) checkEnum(evidence.reason!, NOT_CREATED_REASON_SET, `${path}.reason`, problems)
      fieldString(evidence, 'policyRef', path, problems)
      break
  }
  return kind
}

function checkReceiptCleanupSchema(value: JsonValue, path: string, problems: Problems): void {
  const cleanup = checkObject(value, path, problems)
  if (!cleanup) return
  checkExactKeys(cleanup, CLEANUP_KEYS, CLEANUP_REQUIRED, path, problems)
  if (Object.hasOwn(cleanup, 'cleanup')) {
    checkEnum(cleanup.cleanup!, CLEANUP_WIRE_VALUE_SET, `${path}.cleanup`, problems)
  }
  if (Object.hasOwn(cleanup, 'evidence')) checkEvidence(cleanup.evidence!, `${path}.evidence`, problems)
  fieldValue(cleanup, 'providerStatus', path, problems, checkAdapterStatus)
  fieldValue(cleanup, 'limitations', path, problems, checkLimitations)
}

/**
 * §3.1/§8/§8.1/§10.1 step 1 branch pairing, run only after the schema phase.
 * `not_attempted` is forbidden in a v0.2 receipt; any other cross-family pair
 * is rejected as a mismatch.
 */
type CleanupLegalityInput = { cleanup: string; evidence: { kind: string } }

function checkCleanupLegality(cleanup: CleanupLegalityInput, problems: Problems): void {
  if (cleanup.cleanup === 'not_attempted') {
    addProblem(
      problems,
      'cleanup-legality',
      'cleanup-not-attempted',
      '$.cleanup.cleanup',
      'a v0.2 ExecutionReceipt must not carry cleanup=not_attempted (§3.1, §8.1, §10.1 step 1)',
    )
  }
  const family = EVIDENCE_FAMILY[cleanup.evidence.kind as EvidenceKind]
  if (family !== cleanup.cleanup) {
    addProblem(
      problems,
      'cleanup-legality',
      'cleanup-evidence-mismatch',
      '$.cleanup.evidence.kind',
      `evidence ${JSON.stringify(cleanup.evidence.kind)} is not legal for cleanup ${JSON.stringify(cleanup.cleanup)} (§8, §8.1)`,
    )
  }
}

// ---------------------------------------------------------------------------
// §3.1 envelope, identity, placement, lifecycle and claims
// ---------------------------------------------------------------------------

function checkActualPlacement(value: JsonValue, path: string, problems: Problems): void {
  const placement = checkObject(value, path, problems)
  if (!placement) return
  checkExactKeys(placement, ACTUAL_PLACEMENT_KEYS, ACTUAL_PLACEMENT_REQUIRED, path, problems)
  // B-1 owner decision: non-emptiness of provider/slug is a predicate, not ingress.
  fieldString(placement, 'provider', path, problems)
  fieldString(placement, 'slug', path, problems)
  fieldString(placement, 'providerApiVersion', path, problems)
  fieldDigest(placement, 'configurationDigest', path, problems)
}

function checkEgressPolicy(value: JsonValue, path: string, problems: Problems): void {
  const egress = checkObject(value, path, problems)
  if (!egress) return
  if (!Object.hasOwn(egress, 'mode')) {
    addProblem(problems, 'strict-schema', 'missing-field', `${path}.mode`, 'required field is missing')
    return
  }
  const mode = checkString(egress.mode!, `${path}.mode`, problems)
  if (mode === undefined) return

  if (mode === 'deny_all' || mode === 'allow_all') {
    checkExactKeys(egress, new Set(['mode']), ['mode'], path, problems)
    return
  }
  if (mode === 'allowlist') {
    checkExactKeys(egress, new Set(['mode', 'destinations']), ['mode', 'destinations'], path, problems)
    if (!Object.hasOwn(egress, 'destinations')) return
    const destinations = checkArray(egress.destinations!, `${path}.destinations`, problems)
    if (!destinations) return
    const firstSeen = new Map<string, number>()
    destinations.forEach((destination, index) => {
      const text = checkString(destination, `${path}.destinations[${index}]`, problems)
      if (text === undefined) return
      const first = firstSeen.get(text)
      if (first === undefined) {
        firstSeen.set(text, index)
        return
      }
      // §3.1.1: allowlist duplicates are rejected at ingress, not deferred to a check.
      addProblem(
        problems,
        'strict-schema',
        'duplicate-allowlist-destination',
        `${path}.destinations[${index}]`,
        `destination ${JSON.stringify(text)} duplicates index ${first}`,
      )
    })
    return
  }
  addProblem(problems, 'strict-schema', 'invalid-discriminant', `${path}.mode`, `unknown egress mode ${JSON.stringify(mode)}`)
}

function checkInputDigests(value: JsonValue, path: string, problems: Problems): void {
  const digests = checkObject(value, path, problems)
  if (!digests) return
  for (const key of Object.keys(digests)) {
    checkDigest(digests[key]!, `${path}.${key}`, problems)
  }
}

function checkOutputs(value: JsonValue, path: string, problems: Problems): void {
  const outputs = checkArray(value, path, problems)
  if (!outputs) return
  outputs.forEach((entry, index) => {
    const entryPath = `${path}[${index}]`
    const output = checkObject(entry, entryPath, problems)
    if (!output) return
    checkExactKeys(output, ARTIFACT_KEYS, ARTIFACT_REQUIRED, entryPath, problems)
    fieldString(output, 'id', entryPath, problems)
    fieldString(output, 'path', entryPath, problems)
    fieldDigest(output, 'digest', entryPath, problems)
    fieldNumber(output, 'bytes', entryPath, problems)
    fieldString(output, 'mediaType', entryPath, problems)
  })
}

function checkProducerClaim(value: JsonValue, path: string, problems: Problems): void {
  const claim = checkObject(value, path, problems)
  if (!claim) return
  checkExactKeys(claim, PRODUCER_CLAIM_KEYS, PRODUCER_CLAIM_REQUIRED, path, problems)
  if (Object.hasOwn(claim, 'checkId')) checkEnum(claim.checkId!, PRODUCER_CLAIM_CHECK_ID_SET, `${path}.checkId`, problems)
  if (Object.hasOwn(claim, 'outcome')) checkEnum(claim.outcome!, PRODUCER_CLAIM_OUTCOME_SET, `${path}.outcome`, problems)
  fieldString(claim, 'detail', path, problems)
}

function checkProducerClaims(value: JsonValue, path: string, problems: Problems): void {
  const claims = checkObject(value, path, problems)
  if (!claims) return
  checkExactKeys(claims, PRODUCER_CLAIMS_KEYS, PRODUCER_CLAIMS_REQUIRED, path, problems)
  fieldString(claims, 'checkerId', path, problems)
  fieldString(claims, 'checkerVersion', path, problems)
  if (!Object.hasOwn(claims, 'claims')) return
  const tuple = checkArray(claims.claims!, `${path}.claims`, problems)
  if (!tuple) return
  // N-2: ingress enforces the 2-tuple shape; one-of-each and order are B.
  if (tuple.length !== 2) {
    addProblem(problems, 'strict-schema', 'type-mismatch', `${path}.claims`, `expected exactly two claims, got ${tuple.length}`)
  }
  tuple.forEach((claim, index) => checkProducerClaim(claim, `${path}.claims[${index}]`, problems))
}

function checkReceiptSchema(value: JsonObject, problems: Problems): void {
  checkExactKeys(value, RECEIPT_KEYS, RECEIPT_REQUIRED, '$', problems)

  // B-2: presence and JSON type are structural. '0.1' was routed to legacy
  // before this function; '0.2' is the normal path and every other well-formed
  // string is accepted here for the contract/1 predicate to judge.
  fieldString(value, 'contractVersion', '$', problems)
  // N-12: §3.1 marks ferVersion required; §2's "when present" does not override
  // the receipt type, so a missing ferVersion is a structural rejection.
  fieldString(value, 'ferVersion', '$', problems)
  fieldDigest(value, 'requestDigest', '$', problems)
  fieldString(value, 'executionId', '$', problems)
  fieldString(value, 'taskId', '$', problems)
  fieldString(value, 'policyVersion', '$', problems)
  if (Object.hasOwn(value, 'status')) checkEnum(value.status!, EXECUTION_STATUS_SET, '$.status', problems)
  fieldValue(value, 'actualPlacement', '$', problems, checkActualPlacement)

  // B-1 owner decision: empty providerExecutionId is a structural rejection.
  // It is deliberately not extended to actualPlacement.provider/slug.
  if (Object.hasOwn(value, 'providerExecutionId')) {
    const providerExecutionId = checkString(value.providerExecutionId!, '$.providerExecutionId', problems)
    if (providerExecutionId !== undefined && providerExecutionId.length === 0) {
      addProblem(problems, 'strict-schema', 'provider-execution-id-empty', '$.providerExecutionId', 'providerExecutionId must be non-empty (B-1 owner decision)')
    }
  }

  fieldDigest(value, 'capabilityDigest', '$', problems)
  fieldString(value, 'createdAt', '$', problems)
  fieldString(value, 'startedAt', '$', problems)
  fieldString(value, 'endedAt', '$', problems)
  fieldString(value, 'endReason', '$', problems)
  fieldNumber(value, 'exitCode', '$', problems)
  fieldNumber(value, 'durationMs', '$', problems)
  fieldValue(value, 'egress', '$', problems, checkEgressPolicy)
  fieldValue(value, 'inputDigests', '$', problems, checkInputDigests)
  fieldValue(value, 'outputs', '$', problems, checkOutputs)
  fieldValue(value, 'outputLimits', '$', problems, checkOutputLimitEvidence)
  fieldValue(value, 'cleanup', '$', problems, checkReceiptCleanupSchema)
  fieldValue(value, 'cost', '$', problems, checkExecutionCost)
  // Opaque `unknown[]`: array shape only, elements are never descended into.
  if (Object.hasOwn(value, 'attempts')) checkArray(value.attempts!, '$.attempts', problems)
  fieldValue(value, 'producerClaims', '$', problems, checkProducerClaims)
  fieldValue(value, 'limitations', '$', problems, checkLimitations)
}

// ---------------------------------------------------------------------------
// Rejection and public entry points
// ---------------------------------------------------------------------------

function executionIdFrom(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const executionId = value.executionId
  // Echo only; non-emptiness of executionId is a B predicate, not ingress.
  return typeof executionId === 'string' && isWellFormedUnicode(executionId) ? executionId : undefined
}

function rejectionOf(phase: ReceiptValidationPhase, problems: Problems, executionId?: string): ExecutionReceiptRejection {
  return {
    phase,
    detail: `ExecutionReceipt rejected during ${phase}: ${problems.length} problem(s)`,
    problems,
    ...(executionId !== undefined ? { executionId } : {}),
  }
}

/**
 * Validate one already-parsed JSON value as a v0.2 ExecutionReceipt.
 *
 * - `'0.1'` is returned as a legacy route, not validated here.
 * - Missing/wrong-type `contractVersion` is a structural rejection (B-2).
 * - Every other well-formed `contractVersion` string is accepted structurally;
 *   the semantic `contract/1` outcome is not implemented in this slice.
 * - Malformed cleanup/evidence pairs are rejected in the `cleanup-legality`
 *   phase, after the whole schema is otherwise valid.
 */
export function validateExecutionReceipt(value: unknown): ExecutionReceiptValidationResult {
  if (!isRecord(value)) {
    const problem: ReceiptProblem = {
      phase: 'strict-schema',
      code: 'receipt-not-object',
      path: '$',
      detail: 'ExecutionReceipt must be a JSON object',
    }
    return { ok: false, disposition: 'rejected', rejection: rejectionOf('strict-schema', [problem]) }
  }

  if (Object.hasOwn(value, 'contractVersion') && value.contractVersion === '0.1') {
    return {
      ok: false,
      disposition: 'legacy',
      contractVersion: '0.1',
      detail: 'contractVersion 0.1 belongs to the legacy v0.1 path; E1b does not validate it as a v0.2 receipt',
    }
  }

  // The unresolved IC-2 case (a receipt labelled '0.2' but carrying a
  // v0.2.1-shaped payload) gets no special handling: the strict schema is the
  // only authorized A behavior, and this module does not claim that the case
  // is decided.

  const problems: Problems = []
  checkReceiptSchema(value, problems)
  if (problems.length > 0) {
    return { ok: false, disposition: 'rejected', rejection: rejectionOf('strict-schema', problems, executionIdFrom(value)) }
  }

  const receipt = value as unknown as ExecutionReceipt
  checkCleanupLegality(receipt.cleanup as unknown as CleanupLegalityInput, problems)
  if (problems.length > 0) {
    return { ok: false, disposition: 'rejected', rejection: rejectionOf('cleanup-legality', problems, executionIdFrom(value)) }
  }

  return { ok: true, receipt }
}

/**
 * Strict byte ingress: decode/parse without repair, then validate the receipt.
 * No evaluator, report or provider code is reachable from here.
 */
export function parseExecutionReceipt(
  bytes: Uint8Array,
  options: ParseExecutionReceiptOptions = {},
): ExecutionReceiptIngressResult {
  const parsed = parseStrictJson(bytes, {
    maxBytes: options.maxBytes ?? MAX_EXECUTION_RECEIPT_BYTES,
    maxDepth: options.maxDepth ?? DEFAULT_MAX_JSON_DEPTH,
  })
  if (!parsed.ok) return { ok: false, disposition: 'json', problem: parsed.problem }

  const validated = validateExecutionReceipt(parsed.value)
  if (validated.ok) return validated
  if (validated.disposition === 'legacy') return validated
  return { ok: false, disposition: 'rejected', rejection: validated.rejection }
}
