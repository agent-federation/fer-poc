/**
 * EXPERIMENTAL / NON-NORMATIVE: strict ExecutionRequest ingress for the FER
 * v0.2 evaluator.
 *
 * SOURCE: pinned FER execution contract v0.2.3.3.11 §4 (strict request and
 * path/input invariants), §5 (string/path/duplicate semantics), §3 (preflight
 * error and outcome shapes), §11.4 (strict UTF-8/JSON parsing rules) and §17
 * (secret-ref syntax is external).
 *
 * This module validates a request only. It imports no provider, lifecycle or
 * ledger code and performs no I/O.
 */
import {
  DEFAULT_MAX_JSON_BYTES,
  DEFAULT_MAX_JSON_DEPTH,
  isWellFormedUnicode,
  parseStrictJson,
  type JsonObject,
  type JsonValue,
  type StrictJsonProblem,
} from './strict-json.ts'

// ---------------------------------------------------------------------------
// Wire types (the §4 ExecutionRequest and its supporting §3.1 types)
// ---------------------------------------------------------------------------

export type Digest = `sha256:${string}`

export type ArtifactRef = {
  id: string
  path: string
  digest: Digest
  bytes: number
  mediaType: string
}

export type EnvironmentEntry =
  | { name: string; source: 'literal'; value: string }
  | { name: string; source: 'secret_ref'; ref: string }
  | { name: string; source: 'adapter_default'; key: string }

export type EgressPolicy =
  | { mode: 'deny_all' }
  | { mode: 'allow_all' }
  | { mode: 'allowlist'; destinations: string[] }

/**
 * §4 declares all five limit fields required, but the same section states the
 * log-budget defaults and §5.1 explicitly requires an omitted
 * `maxStdoutBytes`/`maxStderrBytes` to be defaulted to 65,536. The wire type
 * therefore keeps those two optional; explicit null is still invalid.
 */
export type ExecutionLimits = {
  ttlSeconds: number
  commandTimeoutSeconds: number
  maxOutputBytes: number
  maxStdoutBytes?: number
  maxStderrBytes?: number
}

export type ResolvedExecutionLimits = ExecutionLimits & {
  maxStdoutBytes: number
  maxStderrBytes: number
}

export type PlacementRequest = {
  slug?: string
  providers?: string[]
  configurationDigest?: Digest
}

export type ExpectedOutput = {
  paths?: string[]
  schema?: Digest
}

export type ExecutionRequest = {
  contractVersion: '0.2'
  executionId: string
  taskId: string
  policyVersion: string
  inputs: ArtifactRef[]
  command: string
  cwd?: string
  environment?: EnvironmentEntry[]
  image?: string
  limits: ExecutionLimits
  egress: EgressPolicy
  placement?: PlacementRequest
  expectedOutput?: ExpectedOutput
}

/** A request that passed every §4 validation phase, with log-budget defaults resolved. */
export type ValidatedExecutionRequest = Omit<ExecutionRequest, 'limits'> & {
  limits: ResolvedExecutionLimits
}

// ---------------------------------------------------------------------------
// §4 bounds
// ---------------------------------------------------------------------------

const MiB = 1024 * 1024

export const EXECUTION_REQUEST_BOUNDS = Object.freeze({
  minInputs: 1,
  maxInputs: 16,
  minInputIdLength: 1,
  maxInputIdLength: 256,
  maxInputBytes: 64 * MiB,
  maxTotalInputBytes: 256 * MiB,
  minCommandLength: 1,
  maxCommandLength: 65_536,
  maxEnvironmentLiteralBytes: 8 * 1024,
  maxPlacementProviders: 16,
  maxPlacementSlugLength: 64,
  maxExpectedOutputPaths: 16,
  ttlSeconds: Object.freeze({ min: 60, max: 86_400 }),
  commandTimeoutSeconds: Object.freeze({ min: 1, max: 86_400 }),
  maxOutputBytes: Object.freeze({ min: 1, max: 64 * MiB }),
  maxStdoutBytes: Object.freeze({ min: 1, max: 1 * MiB }),
  maxStderrBytes: Object.freeze({ min: 1, max: 1 * MiB }),
})

/** §4/§5.1 default for the two log budgets. */
export const DEFAULT_LOG_BUDGET_BYTES = 65_536

/** Explicit ingress cap for one request document; not a contract value. */
export const MAX_EXECUTION_REQUEST_BYTES = DEFAULT_MAX_JSON_BYTES

const DIGEST_PATTERN = /^sha256:[0-9a-f]{64}$/
const ENVIRONMENT_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const UTF8_ENCODER = new TextEncoder()

export function isDigest(value: unknown): value is Digest {
  return typeof value === 'string' && DIGEST_PATTERN.test(value)
}

export function codePointLength(value: string): number {
  return [...value].length
}

export function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength
}

/**
 * §4/§5 path shape: absolute POSIX, already normalized, no empty segment, no
 * trailing slash except `/`, no `.`/`..` segment and no NUL. No rewriting or
 * Unicode normalization happens here.
 */
export function isCanonicalAbsolutePosixPath(value: string): boolean {
  if (!value.startsWith('/') || value.includes('\0')) return false
  if (value === '/') return true
  if (value.endsWith('/')) return false
  const segments = value.slice(1).split('/')
  return segments.every(segment => segment !== '' && segment !== '.' && segment !== '..')
}

// ---------------------------------------------------------------------------
// Preflight outcome shapes (§3, §8)
// ---------------------------------------------------------------------------

export type PreflightErrorCode =
  | 'invalid_request'
  | 'unknown_field'
  | 'path_invariant'
  | 'duplicate_input'
  | 'limit_invalid'
  | 'contract_version'

export type PreflightError = {
  code: PreflightErrorCode
  executionId?: string
  detail: string
  issues: string[]
}

export type NotAttemptedEvidence = {
  kind: 'preflight_validation'
  detail: string
}

export type NoResourceCleanup = {
  cleanup: 'not_attempted'
  evidence: NotAttemptedEvidence
}

export type PreflightFailedOutcome = {
  kind: 'preflight_failed'
  contractVersion: '0.2'
  error: PreflightError
  cleanup: NoResourceCleanup
  occurredAt: string
}

// ---------------------------------------------------------------------------
// Validation results
// ---------------------------------------------------------------------------

export type RequestValidationPhase = 'strict-schema' | 'path-identifier' | 'limits' | 'semantic'

export type RequestProblemCode =
  | 'request-not-object'
  | 'unknown-field'
  | 'missing-field'
  | 'null-not-allowed'
  | 'type-mismatch'
  | 'contract-version'
  | 'invalid-discriminant'
  | 'digest-invalid'
  | 'unicode-invalid'
  | 'path-invalid'
  | 'identifier-invalid'
  | 'length-invalid'
  | 'limit-range'
  | 'limit-count'
  | 'limit-bytes'
  | 'duplicate-input-id'
  | 'duplicate-input-path'
  | 'duplicate-environment-name'
  | 'duplicate-allowlist-destination'
  | 'duplicate-placement-provider'
  | 'duplicate-expected-output-path'
  | 'allowlist-invalid'

export type RequestProblem = {
  phase: RequestValidationPhase
  code: RequestProblemCode
  path: string
  detail: string
}

export type ExecutionRequestRejection = {
  phase: RequestValidationPhase
  code: PreflightErrorCode
  detail: string
  issues: string[]
  problems: RequestProblem[]
  executionId?: string
}

export type ExecutionRequestValidationResult =
  | { ok: true; request: ValidatedExecutionRequest }
  | { ok: false; rejection: ExecutionRequestRejection }

export type ExecutionRequestIngressFailure =
  | { ok: false; stage: 'json'; problem: StrictJsonProblem }
  | { ok: false; stage: 'request'; rejection: ExecutionRequestRejection }

export type ExecutionRequestIngressResult =
  | { ok: true; request: ValidatedExecutionRequest }
  | ExecutionRequestIngressFailure

export type ParseExecutionRequestOptions = {
  maxBytes?: number
  maxDepth?: number
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

type Problems = RequestProblem[]

const TOP_LEVEL_KEYS = new Set([
  'contractVersion', 'executionId', 'taskId', 'policyVersion', 'inputs', 'command',
  'cwd', 'environment', 'image', 'limits', 'egress', 'placement', 'expectedOutput',
])
const TOP_LEVEL_REQUIRED = ['contractVersion', 'executionId', 'taskId', 'policyVersion', 'inputs', 'command', 'limits', 'egress']
const INPUT_KEYS = new Set(['id', 'path', 'digest', 'bytes', 'mediaType'])
const INPUT_REQUIRED = ['id', 'path', 'digest', 'bytes', 'mediaType']
const LIMIT_KEYS = new Set(['ttlSeconds', 'commandTimeoutSeconds', 'maxOutputBytes', 'maxStdoutBytes', 'maxStderrBytes'])
const LIMIT_REQUIRED = ['ttlSeconds', 'commandTimeoutSeconds', 'maxOutputBytes']
const PLACEMENT_KEYS = new Set(['slug', 'providers', 'configurationDigest'])
const EXPECTED_OUTPUT_KEYS = new Set(['paths', 'schema'])
const ENVIRONMENT_SOURCES = new Set(['literal', 'secret_ref', 'adapter_default'])

function addProblem(
  problems: Problems,
  phase: RequestValidationPhase,
  code: RequestProblemCode,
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
    const detail =
      key === 'requestDigest' || key === 'ferVersion'
        ? `${key} is not permitted in a v0.2 ExecutionRequest (§2, §4)`
        : `unknown field ${JSON.stringify(key)}`
    addProblem(problems, 'strict-schema', 'unknown-field', `${path}.${key}`, detail)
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

function checkDigest(value: JsonValue, path: string, problems: Problems): void {
  const digest = checkString(value, path, problems)
  if (digest !== undefined && !DIGEST_PATTERN.test(digest)) {
    addProblem(problems, 'strict-schema', 'digest-invalid', path, 'expected sha256: followed by 64 lowercase hex characters')
  }
}

// ---------------------------------------------------------------------------
// Validation phase 1: strict schema
// ---------------------------------------------------------------------------

function checkInputsSchema(value: JsonValue, problems: Problems): void {
  const inputs = checkArray(value, '$.inputs', problems)
  if (!inputs) return
  inputs.forEach((entry, index) => {
    const path = `$.inputs[${index}]`
    const input = checkObject(entry, path, problems)
    if (!input) return
    checkExactKeys(input, INPUT_KEYS, INPUT_REQUIRED, path, problems)
    if (Object.hasOwn(input, 'id')) checkString(input.id!, `${path}.id`, problems)
    if (Object.hasOwn(input, 'path')) checkString(input.path!, `${path}.path`, problems)
    if (Object.hasOwn(input, 'digest')) checkDigest(input.digest!, `${path}.digest`, problems)
    if (Object.hasOwn(input, 'bytes')) checkNumber(input.bytes!, `${path}.bytes`, problems)
    if (Object.hasOwn(input, 'mediaType')) checkString(input.mediaType!, `${path}.mediaType`, problems)
  })
}

function checkEnvironmentSchema(value: JsonValue, problems: Problems): void {
  const environment = checkArray(value, '$.environment', problems)
  if (!environment) return
  environment.forEach((entry, index) => {
    const path = `$.environment[${index}]`
    const variable = checkObject(entry, path, problems)
    if (!variable) return

    if (!Object.hasOwn(variable, 'name')) {
      addProblem(problems, 'strict-schema', 'missing-field', `${path}.name`, 'required field is missing')
    } else {
      checkString(variable.name!, `${path}.name`, problems)
    }
    if (!Object.hasOwn(variable, 'source')) {
      addProblem(problems, 'strict-schema', 'missing-field', `${path}.source`, 'required field is missing')
      return
    }
    const source = checkString(variable.source!, `${path}.source`, problems)
    if (source === undefined) return
    if (!ENVIRONMENT_SOURCES.has(source)) {
      addProblem(problems, 'strict-schema', 'invalid-discriminant', `${path}.source`, `unknown environment source ${JSON.stringify(source)}`)
      return
    }

    const payloadKey = source === 'literal' ? 'value' : source === 'secret_ref' ? 'ref' : 'key'
    checkExactKeys(variable, new Set(['name', 'source', payloadKey]), [], path, problems)
    if (!Object.hasOwn(variable, payloadKey)) {
      addProblem(problems, 'strict-schema', 'missing-field', `${path}.${payloadKey}`, `required field for source ${source}`)
    } else {
      checkString(variable[payloadKey]!, `${path}.${payloadKey}`, problems)
    }
  })
}

function checkLimitsSchema(value: JsonValue, problems: Problems): void {
  const limits = checkObject(value, '$.limits', problems)
  if (!limits) return
  checkExactKeys(limits, LIMIT_KEYS, LIMIT_REQUIRED, '$.limits', problems)
  for (const key of LIMIT_KEYS) {
    if (Object.hasOwn(limits, key)) checkNumber(limits[key]!, `$.limits.${key}`, problems)
  }
}

function checkEgressSchema(value: JsonValue, problems: Problems): void {
  const egress = checkObject(value, '$.egress', problems)
  if (!egress) return
  if (!Object.hasOwn(egress, 'mode')) {
    addProblem(problems, 'strict-schema', 'missing-field', '$.egress.mode', 'required field is missing')
    return
  }
  const mode = checkString(egress.mode!, '$.egress.mode', problems)
  if (mode === undefined) return
  if (mode === 'deny_all' || mode === 'allow_all') {
    checkExactKeys(egress, new Set(['mode']), ['mode'], '$.egress', problems)
    return
  }
  if (mode === 'allowlist') {
    checkExactKeys(egress, new Set(['mode', 'destinations']), ['mode', 'destinations'], '$.egress', problems)
    if (Object.hasOwn(egress, 'destinations')) {
      const destinations = checkArray(egress.destinations!, '$.egress.destinations', problems)
      destinations?.forEach((destination, index) => {
        checkString(destination, `$.egress.destinations[${index}]`, problems)
      })
    }
    return
  }
  addProblem(problems, 'strict-schema', 'invalid-discriminant', '$.egress.mode', `unknown egress mode ${JSON.stringify(mode)}`)
}

function checkPlacementSchema(value: JsonValue, problems: Problems): void {
  const placement = checkObject(value, '$.placement', problems)
  if (!placement) return
  checkExactKeys(placement, PLACEMENT_KEYS, [], '$.placement', problems)
  if (Object.hasOwn(placement, 'slug')) checkString(placement.slug!, '$.placement.slug', problems)
  if (Object.hasOwn(placement, 'providers')) {
    const providers = checkArray(placement.providers!, '$.placement.providers', problems)
    providers?.forEach((provider, index) => {
      checkString(provider, `$.placement.providers[${index}]`, problems)
    })
  }
  if (Object.hasOwn(placement, 'configurationDigest')) {
    checkDigest(placement.configurationDigest!, '$.placement.configurationDigest', problems)
  }
}

function checkExpectedOutputSchema(value: JsonValue, problems: Problems): void {
  const expected = checkObject(value, '$.expectedOutput', problems)
  if (!expected) return
  checkExactKeys(expected, EXPECTED_OUTPUT_KEYS, [], '$.expectedOutput', problems)
  if (Object.hasOwn(expected, 'paths')) {
    const paths = checkArray(expected.paths!, '$.expectedOutput.paths', problems)
    paths?.forEach((path, index) => {
      checkString(path, `$.expectedOutput.paths[${index}]`, problems)
    })
  }
  if (Object.hasOwn(expected, 'schema')) checkDigest(expected.schema!, '$.expectedOutput.schema', problems)
}

function checkRequestSchema(value: unknown, problems: Problems): void {
  if (!isRecord(value)) {
    addProblem(problems, 'strict-schema', 'request-not-object', '$', 'ExecutionRequest must be a JSON object')
    return
  }
  checkExactKeys(value, TOP_LEVEL_KEYS, TOP_LEVEL_REQUIRED, '$', problems)

  if (Object.hasOwn(value, 'contractVersion')) {
    const version = value.contractVersion
    if (version === null) {
      addProblem(problems, 'strict-schema', 'null-not-allowed', '$.contractVersion', 'contractVersion is required and must not be null')
    } else if (version !== '0.2') {
      addProblem(problems, 'strict-schema', 'contract-version', '$.contractVersion', `contractVersion must be '0.2', got ${JSON.stringify(version)}`)
    }
  }
  for (const key of ['executionId', 'taskId', 'policyVersion'] as const) {
    if (Object.hasOwn(value, key)) checkString(value[key]!, `$.${key}`, problems)
  }
  if (Object.hasOwn(value, 'inputs')) checkInputsSchema(value.inputs!, problems)
  if (Object.hasOwn(value, 'command')) checkString(value.command!, '$.command', problems)
  if (Object.hasOwn(value, 'cwd')) checkString(value.cwd!, '$.cwd', problems)
  if (Object.hasOwn(value, 'environment')) checkEnvironmentSchema(value.environment!, problems)
  if (Object.hasOwn(value, 'image')) checkString(value.image!, '$.image', problems)
  if (Object.hasOwn(value, 'limits')) checkLimitsSchema(value.limits!, problems)
  if (Object.hasOwn(value, 'egress')) checkEgressSchema(value.egress!, problems)
  if (Object.hasOwn(value, 'placement')) checkPlacementSchema(value.placement!, problems)
  if (Object.hasOwn(value, 'expectedOutput')) checkExpectedOutputSchema(value.expectedOutput!, problems)
}

// ---------------------------------------------------------------------------
// Validation phase 2: path and identifier refinements
// ---------------------------------------------------------------------------

function checkIdentifier(value: string, path: string, problems: Problems): void {
  if (codePointLength(value) === 0) {
    addProblem(problems, 'path-identifier', 'identifier-invalid', path, 'identifier must not be empty')
  }
}

function checkPath(value: string, path: string, problems: Problems): void {
  if (!isCanonicalAbsolutePosixPath(value)) {
    addProblem(
      problems,
      'path-identifier',
      'path-invalid',
      path,
      'must be an absolute normalized POSIX path (leading /, no empty/./.. segment, no trailing slash except /, no NUL)',
    )
  }
}

function checkPathAndIdentifierRefinements(request: ExecutionRequest, problems: Problems): void {
  for (const key of ['executionId', 'taskId', 'policyVersion'] as const) {
    checkIdentifier(request[key], `$.${key}`, problems)
  }

  request.inputs.forEach((input, index) => {
    const path = `$.inputs[${index}]`
    const idLength = codePointLength(input.id)
    if (idLength < EXECUTION_REQUEST_BOUNDS.minInputIdLength || idLength > EXECUTION_REQUEST_BOUNDS.maxInputIdLength) {
      addProblem(problems, 'path-identifier', 'identifier-invalid', `${path}.id`, `id length must be 1–256 code points, got ${idLength}`)
    }
    checkPath(input.path, `${path}.path`, problems)
  })

  const commandLength = codePointLength(request.command)
  if (commandLength < EXECUTION_REQUEST_BOUNDS.minCommandLength || commandLength > EXECUTION_REQUEST_BOUNDS.maxCommandLength) {
    addProblem(problems, 'path-identifier', 'length-invalid', '$.command', `command length must be 1–65,536 code points, got ${commandLength}`)
  }

  if (request.cwd !== undefined) checkPath(request.cwd, '$.cwd', problems)

  for (const [index, variable] of (request.environment ?? []).entries()) {
    const path = `$.environment[${index}]`
    if (!ENVIRONMENT_NAME_PATTERN.test(variable.name)) {
      addProblem(problems, 'path-identifier', 'identifier-invalid', `${path}.name`, 'name must match ^[A-Za-z_][A-Za-z0-9_]*$')
    }
    if (variable.source === 'secret_ref' && variable.ref.length === 0) {
      addProblem(problems, 'path-identifier', 'identifier-invalid', `${path}.ref`, 'secret reference must not be empty (FER defines no further syntax; §17)')
    }
    if (variable.source === 'adapter_default' && variable.key.length === 0) {
      addProblem(problems, 'path-identifier', 'identifier-invalid', `${path}.key`, 'adapter-default key must not be empty')
    }
  }

  if (request.placement?.slug !== undefined && codePointLength(request.placement.slug) > EXECUTION_REQUEST_BOUNDS.maxPlacementSlugLength) {
    addProblem(problems, 'path-identifier', 'length-invalid', '$.placement.slug', 'slug must be at most 64 code points')
  }

  for (const [index, path] of (request.expectedOutput?.paths ?? []).entries()) {
    checkPath(path, `$.expectedOutput.paths[${index}]`, problems)
  }
}

// ---------------------------------------------------------------------------
// Validation phase 3: limit ranges and defaults
// ---------------------------------------------------------------------------

function checkRange(
  value: number,
  min: number,
  max: number,
  path: string,
  problems: Problems,
): void {
  if (!(value >= min && value <= max)) {
    addProblem(problems, 'limits', 'limit-range', path, `must be between ${min} and ${max}, got ${value}`)
  }
}

function checkLimitRanges(request: ExecutionRequest, problems: Problems): void {
  const { inputs, limits } = request
  if (inputs.length < EXECUTION_REQUEST_BOUNDS.minInputs || inputs.length > EXECUTION_REQUEST_BOUNDS.maxInputs) {
    addProblem(problems, 'limits', 'limit-count', '$.inputs', `inputs count must be 1–16, got ${inputs.length}`)
  }

  let totalInputBytes = 0
  inputs.forEach((input, index) => {
    if (!Number.isSafeInteger(input.bytes) || input.bytes < 0 || input.bytes > EXECUTION_REQUEST_BOUNDS.maxInputBytes) {
      addProblem(problems, 'limits', 'limit-bytes', `$.inputs[${index}].bytes`, `bytes must be a non-negative integer ≤ 64 MiB, got ${input.bytes}`)
      return
    }
    totalInputBytes += input.bytes
  })
  if (totalInputBytes > EXECUTION_REQUEST_BOUNDS.maxTotalInputBytes) {
    addProblem(problems, 'limits', 'limit-bytes', '$.inputs', `total input bytes must be ≤ 256 MiB, got ${totalInputBytes}`)
  }

  checkRange(limits.ttlSeconds, EXECUTION_REQUEST_BOUNDS.ttlSeconds.min, EXECUTION_REQUEST_BOUNDS.ttlSeconds.max, '$.limits.ttlSeconds', problems)
  checkRange(limits.commandTimeoutSeconds, EXECUTION_REQUEST_BOUNDS.commandTimeoutSeconds.min, EXECUTION_REQUEST_BOUNDS.commandTimeoutSeconds.max, '$.limits.commandTimeoutSeconds', problems)
  checkRange(limits.maxOutputBytes, EXECUTION_REQUEST_BOUNDS.maxOutputBytes.min, EXECUTION_REQUEST_BOUNDS.maxOutputBytes.max, '$.limits.maxOutputBytes', problems)
  if (limits.maxStdoutBytes !== undefined) {
    checkRange(limits.maxStdoutBytes, EXECUTION_REQUEST_BOUNDS.maxStdoutBytes.min, EXECUTION_REQUEST_BOUNDS.maxStdoutBytes.max, '$.limits.maxStdoutBytes', problems)
  }
  if (limits.maxStderrBytes !== undefined) {
    checkRange(limits.maxStderrBytes, EXECUTION_REQUEST_BOUNDS.maxStderrBytes.min, EXECUTION_REQUEST_BOUNDS.maxStderrBytes.max, '$.limits.maxStderrBytes', problems)
  }

  for (const [index, variable] of (request.environment ?? []).entries()) {
    if (variable.source === 'literal' && utf8ByteLength(variable.value) > EXECUTION_REQUEST_BOUNDS.maxEnvironmentLiteralBytes) {
      addProblem(problems, 'limits', 'limit-bytes', `$.environment[${index}].value`, 'literal value must be ≤ 8 KiB of UTF-8')
    }
  }

  if ((request.placement?.providers?.length ?? 0) > EXECUTION_REQUEST_BOUNDS.maxPlacementProviders) {
    addProblem(problems, 'limits', 'limit-count', '$.placement.providers', 'at most 16 providers are allowed')
  }
  if ((request.expectedOutput?.paths?.length ?? 0) > EXECUTION_REQUEST_BOUNDS.maxExpectedOutputPaths) {
    addProblem(problems, 'limits', 'limit-count', '$.expectedOutput.paths', 'at most 16 expected output paths are allowed')
  }
}

// ---------------------------------------------------------------------------
// Validation phase 4: semantic duplicate/combination checks
// ---------------------------------------------------------------------------

function reportDuplicates(
  values: readonly string[],
  code: RequestProblemCode,
  pathFor: (index: number) => string,
  pathLabel: string,
  problems: Problems,
): void {
  const firstSeen = new Map<string, number>()
  values.forEach((value, index) => {
    const first = firstSeen.get(value)
    if (first === undefined) {
      firstSeen.set(value, index)
      return
    }
    addProblem(problems, 'semantic', code, pathFor(index), `${pathLabel} ${JSON.stringify(value)} duplicates index ${first}`)
  })
}

function checkSemantics(request: ExecutionRequest, problems: Problems): void {
  reportDuplicates(request.inputs.map(input => input.id), 'duplicate-input-id', index => `$.inputs[${index}].id`, 'input id', problems)
  reportDuplicates(request.inputs.map(input => input.path), 'duplicate-input-path', index => `$.inputs[${index}].path`, 'input path', problems)
  reportDuplicates((request.environment ?? []).map(variable => variable.name), 'duplicate-environment-name', index => `$.environment[${index}].name`, 'environment name', problems)

  if (request.egress.mode === 'allowlist') {
    const { destinations } = request.egress
    if (destinations.length === 0) {
      addProblem(problems, 'semantic', 'allowlist-invalid', '$.egress.destinations', 'an allowlist must have at least one destination')
    }
    destinations.forEach((destination, index) => {
      if (destination.length === 0) {
        addProblem(problems, 'semantic', 'allowlist-invalid', `$.egress.destinations[${index}]`, 'a destination must not be empty')
      }
    })
    reportDuplicates(destinations, 'duplicate-allowlist-destination', index => `$.egress.destinations[${index}]`, 'allowlist destination', problems)
  }

  reportDuplicates(request.placement?.providers ?? [], 'duplicate-placement-provider', index => `$.placement.providers[${index}]`, 'placement provider', problems)
  reportDuplicates(request.expectedOutput?.paths ?? [], 'duplicate-expected-output-path', index => `$.expectedOutput.paths[${index}]`, 'expected output path', problems)
}

// ---------------------------------------------------------------------------
// Preflight construction and public entry points
// ---------------------------------------------------------------------------

const PREFLIGHT_CODE_PRIORITY: readonly PreflightErrorCode[] = [
  'contract_version',
  'unknown_field',
  'path_invariant',
  'duplicate_input',
  'limit_invalid',
  'invalid_request',
]

function preflightCodeFor(problem: RequestProblem): PreflightErrorCode {
  switch (problem.code) {
    case 'contract-version': return 'contract_version'
    case 'unknown-field': return 'unknown_field'
    case 'path-invalid': return 'path_invariant'
    case 'duplicate-input-id':
    case 'duplicate-input-path': return 'duplicate_input'
    case 'limit-range':
    case 'limit-count':
    case 'limit-bytes': return 'limit_invalid'
    default: return 'invalid_request'
  }
}

function executionIdFrom(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const executionId = value.executionId
  return typeof executionId === 'string' && executionId.length > 0 && isWellFormedUnicode(executionId)
    ? executionId
    : undefined
}

function rejectionOf(phase: RequestValidationPhase, problems: Problems, executionId?: string): ExecutionRequestRejection {
  let code: PreflightErrorCode = 'invalid_request'
  let rank = PREFLIGHT_CODE_PRIORITY.length
  for (const problem of problems) {
    const candidate = preflightCodeFor(problem)
    const candidateRank = PREFLIGHT_CODE_PRIORITY.indexOf(candidate)
    if (candidateRank < rank) {
      code = candidate
      rank = candidateRank
    }
  }
  const issues = problems.map(problem => `${problem.path}: ${problem.detail}`)
  return {
    phase,
    code,
    detail: `ExecutionRequest rejected during ${phase}: ${problems.length} problem(s)`,
    issues,
    problems,
    ...(executionId !== undefined ? { executionId } : {}),
  }
}

/**
 * Validate one already-parsed JSON value as an ExecutionRequest, in the §4
 * order: strict schema, path/identifier refinements, limit ranges/defaults,
 * semantic duplicates. A request is returned only when every phase passes.
 */
export function validateExecutionRequest(value: unknown): ExecutionRequestValidationResult {
  const problems: Problems = []
  checkRequestSchema(value, problems)
  if (problems.length > 0) return { ok: false, rejection: rejectionOf('strict-schema', problems, executionIdFrom(value)) }

  const request = value as ExecutionRequest
  checkPathAndIdentifierRefinements(request, problems)
  if (problems.length > 0) return { ok: false, rejection: rejectionOf('path-identifier', problems, executionIdFrom(value)) }

  checkLimitRanges(request, problems)
  if (problems.length > 0) return { ok: false, rejection: rejectionOf('limits', problems, executionIdFrom(value)) }

  checkSemantics(request, problems)
  if (problems.length > 0) return { ok: false, rejection: rejectionOf('semantic', problems, executionIdFrom(value)) }

  return {
    ok: true,
    request: {
      ...request,
      limits: {
        ...request.limits,
        maxStdoutBytes: request.limits.maxStdoutBytes ?? DEFAULT_LOG_BUDGET_BYTES,
        maxStderrBytes: request.limits.maxStderrBytes ?? DEFAULT_LOG_BUDGET_BYTES,
      },
    },
  }
}

/**
 * Strict wire ingress: decode/parse bytes without repair, then validate the
 * ExecutionRequest. No provider or lifecycle code is reachable from here.
 */
export function parseExecutionRequest(
  bytes: Uint8Array,
  options: ParseExecutionRequestOptions = {},
): ExecutionRequestIngressResult {
  const parsed = parseStrictJson(bytes, {
    maxBytes: options.maxBytes ?? MAX_EXECUTION_REQUEST_BYTES,
    maxDepth: options.maxDepth ?? DEFAULT_MAX_JSON_DEPTH,
  })
  if (!parsed.ok) return { ok: false, stage: 'json', problem: parsed.problem }
  const validated = validateExecutionRequest(parsed.value)
  if (!validated.ok) return { ok: false, stage: 'request', rejection: validated.rejection }
  return validated
}

/** Build the §3 PreflightError for a failed ingress attempt. */
export function toPreflightError(failure: ExecutionRequestIngressFailure): PreflightError {
  if (failure.stage === 'request') {
    const { rejection } = failure
    return {
      code: rejection.code,
      ...(rejection.executionId !== undefined ? { executionId: rejection.executionId } : {}),
      detail: rejection.detail,
      issues: [...rejection.issues],
    }
  }
  return {
    code: 'invalid_request',
    detail: `strict JSON ingress failed: ${failure.problem.detail}`,
    issues: [`${failure.problem.code}: ${failure.problem.detail}`],
  }
}

/**
 * Construct the pure §3 preflight failure outcome. `occurredAt` is supplied by
 * the caller because this module has no clock; no lifecycle record or provider
 * call is created.
 */
export function createPreflightFailedOutcome(error: PreflightError, occurredAt: string): PreflightFailedOutcome {
  return {
    kind: 'preflight_failed',
    contractVersion: '0.2',
    error: { ...error, issues: [...error.issues] },
    cleanup: {
      cleanup: 'not_attempted',
      evidence: { kind: 'preflight_validation', detail: error.detail },
    },
    occurredAt,
  }
}
