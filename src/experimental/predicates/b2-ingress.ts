/**
 * EXPERIMENTAL / NON-NORMATIVE: strict A-level ingress for the B2 subset
 * `{capabilities, providerResponses, destructionObservations}`.
 *
 * SOURCE: docs/experimental/b2-readiness-package.md §4 (D2/D3), contract §7
 * (`ProviderCapabilities`, `Attestation`), §9 (`AbsenceResponseEvidence`,
 * `VerificationInput`), §2.1 (`EvidenceProvenance`). This is producer
 * structural validation (§10.1 step 1), not a FER predicate and not a report.
 * It performs no cross-object check, no trust resolution and no attestation
 * normalization (D1, D3).
 */
import { DIGEST_PATTERN, isRecord } from '../wire/primitives.ts'
import { REGISTRY_ENTRY_TYPES } from '../wire/receipt.ts'
import { isWellFormedUnicode } from '../wire/strict-json.ts'

export type Assurance = 'declared' | 'documented' | 'tested_once' | 'attested'

export type Attestation = {
  issuer: string
  subject: {
    provider: string
    slug?: string
    configurationDigest?: string
  }
  scope?: string[]
  issuedAt: string
  validUntil: string
  evidenceRef: string
  verificationPolicy: string
  policyResult: 'accepted' | 'rejected'
}

export type Claim<T> = {
  value: T
  assurance: Assurance
  evidenceRef?: string
  attestation?: Attestation
}

export type ProviderLookupCapability =
  | { value: 'supported'; assurance: Assurance; lookupKey: 'executionId'; operation: 'lookupByExecutionId' }
  | { value: 'unsupported'; assurance: Assurance }

export type RecoveryCapabilities = {
  idempotencyKey: Claim<'supported' | 'unsupported'>
  providerResourceId: Claim<'supported' | 'unsupported'>
  providerLookup: ProviderLookupCapability
}

export type TechnicalCapabilities = {
  egress: Claim<'enforced' | 'reported_only' | 'unsupported'>
  create: Claim<'idempotent' | 'non_idempotent' | 'unknown'>
  recovery: RecoveryCapabilities
  termination: Claim<'sync_destroyed' | 'async' | 'unknown'>
  resourceIdReuse: Claim<'forbidden' | 'possible' | 'unknown'>
  isolation: Claim<'isolated' | 'shared' | 'unknown' | 'unsupported'>
  ttl: Claim<'provider_enforced' | 'fer_enforced' | 'both' | 'unsupported'>
}

export type AdapterConfiguration = {
  provider: string
  slug: string
  providerApiVersion: string
  configurationDigest?: string
  egressMode: 'deny_all' | 'allow_all' | 'allowlist'
  waitTimeoutMs: number
  pollIntervalMs: number
}

export type ProviderCapabilities = {
  descriptorVersion: '0.2'
  technical: TechnicalCapabilities
  configuration: AdapterConfiguration
}

export type AbsenceResponseEvidence = {
  operation: 'delete' | 'lookup' | 'inspect'
  providerApiVersion: string
  status: number
  bodyBase64: string
}

export type EvidenceProvenance =
  | {
      kind: 'trusted_registry'
      registryId: string
      registryVersion: string
      registryDigest: string
      entryType: (typeof REGISTRY_ENTRY_TYPES)[number]
      entryId: string
      entryDigest: string
      trustAnchorRef: string
    }
  | { kind: 'external_verified'; policyRef: string; statementDigest: string; result: 'verified' }
  | {
      kind: 'unverified'
      reason: 'self_asserted' | 'unavailable' | 'untrusted_registry' | 'rejected' | 'external_verification_deferred'
    }

export type ProviderDestructionObservation = {
  observationId: string
  executionId: string
  providerExecutionId: string
  bindingDigest: string
  providerApiVersion: string
  state: 'destroyed'
  observedAt: string
  responseDigest: string
  provenance: EvidenceProvenance
}

export type B2Ingress = {
  capabilities: ProviderCapabilities
  providerResponses: readonly AbsenceResponseEvidence[]
  destructionObservations: readonly ProviderDestructionObservation[]
}

export type B2IngressProblemCode =
  | 'b2-ingress-shape-invalid'
  | 'b2-descriptor-shape-invalid'
  | 'b2-descriptor-value-invalid'
  | 'b2-provider-response-shape-invalid'
  | 'b2-provider-response-value-invalid'
  | 'b2-destruction-observation-shape-invalid'
  | 'b2-destruction-observation-value-invalid'

export type B2IngressProblem = { code: B2IngressProblemCode; detail: string }

export type B2IngressValidationResult =
  | { ok: true; ingress: B2Ingress }
  | { ok: false; problems: B2IngressProblem[] }

type JsonObject = Record<string, unknown>
type ProblemSink = B2IngressProblem[]

const DESCRIPTOR_SHAPE = 'b2-descriptor-shape-invalid' as const
const DESCRIPTOR_VALUE = 'b2-descriptor-value-invalid' as const
const RESPONSE_SHAPE = 'b2-provider-response-shape-invalid' as const
const RESPONSE_VALUE = 'b2-provider-response-value-invalid' as const
const OBSERVATION_SHAPE = 'b2-destruction-observation-shape-invalid' as const
const OBSERVATION_VALUE = 'b2-destruction-observation-value-invalid' as const

const ASSURANCES = new Set(['declared', 'documented', 'tested_once', 'attested'])
const EGRESS_VALUES = new Set(['enforced', 'reported_only', 'unsupported'])
const CREATE_VALUES = new Set(['idempotent', 'non_idempotent', 'unknown'])
const TERMINATION_VALUES = new Set(['sync_destroyed', 'async', 'unknown'])
const REUSE_VALUES = new Set(['forbidden', 'possible', 'unknown'])
const ISOLATION_VALUES = new Set(['isolated', 'shared', 'unknown', 'unsupported'])
const TTL_VALUES = new Set(['provider_enforced', 'fer_enforced', 'both', 'unsupported'])
const EGRESS_MODES = new Set(['deny_all', 'allow_all', 'allowlist'])
const RESPONSE_OPERATIONS = new Set(['delete', 'lookup', 'inspect'])
const UNVERIFIED_REASONS = new Set([
  'self_asserted', 'unavailable', 'untrusted_registry', 'rejected', 'external_verification_deferred',
])
const PROVENANCE_ENTRY_TYPES = new Set<string>(REGISTRY_ENTRY_TYPES)

function add(problems: ProblemSink, code: B2IngressProblemCode, detail: string): void {
  problems.push({ code, detail })
}

function readObject(
  object: JsonObject,
  key: string,
  path: string,
  shapeCode: B2IngressProblemCode,
  problems: ProblemSink,
): JsonObject | undefined {
  if (!Object.hasOwn(object, key)) return undefined
  const value = object[key]
  if (!isRecord(value)) {
    add(problems, shapeCode, `${path}.${key}: expected an object`)
    return undefined
  }
  return value
}

function checkExactKeys(
  object: JsonObject,
  path: string,
  required: readonly string[],
  optional: readonly string[],
  shapeCode: B2IngressProblemCode,
  problems: ProblemSink,
): void {
  const allowed = new Set([...required, ...optional])
  for (const key of Object.keys(object)) {
    if (!allowed.has(key)) add(problems, shapeCode, `${path}.${key}: unknown field`)
  }
  for (const key of required) {
    if (!Object.hasOwn(object, key)) add(problems, shapeCode, `${path}.${key}: required field is missing`)
  }
}

function readString(
  object: JsonObject,
  key: string,
  path: string,
  shapeCode: B2IngressProblemCode,
  problems: ProblemSink,
): string | undefined {
  if (!Object.hasOwn(object, key)) return undefined
  const value = object[key]
  if (typeof value !== 'string' || !isWellFormedUnicode(value)) {
    add(problems, shapeCode, `${path}.${key}: expected a well-formed string`)
    return undefined
  }
  return value
}

function readNumber(
  object: JsonObject,
  key: string,
  path: string,
  shapeCode: B2IngressProblemCode,
  problems: ProblemSink,
): number | undefined {
  if (!Object.hasOwn(object, key)) return undefined
  const value = object[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    add(problems, shapeCode, `${path}.${key}: expected a finite JSON number`)
    return undefined
  }
  return value
}

function readEnum(
  object: JsonObject,
  key: string,
  path: string,
  allowed: ReadonlySet<string>,
  shapeCode: B2IngressProblemCode,
  valueCode: B2IngressProblemCode,
  problems: ProblemSink,
): string | undefined {
  if (!Object.hasOwn(object, key)) return undefined
  const value = object[key]
  if (typeof value !== 'string' || !isWellFormedUnicode(value)) {
    add(problems, shapeCode, `${path}.${key}: expected a string literal`)
    return undefined
  }
  if (!allowed.has(value)) {
    add(problems, valueCode, `${path}.${key}: invalid value ${JSON.stringify(value)}`)
    return undefined
  }
  return value
}

function readDigest(
  object: JsonObject,
  key: string,
  path: string,
  shapeCode: B2IngressProblemCode,
  valueCode: B2IngressProblemCode,
  problems: ProblemSink,
): string | undefined {
  const value = readString(object, key, path, shapeCode, problems)
  if (value !== undefined && !DIGEST_PATTERN.test(value)) {
    add(problems, valueCode, `${path}.${key}: malformed Digest syntax`)
    return undefined
  }
  return value
}

function readOptionalString(
  object: JsonObject,
  key: string,
  path: string,
  shapeCode: B2IngressProblemCode,
  problems: ProblemSink,
): void {
  if (!Object.hasOwn(object, key)) return
  readString(object, key, path, shapeCode, problems)
}

function validateClaim(
  parent: JsonObject,
  key: string,
  path: string,
  allowedValues: ReadonlySet<string>,
  problems: ProblemSink,
): void {
  const object = readObject(parent, key, path, DESCRIPTOR_SHAPE, problems)
  if (object === undefined) return
  const claimPath = `${path}.${key}`
  checkExactKeys(object, claimPath, ['value', 'assurance'], ['evidenceRef', 'attestation'], DESCRIPTOR_SHAPE, problems)
  readEnum(object, 'value', claimPath, allowedValues, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  readEnum(object, 'assurance', claimPath, ASSURANCES, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  readOptionalString(object, 'evidenceRef', claimPath, DESCRIPTOR_SHAPE, problems)
  if (Object.hasOwn(object, 'attestation')) {
    validateAttestation(object.attestation, `${claimPath}.attestation`, problems)
  }
}

function validateProviderLookup(parent: JsonObject, path: string, problems: ProblemSink): void {
  const object = readObject(parent, 'providerLookup', path, DESCRIPTOR_SHAPE, problems)
  if (object === undefined) return
  const lookupPath = `${path}.providerLookup`
  const rawValue = Object.hasOwn(object, 'value') ? object.value : undefined
  const branch = rawValue === 'supported' || rawValue === 'unsupported' ? rawValue : undefined

  if (branch === undefined) {
    if (!Object.hasOwn(object, 'value')) {
      add(problems, DESCRIPTOR_SHAPE, `${lookupPath}.value: required field is missing`)
    } else if (typeof rawValue !== 'string' || !isWellFormedUnicode(rawValue)) {
      add(problems, DESCRIPTOR_SHAPE, `${lookupPath}.value: expected a string literal`)
    } else {
      add(problems, DESCRIPTOR_VALUE, `${lookupPath}.value: invalid value ${JSON.stringify(rawValue)}`)
    }
    // Collect any independently malformed known fields without defining a branch.
    const allowed = new Set(['value', 'assurance', 'lookupKey', 'operation'])
    for (const key of Object.keys(object)) {
      if (!allowed.has(key)) add(problems, DESCRIPTOR_SHAPE, `${lookupPath}.${key}: unknown field`)
    }
    if (!Object.hasOwn(object, 'assurance')) {
      add(problems, DESCRIPTOR_SHAPE, `${lookupPath}.assurance: required field is missing`)
    } else {
      readEnum(object, 'assurance', lookupPath, ASSURANCES, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
    }
    return
  }

  const required = branch === 'supported'
    ? ['value', 'assurance', 'lookupKey', 'operation']
    : ['value', 'assurance']
  checkExactKeys(object, lookupPath, required, [], DESCRIPTOR_SHAPE, problems)
  readEnum(object, 'value', lookupPath, new Set(['supported', 'unsupported']), DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  readEnum(object, 'assurance', lookupPath, ASSURANCES, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  if (branch === 'supported') {
    readEnum(object, 'lookupKey', lookupPath, new Set(['executionId']), DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
    readEnum(object, 'operation', lookupPath, new Set(['lookupByExecutionId']), DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  }
}

function validateAttestation(value: unknown, path: string, problems: ProblemSink): void {
  if (!isRecord(value)) {
    add(problems, DESCRIPTOR_SHAPE, `${path}: expected a well-formed Attestation object`)
    return
  }
  checkExactKeys(
    value,
    path,
    ['issuer', 'subject', 'issuedAt', 'validUntil', 'evidenceRef', 'verificationPolicy', 'policyResult'],
    ['scope'],
    DESCRIPTOR_SHAPE,
    problems,
  )
  readString(value, 'issuer', path, DESCRIPTOR_SHAPE, problems)
  const subject = readObject(value, 'subject', path, DESCRIPTOR_SHAPE, problems)
  if (subject !== undefined) {
    const subjectPath = `${path}.subject`
    checkExactKeys(subject, subjectPath, ['provider'], ['slug', 'configurationDigest'], DESCRIPTOR_SHAPE, problems)
    readString(subject, 'provider', subjectPath, DESCRIPTOR_SHAPE, problems)
    readOptionalString(subject, 'slug', subjectPath, DESCRIPTOR_SHAPE, problems)
    readDigest(subject, 'configurationDigest', subjectPath, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
  }
  if (Object.hasOwn(value, 'scope')) {
    const scope = value.scope
    if (!Array.isArray(scope)) {
      add(problems, DESCRIPTOR_SHAPE, `${path}.scope: expected an array of strings`)
    } else {
      for (const [index, item] of scope.entries()) {
        if (typeof item !== 'string' || !isWellFormedUnicode(item)) {
          add(problems, DESCRIPTOR_SHAPE, `${path}.scope[${index}]: expected a well-formed string`)
        }
      }
    }
  }
  readString(value, 'issuedAt', path, DESCRIPTOR_SHAPE, problems)
  readString(value, 'validUntil', path, DESCRIPTOR_SHAPE, problems)
  readString(value, 'evidenceRef', path, DESCRIPTOR_SHAPE, problems)
  readString(value, 'verificationPolicy', path, DESCRIPTOR_SHAPE, problems)
  readEnum(value, 'policyResult', path, new Set(['accepted', 'rejected']), DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
}

function validateProviderCapabilities(value: unknown, path: string, problems: ProblemSink): void {
  if (!isRecord(value)) {
    add(problems, DESCRIPTOR_SHAPE, `${path}: expected a ProviderCapabilities object`)
    return
  }
  checkExactKeys(value, path, ['descriptorVersion', 'technical', 'configuration'], [], DESCRIPTOR_SHAPE, problems)
  readEnum(value, 'descriptorVersion', path, new Set(['0.2']), DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)

  const technical = readObject(value, 'technical', path, DESCRIPTOR_SHAPE, problems)
  if (technical !== undefined) {
    const technicalPath = `${path}.technical`
    checkExactKeys(
      technical,
      technicalPath,
      ['egress', 'create', 'recovery', 'termination', 'resourceIdReuse', 'isolation', 'ttl'],
      [],
      DESCRIPTOR_SHAPE,
      problems,
    )
    validateClaim(technical, 'egress', technicalPath, EGRESS_VALUES, problems)
    validateClaim(technical, 'create', technicalPath, CREATE_VALUES, problems)
    const recovery = readObject(technical, 'recovery', technicalPath, DESCRIPTOR_SHAPE, problems)
    if (recovery !== undefined) {
      const recoveryPath = `${technicalPath}.recovery`
      checkExactKeys(recovery, recoveryPath, ['idempotencyKey', 'providerResourceId', 'providerLookup'], [], DESCRIPTOR_SHAPE, problems)
      validateClaim(recovery, 'idempotencyKey', recoveryPath, new Set(['supported', 'unsupported']), problems)
      validateClaim(recovery, 'providerResourceId', recoveryPath, new Set(['supported', 'unsupported']), problems)
      validateProviderLookup(recovery, recoveryPath, problems)
    }
    validateClaim(technical, 'termination', technicalPath, TERMINATION_VALUES, problems)
    validateClaim(technical, 'resourceIdReuse', technicalPath, REUSE_VALUES, problems)
    validateClaim(technical, 'isolation', technicalPath, ISOLATION_VALUES, problems)
    validateClaim(technical, 'ttl', technicalPath, TTL_VALUES, problems)
  }

  const configuration = readObject(value, 'configuration', path, DESCRIPTOR_SHAPE, problems)
  if (configuration !== undefined) {
    const configurationPath = `${path}.configuration`
    checkExactKeys(
      configuration,
      configurationPath,
      ['provider', 'slug', 'providerApiVersion', 'egressMode', 'waitTimeoutMs', 'pollIntervalMs'],
      ['configurationDigest'],
      DESCRIPTOR_SHAPE,
      problems,
    )
    readString(configuration, 'provider', configurationPath, DESCRIPTOR_SHAPE, problems)
    readString(configuration, 'slug', configurationPath, DESCRIPTOR_SHAPE, problems)
    readString(configuration, 'providerApiVersion', configurationPath, DESCRIPTOR_SHAPE, problems)
    readDigest(configuration, 'configurationDigest', configurationPath, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
    readEnum(configuration, 'egressMode', configurationPath, EGRESS_MODES, DESCRIPTOR_SHAPE, DESCRIPTOR_VALUE, problems)
    readNumber(configuration, 'waitTimeoutMs', configurationPath, DESCRIPTOR_SHAPE, problems)
    readNumber(configuration, 'pollIntervalMs', configurationPath, DESCRIPTOR_SHAPE, problems)
  }
}

function validateProviderResponses(value: unknown, path: string, problems: ProblemSink): void {
  if (!Array.isArray(value)) {
    add(problems, RESPONSE_SHAPE, `${path}: expected an array`)
    return
  }
  for (const [index, item] of value.entries()) {
    const itemPath = `${path}[${index}]`
    if (!isRecord(item)) {
      add(problems, RESPONSE_SHAPE, `${itemPath}: expected an object`)
      continue
    }
    checkExactKeys(item, itemPath, ['operation', 'providerApiVersion', 'status', 'bodyBase64'], [], RESPONSE_SHAPE, problems)
    readEnum(item, 'operation', itemPath, RESPONSE_OPERATIONS, RESPONSE_SHAPE, RESPONSE_VALUE, problems)
    readString(item, 'providerApiVersion', itemPath, RESPONSE_SHAPE, problems)
    readNumber(item, 'status', itemPath, RESPONSE_SHAPE, problems)
    readString(item, 'bodyBase64', itemPath, RESPONSE_SHAPE, problems)
  }
}

function validateProvenance(value: unknown, path: string, problems: ProblemSink): void {
  if (!isRecord(value)) {
    add(problems, OBSERVATION_SHAPE, `${path}: expected an EvidenceProvenance object`)
    return
  }
  const rawKind = Object.hasOwn(value, 'kind') ? value.kind : undefined
  if (!Object.hasOwn(value, 'kind')) {
    add(problems, OBSERVATION_SHAPE, `${path}.kind: required field is missing`)
    return
  }
  if (typeof rawKind !== 'string' || !isWellFormedUnicode(rawKind)) {
    add(problems, OBSERVATION_SHAPE, `${path}.kind: expected a string literal`)
    return
  }
  if (rawKind === 'trusted_registry') {
    checkExactKeys(
      value,
      path,
      ['kind', 'registryId', 'registryVersion', 'registryDigest', 'entryType', 'entryId', 'entryDigest', 'trustAnchorRef'],
      [],
      OBSERVATION_SHAPE,
      problems,
    )
    readString(value, 'registryId', path, OBSERVATION_SHAPE, problems)
    readString(value, 'registryVersion', path, OBSERVATION_SHAPE, problems)
    readDigest(value, 'registryDigest', path, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readEnum(value, 'entryType', path, PROVENANCE_ENTRY_TYPES, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readString(value, 'entryId', path, OBSERVATION_SHAPE, problems)
    readDigest(value, 'entryDigest', path, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readString(value, 'trustAnchorRef', path, OBSERVATION_SHAPE, problems)
    return
  }
  if (rawKind === 'external_verified') {
    checkExactKeys(value, path, ['kind', 'policyRef', 'statementDigest', 'result'], [], OBSERVATION_SHAPE, problems)
    readString(value, 'policyRef', path, OBSERVATION_SHAPE, problems)
    readDigest(value, 'statementDigest', path, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readEnum(value, 'result', path, new Set(['verified']), OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    return
  }
  if (rawKind === 'unverified') {
    checkExactKeys(value, path, ['kind', 'reason'], [], OBSERVATION_SHAPE, problems)
    readEnum(value, 'reason', path, UNVERIFIED_REASONS, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    return
  }
  add(problems, OBSERVATION_VALUE, `${path}.kind: unknown provenance branch ${JSON.stringify(rawKind)}`)
}

function validateDestructionObservations(value: unknown, path: string, problems: ProblemSink): void {
  if (!Array.isArray(value)) {
    add(problems, OBSERVATION_SHAPE, `${path}: expected an array`)
    return
  }
  for (const [index, item] of value.entries()) {
    const itemPath = `${path}[${index}]`
    if (!isRecord(item)) {
      add(problems, OBSERVATION_SHAPE, `${itemPath}: expected an object`)
      continue
    }
    checkExactKeys(
      item,
      itemPath,
      [
        'observationId', 'executionId', 'providerExecutionId', 'bindingDigest',
        'providerApiVersion', 'state', 'observedAt', 'responseDigest', 'provenance',
      ],
      [],
      OBSERVATION_SHAPE,
      problems,
    )
    readString(item, 'observationId', itemPath, OBSERVATION_SHAPE, problems)
    readString(item, 'executionId', itemPath, OBSERVATION_SHAPE, problems)
    readString(item, 'providerExecutionId', itemPath, OBSERVATION_SHAPE, problems)
    readDigest(item, 'bindingDigest', itemPath, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readString(item, 'providerApiVersion', itemPath, OBSERVATION_SHAPE, problems)
    readEnum(item, 'state', itemPath, new Set(['destroyed']), OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    readString(item, 'observedAt', itemPath, OBSERVATION_SHAPE, problems)
    readDigest(item, 'responseDigest', itemPath, OBSERVATION_SHAPE, OBSERVATION_VALUE, problems)
    if (Object.hasOwn(item, 'provenance')) {
      validateProvenance(item.provenance, `${itemPath}.provenance`, problems)
    }
  }
}

export function validateB2Ingress(value: unknown): B2IngressValidationResult {
  const problems: B2IngressProblem[] = []
  if (!isRecord(value)) {
    add(problems, 'b2-ingress-shape-invalid', 'b2: expected an object')
    return { ok: false, problems }
  }
  checkExactKeys(
    value,
    'b2',
    ['capabilities', 'providerResponses', 'destructionObservations'],
    [],
    'b2-ingress-shape-invalid',
    problems,
  )
  if (Object.hasOwn(value, 'capabilities')) {
    validateProviderCapabilities(value.capabilities, 'b2.capabilities', problems)
  }
  if (Object.hasOwn(value, 'providerResponses')) {
    validateProviderResponses(value.providerResponses, 'b2.providerResponses', problems)
  }
  if (Object.hasOwn(value, 'destructionObservations')) {
    validateDestructionObservations(value.destructionObservations, 'b2.destructionObservations', problems)
  }
  if (problems.length > 0) return { ok: false, problems }
  return { ok: true, ingress: value as unknown as B2Ingress }
}
