# FER Execution Contract v0.2.2

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.

**Document revision:** v0.2.2 (review draft).
**Wire contract version:** `contractVersion: '0.2'` (the document revision is not a wire field).
**Baseline:** `agent-federation/fer-poc` at `a859e72`; v0.2.1 in Issue #9.
**Scope:** normative contract text, schemas, predicates, canonicalization, conformance requirements.
**Targeted revision:** F-01–F-05 consistency corrections (absence subject, canonical arrays, stream
completeness, recovery operations, cleanup-state compatibility).

This document resolves the independent adversarial review of v0.2.1 (RV-01–RV-20) at the contract
level. It is documentation only. It does not implement or validate v0.2.2, does not close audit
findings, does not authorize provider replacement or DSH integration, and does not change RFC #46,
DSH #35, the architecture gate, or the single-process FER scope.

Normative terms: **MUST**, **MUST NOT**, **SHOULD**, **SHOULD NOT**, **MAY** are used as defined
in RFC 2119. “Implementation” means any independent FER implementation. “Provider” means an
adapter backend. “Consumer” means a component receiving a receipt/report/outcome.

## 1. Scope and boundaries

FER executes one bounded request and produces execution evidence. It is not a scheduler, task
retry engine, identity authority, credential authority, trust authority, certificate authority,
distributed coordination system, or federation admission authority.

- The caller owns task retries, queueing, priority and acceptance.
- FER owns bounded provider-resource lifecycle reconciliation.
- The provider owns infrastructure execution.
- The worker output is untrusted data.
- A verifier checks structure, binding and declared evidence; it does not establish semantic
  correctness, provider isolation, or federation trust.
- Single-process lifecycle/ledger coordination is the only claimed scope.
- Cross-process CAS, fencing, distributed leases and distributed ledger guarantees are NOT part
  of v0.2.2.

## 2. Version taxonomy

```ts
type ContractVersion = '0.1' | '0.2'
type FerVersion = string // semantic version: /^\d+\.\d+\.\d+$/
type DocumentRevision = '0.2.2' // not a wire field
```

Rules:

- `contractVersion` selects parsing/verification compatibility. v0.2.2 uses `'0.2'`.
- `ferVersion` identifies the producing implementation. It MUST match the semver pattern when
  present. It does not select contract compatibility.
- The document revision (`v0.2.2`) MUST NOT be used as a wire contract version.
- v0.2 `ExecutionRequest` carries `contractVersion: '0.2'` and MUST NOT carry `requestDigest` or
  `ferVersion`.
- v0.2 receipts/reports carry `contractVersion: '0.2'` and `ferVersion`.
- v0.1 receipts/reports use the legacy path. The legacy report carries `contractVersion: '0.1'`,
  `ferVersion` (the carried legacy implementation version, or `'0.1'` if absent), and
  `legacy: true`.
- v0.1 receipts MUST NOT become v0.2 PASS reports. No adapter may synthesize a request digest,
  request binding, actual placement, cleanup evidence, or output evidence that the legacy record
  did not contain.

## 3. Run outcomes and non-created executions (RV-01)

`ExecutionReceipt` represents a **created** provider resource only. A run that may not have created
a resource MUST use a typed outcome; it MUST NOT fabricate `providerExecutionId`, placement,
outputs, limits, or claims.

```ts
type RunOutcome =
  | ReceiptOutcome
  | NotCreatedOutcome
  | AmbiguousOutcome
  | PreflightFailedOutcome

type ReceiptOutcome = {
  kind: 'receipt'
  outcomeVersion: '0.2'
  receipt: ExecutionReceipt
}

type NotCreatedOutcome = {
  kind: 'not_created'
  outcomeVersion: '0.2'
  executionId: string
  taskId: string
  evidence: NotCreatedEvidence
  cleanup: { state: 'not_attempted'; evidence: NotAttemptedEvidence }
  occurredAt: string
}

type AmbiguousOutcome = {
  kind: 'ambiguous'
  outcomeVersion: '0.2'
  executionId: string
  taskId: string
  evidence: AmbiguousEvidence
  cleanup: { state: 'unknown'; evidence: UnknownEvidence }
  attemptConsumed: boolean
  occurredAt: string
}

type PreflightFailedOutcome = {
  kind: 'preflight_failed'
  outcomeVersion: '0.2'
  error: PreflightError
  cleanup: { state: 'not_attempted'; evidence: NotAttemptedEvidence }
  occurredAt: string
}

type AmbiguousEvidence = {
  reason: 'transport' | 'timeout' | 'unclassified' | 'lost_response'
  createRequestSent: boolean
  knownProviderExecutionId?: string
  knownActualPlacement?: ActualPlacement
  detail?: string
}

type PreflightError = {
  code: 'invalid_request' | 'unknown_field' | 'path_invariant' |
        'duplicate_input' | 'limit_invalid' | 'contract_version'
  executionId?: string
  detail: string
  issues: string[]
}
```

Rules:

- `ReceiptOutcome` requires a non-empty `providerExecutionId` and complete `actualPlacement`.
  Receipts may represent `failed`, `timed_out` or `cancelled` created executions with empty
  `outputs`; `outputLimits` MUST still carry measured zero/available evidence.
- `NotCreatedOutcome` covers preflight no-call, adapter-confirmed no-resource and documented
  provider rejection. It has no provider facts and no receipt.
- `AmbiguousOutcome` covers lost response, transport/timeout after a create request, and unknown
  execution state. It may carry known provider facts, but those facts are not a receipt.
- `PreflightFailedOutcome` is pre-provider validation failure. No lifecycle record is created.
- Recovery eligibility:
  - `receipt`: cleanup reconciliation only if `cleanup` is unknown/failed; no task re-execution.
  - `not_created` / `preflight_failed`: no recovery; terminal.
  - `ambiguous`: recovery eligible only through the named gates in §7; verification is not
    allowed because there is no receipt/execution evidence.
- Consumer handling of `ambiguous`: MUST NOT treat it as success, no-resource, or failure with a
  provider ID; MUST retain `knownProviderExecutionId` if present; MUST use the cleanup state and
  recovery policy; MUST NOT issue a task retry.
- Attempt consumption: `attemptConsumed` is true when a create POST was sent or a lifecycle
  recovery attempt was claimed. A create POST that is not known to have been sent is false. Task
  retries remain caller-owned and are not counted by FER.
- Serialization: `outcomeVersion: '0.2'`; `kind` discriminates; no optional receipt fields may be
  used to encode non-created outcomes. `ExecutionReceipt` is never present for `not_created`,
  `ambiguous` or `preflight_failed`.

### 3.0.1 attemptConsumed invariants

| Outcome | `attemptConsumed` | Lifecycle/recovery effect |
| --- | --- | --- |
| `preflight_failed` | false | no record, no provider call, no recovery |
| `not_created` | false | no recovery; terminal `cleanup_not_attempted` |
| `ambiguous` | true iff a create POST was sent or a recovery claim was made | one lifecycle attempt if true; no task retry |
| `receipt` | not applicable | existing creation; cleanup reconciliation is separate |

A create POST that is known not to have been sent cannot consume an attempt. A recovery claim
increments the lifecycle attempt before the provider operation; a crash after claim consumes it.
Caller task retries are outside FER and do not increment this counter.

## 3.1 ExecutionReceipt and supporting types

`ExecutionReceipt` exists only for a created provider resource. All fields are strict; unknown
fields fail validation. `providerExecutionId` and `actualPlacement` are non-empty when present.

```ts
type Digest = `sha256:${string}` // exactly 64 lowercase hex characters

type ArtifactRef = {
  id: string
  path: string
  digest: Digest
  bytes: number
  mediaType: string
}

type EgressPolicy =
  | { mode: 'deny_all' }
  | { mode: 'allow_all' }
  | { mode: 'allowlist'; destinations: string[] }

type EnvironmentEntry =
  | { name: string; source: 'literal'; value: string }
  | { name: string; source: 'secret_ref'; ref: string }
  | { name: string; source: 'adapter_default'; key: string }

type ExecutionLimits = {
  ttlSeconds: number
  commandTimeoutSeconds: number
  maxOutputBytes: number
  maxStdoutBytes: number
  maxStderrBytes: number
}

type PlacementRequest = {
  slug?: string
  providers?: string[]
  configurationDigest?: Digest
}

type ExpectedOutput = { paths?: string[]; schema?: string }

type ActualPlacement = {
  provider: string
  slug: string
  configurationDigest?: Digest
}

type ExecutionCost = {
  estimatedMicroUsd: number
  hourlyMicroUsd?: number
  rateCardVersion?: string
}

type AdapterStatus = {
  state: 'provisioning' | 'running' | 'completed' | 'failed' | 'timed_out' | 'cancelled'
  startedAt?: string
  endedAt?: string
  endReason?: string
  cost?: ExecutionCost
  attempts?: unknown[]
}

type AdapterExecution = {
  provider: string
  slug: string
  providerExecutionId: string
  request: ExecutionRequest
  createdAt: string
  startedAt?: string
  expiresAt?: string
  egress: EgressPolicy
  cost?: ExecutionCost
  attempts?: unknown[]
}

type ProducerClaim =
  | { checkId: 'fer.claim.exit-code'; outcome: 'PASS'|'FAIL'|'UNSUPPORTED'|'NOT_EVALUATED'; detail?: string }
  | { checkId: 'fer.claim.egress-policy'; outcome: 'PASS'|'FAIL'|'UNSUPPORTED'|'NOT_EVALUATED'; detail?: string }

type ProducerClaims = {
  checkerId: string
  checkerVersion: string
  // Runtime schema requires exactly these two unique check IDs.
  claims: [ProducerClaim, ProducerClaim]
}

type ReceiptCleanupResult = TerminationResult & {
  cleanup: 'confirmed' | 'unknown' | 'failed'
}

type ExecutionReceipt = {
  contractVersion: '0.2'
  ferVersion: FerVersion
  requestDigest: Digest
  executionId: string
  taskId: string
  policyVersion: string
  status: 'completed' | 'failed' | 'timed_out' | 'cancelled'
  actualPlacement: ActualPlacement
  providerExecutionId: string          // MUST be non-empty
  capabilityDigest: Digest            // canonical ProviderCapabilities descriptor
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
```

`capabilityDigest = sha256("fer.capabilities.v0.2\n" + JCS(ProviderCapabilities))`.

A receipt represents a created resource, so its `cleanup` MUST NOT be `not_attempted`.
`cleanup=not_attempted` is valid only for `not_created`/`preflight_failed` outcomes. A receipt
with `cleanup=not_attempted` fails `fer.check.cleanup/1`. `outputs` MAY be empty for a created
execution that failed/timed out/cancelled before collection; `outputLimits` evidence is still
mandatory and `output-digest/1` follows the no-obligation/partial rules.

### 3.2 Failure-to-outcome mapping

| Event | Normative outcome | Execution state | Cleanup state |
| --- | --- | --- | --- |
| Preflight validation failure | `preflight_failed` | `failed` (only in error outcome) | `not_attempted` |
| Adapter-confirmed no resource | `not_created` | `failed` | `not_attempted` |
| Documented provider rejection before resource | `not_created` | `failed` | `not_attempted` |
| Ambiguous error after POST, no usable id | `ambiguous` | `unknown` | `unknown` |
| POST id, wait observed failed | `ambiguous` (known facts allowed) or `receipt` if complete evidence exists | `failed` or `unknown` | `unknown` until evidence |
| POST id, wait transport/timeout | `ambiguous` | `unknown` | `unknown` until evidence |
| Exec/collect failure after creation | `receipt` with `status:'failed'` (or `ambiguous` if no complete receipt evidence) | `failed` | `unknown` until evidence |
| Caller abort before terminal | `ambiguous` | `unknown` or `cancelled` | `unknown` until evidence |
| Creation + terminal evidence complete | `receipt` | historical terminal state | per `cleanup` |
| Recovery found failed resource | reconciliation result (not `RunOutcome`; no new receipt) | `failed` historical | `unknown` until evidence |
| Termination confirmed | existing `receipt` updated cleanup | unchanged historical | `confirmed` |
| Termination error | existing `receipt`/`ambiguous` | unchanged | `failed`/`unknown` |
| Overall execution deadline | `ambiguous` if no complete receipt; `receipt` if terminal evidence exists | `timed_out`/`unknown` | `unknown` |
| Persisted-intent integrity failure | reconciliation result | unchanged | `unknown`; known-ID terminate allowed |

A `receipt` is never synthesized for a row that says `ambiguous`/`not_created`/`preflight_failed`.

## 3.3 Requested versus actual placement

`requestDigest` binds the **requested** placement. `ExecutionReceipt.actualPlacement` records the
**actual** provider/configuration. They are separate checks.

- `actualPlacement.provider` and `actualPlacement.slug` MUST be non-empty.
- If `request.placement.providers` is present, actual provider MUST be a member.
- If `request.placement.slug` is present, actual slug MUST equal it.
- If `request.placement.configurationDigest` is present, actual configuration digest MUST equal it;
  a missing actual digest is FAIL.
- If actual `configurationDigest` is absent and the request does not constrain it, add
  `fer.integrity.configuration-unbound`. `PASS` with this limitation does not prove configuration
  reproducibility.
- A valid `requestDigest` does not excuse a foreign provider/slug; `fer.check.placement/1` fails.
- If `request.placement` is absent or `providers` is empty, any actual provider is accepted, but
  actual placement is still recorded and mandatory.

## 4. Execution request and path/input invariants (RV-15)

`ExecutionRequest` is strict. Optional fields MUST be omitted when absent; explicit `null` is
invalid.

```ts
type ExecutionRequest = {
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
```

Validation MUST occur in this order before `lifecycle.begin()` and before any adapter call:

1. Strict schema: unknown fields (including `requestDigest`/`ferVersion`) fail.
2. Path and identifier refinements.
3. Limit ranges and defaults.
4. Semantic duplicate/combination checks.
5. Preflight outcome construction.

Invariants:

- `inputs` length 1–16; each `id` 1–256; each path absolute POSIX, normalized, no `.`/`..`
  traversal segments, no NUL; duplicate input IDs and duplicate input paths MUST fail.
- Each input `bytes` is a non-negative integer ≤ 64 MiB; total input bytes ≤ 256 MiB.
- `command` length 1–65,536; `cwd` and every `expectedOutput.paths` entry are absolute normalized
  POSIX paths with no traversal; duplicate expected paths fail; max 16 expected paths.
- `environment` names match `^[A-Za-z_][A-Za-z0-9_]*$`; duplicate names fail; literal values are
  ≤ 8 KiB; secret references use the reference form, not values.
- `placement.providers` max 16; duplicate providers fail; empty array means no provider
  constraint; `placement.slug` max 64; `configurationDigest` is a digest when present.
- `egress.allowlist.destinations` must be non-empty, have no duplicates and no empty strings;
  canonical comparison is set equality.
- `limits` ranges: `ttlSeconds` 60–86,400; `commandTimeoutSeconds` 1–86,400;
  `maxOutputBytes` 1–64 MiB; `maxStdoutBytes`/`maxStderrBytes` 1–1 MiB; defaults for the two log
  budgets are 65,536.
- Invalid requests MUST NOT invoke the provider or create a lifecycle record.

## 5. Canonical ExecutionIntent (RV-05)

The canonical intent is a complete, normalized object. Independent implementations MUST produce
the same canonical JSON and digest from equivalent requests.

```ts
type IntentEnvironment =
  | { name: string; source: 'literal'; value: string }
  | { name: string; source: 'secret_ref'; ref: string }
  | { name: string; source: 'adapter_default'; key: string }

type ExecutionIntent = {
  contractVersion: '0.2'
  executionId: string
  taskId: string
  policyVersion: string
  command: string
  cwd: string | null
  image: string | null
  inputs: ArtifactRef[]                 // sorted by id
  environment: IntentEnvironment[]      // sorted by name
  limits: ExecutionLimits
  egress: EgressPolicyCanonical
  placement: {
    slug: string | null
    providers: string[]                 // sorted; empty means no constraint
    configurationDigest: Digest | null
  }
  expectedOutput: {
    paths: string[]                     // sorted; empty means none
    schema: string | null
  }
}

type EgressPolicyCanonical =
  | { mode: 'deny_all' }
  | { mode: 'allow_all' }
  | { mode: 'allowlist'; destinations: string[] } // sorted, set semantics
```

Normalization rules:

- Optional request fields normalize to `null` for scalars/objects and `[]` for arrays; absent and
  explicit values MUST NOT produce different canonical intents. On the wire, optional fields are
  omitted, not `null`.
- `inputs` sorted by `id`; duplicate IDs/paths already rejected.
- `environment` sorted by `name`; duplicate names rejected. Literal values remain literals; secret
  references include only the immutable/versioned reference; adapter defaults include only the
  key. Resolved secret values are never in the intent.
- `limits` includes resolved defaults (`maxStdoutBytes`/`maxStderrBytes`), so defaults affect the
  digest.
- `egress.allowlist.destinations` sorted lexicographically and deduplicated? Duplicates MUST be
  rejected at ingress; canonical is the sorted set.
- `placement.providers` sorted lexicographically; duplicates rejected. `placement` is always
  present in canonical form.
- `expectedOutput.paths` sorted lexicographically; duplicates rejected. `expectedOutput` is always
  present in canonical form.
- `contractVersion` is included; `ferVersion`, requestDigest, timestamps, trace IDs, labels,
  retries and provider responses are excluded.

Deterministic comparison/normalization:

- **String comparison** is lexicographic by Unicode scalar value (code point), shorter prefix
  first. Locale collation, case folding and Unicode normalization MUST NOT be used. Strings MUST be
  valid Unicode scalar sequences; unpaired surrogates are invalid.
- **Arrays** are sorted by the specified key with the code-point comparator. Stable sorting is not
  required because duplicate sort keys are rejected. No implementation may preserve wire order.
- **Paths and identifiers** are compared by exact code-point equality. Paths MUST already be
  canonical absolute POSIX paths (leading `/`, no empty segment, no trailing slash except `/`, no
  `.`/`..` segment, no NUL); canonicalization does not rewrite or resolve paths. Identifiers are
  case-sensitive; no Unicode normalization.
- **Duplicate detection** is exact code-point equality of the normalized key, before JCS:
  duplicate input IDs, duplicate input paths, duplicate environment names, duplicate allowlist
  destinations, duplicate placement providers and duplicate expected-output paths MUST be rejected
  at ingress. No case folding, path alias resolution or Unicode folding is performed.

| Array | Sort key | Duplicate key rejected |
| --- | --- | --- |
| `inputs` | `id` | `id`, `path` |
| `environment` | `name` | `name` |
| `egress.allowlist.destinations` | destination string | destination string |
| `placement.providers` | provider string | provider string |
| `expectedOutput.paths` | path string | path string |

Canonical serialization and digest:

```text
canonicalIntent = JCS(ExecutionIntent)              // RFC 8785
requestDigest  = "sha256:" + hex(SHA-256(UTF8("fer.request.v0.2\n" + canonicalIntent)))
```

`JCS` is RFC 8785 JSON Canonicalization Scheme. The digest is never part of its own input.

### 5.1 Canonicalization test vectors

**Vector A.** All optional fields present, arrays in non-canonical wire order. The normalized
intent is:

```json
{"command":"cat /tmp/fer/input.txt","contractVersion":"0.2","cwd":"/tmp/fer","egress":{"destinations":["a.example","b.example"],"mode":"allowlist"},"environment":[{"name":"MODE","source":"literal","value":"test"},{"name":"TOKEN","ref":"secret://task/token/v3","source":"secret_ref"}],"executionId":"exec-a","expectedOutput":{"paths":["/tmp/fer/log.txt","/tmp/fer/out.txt"],"schema":null},"image":null,"inputs":[{"bytes":6,"digest":"sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03","id":"input:a","mediaType":"text/plain","path":"/tmp/fer/input.txt"},{"bytes":3,"digest":"sha256:2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae","id":"input:b","mediaType":"text/plain","path":"/tmp/fer/other.txt"}],"limits":{"commandTimeoutSeconds":60,"maxOutputBytes":65536,"maxStderrBytes":65536,"maxStdoutBytes":65536,"ttlSeconds":300},"placement":{"configurationDigest":null,"providers":["e2b","sandcovery"],"slug":"e2b/2x4"},"policyVersion":"fer-poc-0","taskId":"task-a"}
```

`requestDigest` = `sha256:4dad77dde37c8f2e8e63156fd8341f9d73143f09abc08f705679f1ea3644f5c1`.

A second implementation that receives the same semantic request with `inputs` ordered `[b,a]`,
`environment` ordered `[TOKEN,MODE]`, `providers` ordered `[sandcovery,e2b]`, destinations ordered
`[b.example,a.example]`, and expected paths ordered `[out,log]` MUST produce the same canonical
intent and digest.

**Vector B.** Optional fields absent; canonical normalization emits null/empty values.
The vectors below are unchanged by the F-02 comparator clarification; they use ASCII keys and
already-canonical paths.

```json
{"command":"true","contractVersion":"0.2","cwd":null,"egress":{"mode":"deny_all"},"environment":[],"executionId":"exec-b","expectedOutput":{"paths":[],"schema":null},"image":null,"inputs":[{"bytes":6,"digest":"sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03","id":"input:a","mediaType":"text/plain","path":"/tmp/fer/a.txt"}],"limits":{"commandTimeoutSeconds":1,"maxOutputBytes":1024,"maxStderrBytes":65536,"maxStdoutBytes":65536,"ttlSeconds":60},"placement":{"configurationDigest":null,"providers":[],"slug":null},"policyVersion":"fer-poc-0","taskId":"task-b"}
```

`requestDigest` = `sha256:28ab7941c380f378f4cf1b0417e8da8103df6fa73057055a4526c43fcd9cb012`.

A request that omits `maxStdoutBytes`/`maxStderrBytes` and gets the defaults MUST produce the
same digest as the canonical intent above. A request with an explicit `null` optional field MUST
fail ingress.

## 6. Create and recovery outcomes

```ts
type CreateResult =
  | { kind: 'created'; execution: AdapterExecution }
  | { kind: 'not_created'; evidence: NotCreatedEvidence; detail?: string }
  | { kind: 'ambiguous'; evidence: AmbiguousEvidence }

type NotCreatedEvidence =
  | { kind: 'preflight_validation'; detail: string }
  | { kind: 'adapter_confirmed_no_resource'; detail: string }
  | { kind: 'provider_rejected_before_resource'; providerCode: string; policyRef: string }
```

CreateResult to RunOutcome mapping:

| CreateResult | RunOutcome |
| --- | --- |
| preflight (no adapter call) | `preflight_failed` |
| `not_created` | `not_created` |
| `ambiguous` | `ambiguous` |
| `created` + complete terminal evidence | `receipt` |
| `created` but no complete receipt evidence | `ambiguous` with known provider facts |

A `created` adapter result alone is not a receipt. The run driver builds a receipt only when
terminal execution evidence (timestamps/status, outputs/output limits, claims, cleanup) is
available; otherwise it returns an ambiguous outcome with known provider facts and no receipt.

- `preflight_validation` and `adapter_confirmed_no_resource` produce `cleanup_not_attempted`.
- `provider_rejected_before_resource` requires a provider-specific documented code/policy and
  conformance evidence; HTTP 4xx alone is not evidence.
- Unknown errors, 409/429/5xx, transport errors and timeouts are `ambiguous`.
- A generic error MUST be treated as ambiguous unless it carries typed `not_created` evidence.
- A `not_created` outcome MUST NOT contain provider ID/placement or a receipt.

## 7. Recovery capabilities, assurance and gates (RV-11, RV-12)

```ts
type Assurance = 'declared' | 'documented' | 'tested_once' | 'attested'
// total order: declared < documented < tested_once < attested

type Attestation = {
  issuer: string
  subject: { provider: string; slug?: string; configurationDigest?: string }
  scope: string[]
  issuedAt: string
  validUntil: string
  evidenceRef: string
  verificationPolicy: string
  policyResult: 'accepted' | 'rejected' // external policy result; FER does not establish issuer trust
}

type Claim<T> = {
  value: T
  assurance: Assurance
  evidenceRef?: string
  attestation?: Attestation
}

type RecoveryCapabilities = {
  idempotencyKey: Claim<'supported' | 'unsupported'>
  providerResourceId: Claim<'supported' | 'unsupported'>
  providerLookup:
    | { value: 'supported'; assurance: Assurance; lookupKey: 'executionId'; operation: 'lookupByExecutionId' }
    | { value: 'unsupported'; assurance: Assurance }
}

type TechnicalCapabilities = {
  egress: Claim<'enforced' | 'reported_only' | 'unsupported'>
  create: Claim<'idempotent' | 'non_idempotent' | 'unknown'>
  recovery: RecoveryCapabilities
  termination: Claim<'sync_destroyed' | 'async' | 'unknown'>
  isolation: Claim<'isolated' | 'shared' | 'unknown' | 'unsupported'>
  ttl: Claim<'provider_enforced' | 'fer_enforced' | 'both' | 'unsupported'>
}

type AdapterConfiguration = {
  provider: string
  slug: string
  egressMode: 'deny_all' | 'allow_all' | 'allowlist'
  waitTimeoutMs: number
  pollIntervalMs: number
}

type ProviderCapabilities = {
  descriptorVersion: '0.2'
  technical: TechnicalCapabilities
  configuration: AdapterConfiguration
}

type RecoverBasis = 'idempotency_key' | 'provider_resource_id' | 'provider_lookup'

type CleanupSubject =
  | { kind: 'provider_resource'; providerExecutionId: string }
  | { kind: 'execution_lookup'; executionId: string }

type AbsentEvidence =
  | { kind: 'provider_confirmed_absent'; subject: CleanupSubject; policyRef: string; responseDigest: Digest; providerCode?: string }
  | { kind: 'documented_not_found'; subject: CleanupSubject; policyRef: string; responseDigest: Digest; providerCode?: string }
```

`assuranceAtLeast(actual, minimum)` is a total order predicate:

| actual \ minimum | declared | documented | tested_once | attested |
| --- | --- | --- | --- | --- |
| declared | true | false | false | false |
| documented | true | true | false | false |
| tested_once | true | true | true | false |
| attested | true | true | true | true |

`unsupported` is not an assurance and MUST NOT appear in that column. `attested` additionally
requires `attestation.policyResult === 'accepted'` under an external policy; without that result
the claim is downgraded to `documented` with `fer.integrity.attestation-not-verified`. FER does
not establish issuer trust.

`egress` / TTL / termination consumption:

- `request.egress.mode === 'deny_all'` or `'allowlist'`: `egress.value` MUST be `'enforced'`
  for `fer.check.capabilities/1` PASS. `reported_only` → `INCOMPLETE` with
  `fer.trust.egress-not-enforced`; `unsupported` → `FAIL`.
- `request.egress.mode === 'allow_all'`: `enforced` → PASS; `reported_only`/`unsupported` → PASS
  with the same limitation (no restrictive policy to enforce).
- `ttl.value === 'unsupported'` → `FAIL` (the requested bound is not established). `provider`/`fer`/
  `both` are acceptable only if the corresponding deadline is enforced; otherwise `FAIL`.
- `cleanup=confirmed` with documented synchronous/absence evidence requires
  `termination.value` compatible with the evidence and assurance ≥ documented; `termination.value`
  `'unknown'` cannot confirm.

Recovery selection:

1. **Known provider ID** (`providerExecutionId` persisted): allowed when
   `providerResourceId.value === 'supported'`. Use `inspect(providerExecutionId)` and
   `terminate(providerExecutionId)`. MUST NOT resolve execution secrets. This path is chosen even
   if idempotency/lookup are unsupported, and MUST NOT be hidden by another capability.
2. **Idempotency key** (no known ID): allowed only when all hold:
   - `create.value === 'idempotent'` and `assuranceAtLeast(create.assurance, 'documented')`;
   - `recovery.idempotencyKey.value === 'supported'` and
     `assuranceAtLeast(recovery.idempotencyKey.assurance, 'documented')`;
   - persisted intent validates and `requestDigest` matches;
   - every required `secret_ref` resolves to its original immutable/versioned reference.
   Otherwise no creating request is issued; record `cleanup_unknown`.
3. **Provider lookup** (no ID/key path): allowed only when
   `providerLookup.value === 'supported'`, `assuranceAtLeast(..., 'documented')`,
   `lookupKey === 'executionId'`, and `operation === 'lookupByExecutionId'`. The adapter operation
   is exactly `lookupByExecutionId(executionId): RecoverResult`; it MUST NOT create a resource.
   Missing key/operation or unsupported lookup means no provider call.
4. Otherwise `unsupported`/`cleanup_unknown`.

`RecoverResult` and recovery outcome:

```ts
type RecoverResult =
  | { kind: 'found'; execution: AdapterExecution; basis: RecoverBasis }
  | { kind: 'absent'; evidence: AbsentEvidence; basis: RecoverBasis; subject: CleanupSubject; observedAt: string }
  | { kind: 'ambiguous'; evidence: UnknownEvidence; basis: RecoverBasis; subject: CleanupSubject; observedAt: string }
  | { kind: 'unsupported'; basis?: RecoverBasis; reason: string }

type RecoveryCleanupResult = TerminationResult & {
  cleanup: 'confirmed' | 'unknown' | 'failed'
}

type RecoveryOutcome =
  | { kind: 'found'; execution: AdapterExecution; cleanup: RecoveryCleanupResult }
  | { kind: 'absent'; subject: CleanupSubject; cleanup: RecoveryCleanupResult }
  | { kind: 'ambiguous'; subject: CleanupSubject; cleanup: RecoveryCleanupResult }
  | { kind: 'unsupported'; cleanup: RecoveryCleanupResult }
```

`found` includes failed/creating/destroyed resources. `RecoveryOutcome.absent` is the only place a
lookup-based absence may be represented without a `providerExecutionId`; it uses
`subject.kind='execution_lookup'` and `subject.executionId`. It is not a receipt and MUST NOT be
converted into an `ExecutionReceipt`.

`absent` maps to termination evidence as follows:

- `RecoverResult.absent.subject` MUST equal `evidence.subject`; a mismatch is invalid.
- `provider_confirmed_absent` maps to `ConfirmedEvidence.provider_confirmed_absent` with the same
  `subject`, `policyRef` and `responseDigest`.
- `documented_not_found` maps to `ConfirmedEvidence.documented_absent` only when the registered
  policy, subject kind/operation, response digest and conformance evidence match; otherwise to
  `UnknownEvidence.insufficient_absence`.
- A generic not-found, unregistered policy or subject mismatch is never confirmed; it maps to
  `RecoverResult.ambiguous`/`RecoveryOutcome.ambiguous` with cleanup unknown.
- `unsupported` is never `absent` evidence.

A lookup-based absence means "no resource is associated with this `executionId` under the
registered lookup policy"; it does not establish destruction or absence of any particular
`providerExecutionId`. Consumer interpretation MUST retain that distinction.

Recovery operation contracts:

```ts
type OperationError = {
  code: 'timeout' | 'transport' | 'auth' | 'rate_limited' | 'provider_error'
  retryable: boolean
  detail: string
}

type InspectResult =
  | { kind: 'found'; execution: AdapterExecution; state: 'creating'|'running'|'failed'|'destroyed'|'paused'; observedAt: string }
  | { kind: 'not_found'; evidence: AbsentEvidence | UnknownEvidence; observedAt: string }
  | { kind: 'ambiguous'; evidence: UnknownEvidence; observedAt: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'error'; error: OperationError }

interface RecoveryOperations {
  inspect(providerExecutionId: string, signal: AbortSignal): Promise<InspectResult>
  terminate(providerExecutionId: string, signal: AbortSignal): Promise<TerminationResult>
  lookupByExecutionId(executionId: string, signal: AbortSignal): Promise<RecoverResult>
}
```

Operation rules:

- `inspect`/`terminate`: known-ID path only; MUST NOT create. `inspect` returns found/not-found/
  unsupported/error; `terminate` returns `TerminationResult` with cleanup confirmed/unknown/failed
  (not `not_attempted`). `InspectResult.found` maps to `RecoveryOutcome.found`; `not_found` maps to
  absence evidence subject `provider_resource` only under a matching `inspect` policy, otherwise
  to `ambiguous`/`insufficient_absence`; `unsupported`/`error` map to unknown.
- `lookupByExecutionId`: lookup path only; MUST NOT create. It returns found/absent/unsupported;
  `absent` carries `subject.kind='execution_lookup'`.
- Error/timeout mapping:
  - inspect error/timeout → `cleanup_unknown` (`teardown_unknown`/`ambiguous_404` as applicable);
  - terminate error/timeout → `cleanup_failed` or `cleanup_unknown`; never confirmed;
  - lookup error/timeout → `cleanup_unknown`; never absent/confirmed.
- Known-ID operation eligibility: `providerResourceId.value === 'supported'` and
  `assuranceAtLeast(providerResourceId.assurance, 'declared')`. A confirmed cleanup claim from a
  known-ID operation additionally requires `assuranceAtLeast(..., 'documented')`; a declared-only
  operation may attempt inspect/terminate but its result cannot confirm destruction/absence.
- Lookup operation eligibility requires `providerLookup.value === 'supported'`,
  `assuranceAtLeast(..., 'documented')`, `lookupKey === 'executionId'` and
  `operation === 'lookupByExecutionId'`.
- Timeouts: inspect/lookup use the remaining reconciliation signal; terminate uses its independent
  `CLEANUP_TIMEOUT_MS` budget. No operation may extend the execution deadline.
- Known-ID cleanup remains allowed when intent integrity fails or secrets are unavailable; it does
  not require request reconstruction, idempotency, or secret resolution.
- `found` behavior for recovery: creating/running → attempt terminate by ID; failed/destroyed →
  attempt terminate/absence evidence; do not re-execute the workload; do not wait for a new run.
- `RecoveryOutcome.cleanup` MUST be confirmed/unknown/failed; `not_attempted` is valid only for
  no-resource run outcomes, never recovery of a found/absent resource. `RecoveryOutcome.ambiguous`
  and `unsupported` MUST carry cleanup unknown; `absent` confirmed only with §8 evidence.

A declared-only idempotency (`assurance: 'declared'`) MUST NOT authorize a creating recovery.
Recovery attempt consumption is one lifecycle claim per pass; a crash after claim consumes the
attempt; `maxAttempts`/deadline bound retries. No task retry.

## 7.1 Execution deadline and budget separation (G-04, RV-14)

```ts
interface LifecycleStore {
  begin(request: ExecutionRequest, deadlineMs?: number): Promise<LifecycleRecord>
  update(executionId: string, patch: Record<string, unknown>): Promise<LifecycleRecord>
  claimAttempt(executionId: string, maxAttempts: number, leaseMs: number): Promise<unknown>
  get(executionId: string): Promise<LifecycleRecord | undefined>
  pending(): Promise<LifecycleRecord[]>
}

type RunOptions = {
  signal?: AbortSignal
  lifecycle?: LifecycleStore
  lifecycleDeadlineMs?: number   // reconciliation budget; default 600_000
  executionDeadlineMs?: number   // overall execution budget; default ttlSeconds * 1000
}

const CLEANUP_TIMEOUT_MS = 30_000
```

Rules:

- `executionDeadlineMs` MUST be > 0 and ≤ `request.limits.ttlSeconds * 1000`; otherwise preflight
  fails. Default is `ttlSeconds * 1000`.
- It starts after ingress validation and before `lifecycle.begin()`. Internally it is absolute:
  `deadlineAt = acceptedAt + executionDeadlineMs`.
- Remaining time is propagated to lifecycle begin, create, wait/poll, exec and collect via combined
  abort signals. Each adapter request MUST use a per-request timeout derived from the remaining
  execution time; `waitTimeoutMs` MUST NOT extend beyond the remaining deadline.
- Teardown is NOT bounded by `executionDeadlineMs`. Every teardown attempt, including normal-path
  teardown, gets an independent `CLEANUP_TIMEOUT_MS` and MUST NOT be shortened by the execution
  deadline or a caller-aborted signal.
- `lifecycleDeadlineMs` is a separate reconciliation budget (milliseconds), default 600,000; it
  does not bound a live execution.
- On execution-deadline expiry: abort create/wait/exec/collect; if a resource may exist, attempt
  independent teardown; outcome is `ambiguous` unless a complete receipt already exists, in which
  case execution is `timed_out`; cleanup evidence follows §8. No success/confirmed claim on timeout.
- Cancellation race: if caller abort and deadline fire together, teardown still gets its full
  independent budget; record the first terminal reason and cleanup evidence separately.
- The execution deadline does not itself terminate the provider resource. FER MUST attempt
  independent teardown; if teardown times out or is unconfirmed, cleanup is unknown/failed. Provider
  TTL remains a backstop, not evidence of cleanup.

## 8. Cleanup, termination, absence and teardown budget

`TerminationResult` is a discriminated union. `cleanup` and evidence kinds cannot be mixed.

```ts
type TerminationResult =
  | { cleanup: 'confirmed'; evidence: ConfirmedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'unknown'; evidence: UnknownEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'failed'; evidence: FailedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }
  | { cleanup: 'not_attempted'; evidence: NotAttemptedEvidence; providerStatus?: AdapterStatus; limitations?: Limitation[] }

type ConfirmedEvidence =
  | { kind:'provider_confirmed_destruction'; providerExecutionId:string; observedAt:string; providerCode?:string; policyRef:string }
  | { kind:'provider_confirmed_absent'; subject:CleanupSubject; observedAt:string; policyRef:string; responseDigest:Digest }
  | { kind:'documented_synchronous_deletion'; providerExecutionId:string; policyRef:string; observedAt:string }
  | { kind:'documented_absent'; subject:CleanupSubject; policyRef:string; responseDigest:Digest; observedAt:string }
  | { kind:'observed_absent_after_termination'; providerExecutionId:string; attempts:number; firstObservedAt:string; lastObservedAt:string; consistencyWindowMs:number; policyRef:string }

type UnknownEvidence =
  | { kind:'ambiguous_404'; subject:CleanupSubject; observedAt:string; operation:'delete'|'lookup'; detail:string }
  | { kind:'insufficient_absence'; subject:CleanupSubject; observedAt:string; detail:string }
  | { kind:'teardown_unknown'; providerExecutionId?:string; observedAt:string; detail:string }

type FailedEvidence = { kind:'teardown_failed'; providerExecutionId:string; observedAt:string; detail:string }
type NotAttemptedEvidence =
  | { kind:'preflight_validation'; detail:string }
  | { kind:'not_created'; reason:'adapter_confirmed_no_resource'|'provider_rejected_before_resource'; policyRef?:string }
```

`AbsencePolicy` is a registered, provider-specific policy:

```ts
type AbsencePolicy = {
  policyId: string
  provider: string
  operation: 'delete' | 'lookup' | 'inspect'
  acceptedHttpStatus: number[]
  acceptedResponseShape: string   // documented code/shape identifier
  conformanceRef: string
  assurance: 'documented' | 'tested_once' | 'attested'
}
```

Rules:

- An unqualified HTTP 404/not-found response MUST produce `ambiguous_404` and
  `cleanup_unknown`. A 404 MUST NOT be labeled `provider_confirmed_absent` by itself.
- `provider_confirmed_absent`, `documented_absent`, `documented_synchronous_deletion` and
  `observed_absent_after_termination` require a registered `policyRef` with matching provider,
  operation, response shape, conformance reference and assurance ≥ documented.
- `CleanupSubject` binds absence evidence: `provider_resource` carries a provider ID;
  `execution_lookup` carries only the lookup `executionId`. A receipt's confirmed absence MUST use
  `provider_resource`; `execution_lookup` is valid only in `RecoveryOutcome.absent` and MUST NOT be
  copied into a receipt. No provider ID may be fabricated for a lookup absence.
- `AbsencePolicy.operation` must match the subject/operation: `lookup` policies produce
  `execution_lookup` evidence; `delete` policies produce `provider_resource` evidence. A policy for
  one MUST NOT authorize the other.
- DELETE 404, inspect not-found and lookup 404 are distinct `operation` values; a policy for one
  MUST NOT authorize another. `lookup` policies produce `execution_lookup` subjects; `delete` and
  `inspect` policies produce `provider_resource` subjects.
- Endpoint absence, stale routing, authorization masking and unknown provider state are
  `ambiguous_404`/`unknown`; they are not resource absence.
- `documented_synchronous_deletion` additionally requires a termination capability
  `sync_destroyed` with assurance ≥ documented and a conformance test.
- `documented_synchronous_deletion`/`documented_absent` require provider-specific documentation
  plus conformance testing; attestation is optional, not required. This resolves G-06.
- `ambiguous_404` evidence object never confirms, even if a policy exists; a policy reclassifies
  the result to the documented evidence kind.
- Examples: DELETE 404 with no registered policy → `{cleanup:'unknown', evidence:{kind:'ambiguous_404', operation:'delete'}}`.
  DELETE 404 with a registered delete policy and conformance evidence → `documented_absent`
  (confirmed). Lookup 404 with only a delete policy → `ambiguous_404`; the operation must match.
  Lookup absence under a registered lookup policy is represented as
  `RecoveryOutcome.absent` with `subject:{kind:'execution_lookup', executionId}`, no provider ID,
  and no receipt. A lookup absence cannot be copied into a receipt; a later known provider ID
  requires a separate terminate/absence result.
- `cleanup=confirmed` MUST NOT carry `ambiguous_404`, `insufficient_absence`,
  `teardown_unknown`, `teardown_failed`, `preflight_validation` or `not_created`.
- `cleanup_not_attempted` is terminal; `cleanup_pending` is the initial state for a resource that
  may exist. `pending()` selects exactly `cleanup_pending`, `cleanup_unknown`, `cleanup_failed`;
  never `cleanup_not_attempted` or `cleanup_confirmed`.
- `CLEANUP_TIMEOUT_MS = 30_000` (normative). Every teardown attempt, including normal-path
  teardown, receives an independent timeout of this value. It MUST NOT be shortened by the
  execution deadline or caller-aborted signal. If it expires, cleanup is
  `unknown`/`failed`; confirmed cleanup MUST NOT be claimed.
- Cleanup phase/state mapping: `creating/created/running` → `cleanup_pending`; preflight/no-resource
  → `cleanup_not_attempted`; unknown/ambiguous → `cleanup_unknown`; teardown error → `cleanup_failed`;
  confirmed evidence → `cleanup_confirmed`.
- Runtime `TerminationResultSchema` MUST reject every forbidden cleanup/evidence pair. Tests MUST
  iterate the full cleanup × evidence matrix and include representative `@ts-expect-error`
  compile-time checks.

## 9. Output limits, streams and artifact provenance (RV-06, RV-07, RV-10)

`ExecutionLimits` is defined in §4. `maxOutputBytes` applies to collected artifact bytes.
`maxStdoutBytes` and `maxStderrBytes` are separate budgets (not a shared aggregate); defaults are
65,536 each.

```ts
type StreamCompletenessEvidence =
  | { kind: 'provider_reported'; value: 'complete' | 'truncated'; providerEvidenceRef: string }
  | { kind: 'adapter_enforced'; value: 'truncated'; reason: 'adapter_budget'; limitBytes: number }
  | { kind: 'unknown'; reason: 'no_provider_length' | 'no_provider_statement' | 'unverifiable' }

type StreamLimitEvidence = {
  retainedBytes: number
  observedBytes: number          // bytes actually read/retained by the adapter
  providerTotalBytes?: number    // provider-declared original size, if available
  completeness: StreamCompletenessEvidence
}

type OutputLimitEvidence = {
  maxOutputBytes: number
  artifactBytes: number
  maxStdoutBytes: number
  stdout: StreamLimitEvidence
  maxStderrBytes: number
  stderr: StreamLimitEvidence
  enforcement: 'adapter' | 'provider' | 'both' | 'unsupported'
}
```

Rules:

- Evidence maxima MUST equal request limits exactly. A mismatch is `FAIL`.
- `enforcement: 'unsupported'` is `FAIL` for a requested output limit; an unenforced limit cannot
  produce PASS.
- `retainedBytes` MUST be ≤ its budget; `artifactBytes` MUST be ≤ `maxOutputBytes`; otherwise
  `FAIL`.
- `observedBytes` is the adapter's locally observed count and MUST be ≥ `retainedBytes`.
  `providerTotalBytes` is provider-declared and MUST be ≥ `observedBytes` when present.
- `completeness.kind='provider_reported'` requires a provider evidence reference; `complete` is
  valid only when the provider explicitly reports complete, or when `providerTotalBytes` equals
  `observedBytes` and that length is backed by provider evidence. Local `observedBytes ===
  retainedBytes` is NOT proof of completeness.
- `completeness.kind='adapter_enforced'` is valid only for `value:'truncated'` with
  `reason:'adapter_budget'` and the adapter's limit; it proves local truncation, not provider
  completeness.
- `completeness.kind='unknown'` covers missing provider length/statement or unverifiable
  completeness. It MUST NOT be reported as complete. Unknown completeness adds
  `fer.integrity.stream-completeness-unknown` and makes `output-limit/1` INCOMPLETE; it is never a
  silent complete result.
- Provider truncation requires provider evidence; adapter truncation uses `adapter_enforced`.
  `output-digest/1` is unaffected by stream completeness; it covers artifact bytes only.
- **Requested limits** are `request.limits`; **enforced mode** is `outputLimits.enforcement`;
  **observed bytes** are `observedBytes`/`completeness`. Evidence cannot redefine requested limits.
  `limits` are mandatory; only the two log budgets have defaults.
- `fer.check.output-limit/1` checks schema, maxima equality, enforcement, retained bounds,
  observed-byte consistency and completeness. Missing/malformed evidence is `FAIL`; known
  truncation is PASS + limitation; unknown completeness is INCOMPLETE + mandatory limitation.
  `PASS` does not imply complete logs.
- Stream completeness affects `output-limit/1` (completeness evidence and mandatory limitation). It
  does not change `output-digest/1`, which covers artifact bytes, not stdout/stderr. Unknown
  completeness is never reported as complete.
- Artifact verifier input:

```ts
type CollectedArtifact = ArtifactRef & { data: Uint8Array }
type VerificationArtifacts = CollectedArtifact[] | null

type VerificationInput = {
  request: ExecutionRequest
  receipt: ExecutionReceipt
  artifacts: VerificationArtifacts
  capabilities: ProviderCapabilities
}
```

- `capabilities` is a required verifier input. Its canonical digest MUST equal
  `receipt.capabilityDigest`; missing/mismatch → `fer.check.capabilities/1` FAIL.
- Artifact bytes are caller-supplied; they are checked for consistency with receipt metadata and
  recomputed digests. They are NOT authenticated to the provider. Matching bytes do not prove
  provider origin.
- `output-digest/1`: `null` → `NOT_EVALUATED`; `[]` with output/expected obligation → `INCOMPLETE`;
  partial set → `INCOMPLETE`; extra artifact → `FAIL`; full exact set with matching metadata and
  recomputed digests → `PASS`. If no output/expected obligation exists, `NOT_APPLICABLE`.
- Stream completeness is separate from artifact byte completeness.

## 10. Verification report, binding and verdicts (RV-02, RV-04)

```ts
type ExecutionVerdict = 'PASS' | 'FAIL' | 'INCOMPLETE'
type V02CleanupVerdict = 'confirmed' | 'unknown' | 'failed'
type LegacyCleanupVerdict = V02CleanupVerdict | 'not_attempted'
type CleanupVerdict = LegacyCleanupVerdict // legacy/serialization union only

type VerificationReport = {
  contractVersion: '0.2'
  ferVersion: FerVersion
  executionId: string
  requestDigest: Digest
  receiptDigest: Digest
  verdict: ExecutionVerdict       // execution evidence only
  cleanupVerdict: V02CleanupVerdict // independent cleanup dimension
  checks: VerificationCheck[]
  limitations: Limitation[]
}
```

Rules:

- `verdict` MUST be computed only from execution-scope checks. `cleanup/1` is cleanup-scope and
  does not change `verdict`.
- `cleanupVerdict` is computed from the bound receipt's `ReceiptCleanupResult` and cleanup policy.
  For a v0.2 report it is one of confirmed/unknown/failed; `not_attempted` is not a valid v0.2
  report state.
- `PASS` MUST NOT imply cleanup confirmation. If cleanup is unknown/failed, the report MUST carry
  `fer.integrity.cleanup-unconfirmed` or `fer.integrity.cleanup-failed`; a consumer requiring
  confirmed cleanup MUST check `cleanupVerdict === 'confirmed'`.
- Cleanup failures remain visible even when execution evidence passes.

| Bound receipt cleanup | v0.2 `cleanupVerdict` | Legacy `cleanupVerdict` | Mandatory report limitation |
| --- | --- | --- | --- |
| `confirmed` | `confirmed` | `confirmed` | none |
| `unknown` | `unknown` | `unknown` | `fer.integrity.cleanup-unconfirmed` |
| `failed` | `failed` | `failed` | `fer.integrity.cleanup-failed` |
| `not_attempted` | **invalid** | `not_attempted` only if the legacy source explicitly recorded it; otherwise `unknown` | legacy limitation |

- A v0.2 report MUST NOT describe `not_attempted` for a bound v0.2 receipt. A receipt cannot legally
  contain it; a report containing it is invalid and MUST be rejected.
- `cleanupVerdict` MUST equal the state mapped from the bound receipt's cleanup; a report that
  describes a different state (including a state the receipt cannot contain) is invalid.
- All three v0.2 cleanup states are compatible with an execution `PASS`; execution verdict and
  cleanup verdict are independent. Consumer admission policy MAY require
  `cleanupVerdict === 'confirmed'`.
- `cleanupVerdict` never changes `verdict`; `verdict` never changes `cleanupVerdict`.
- `not_attempted` is valid only for `NotCreatedOutcome`/`PreflightFailedOutcome`, not for a v0.2
  receipt or v0.2 report.
- `requestDigest` MUST equal the canonical intent digest of the request. `receiptDigest` MUST equal
  `sha256("fer.receipt.v0.2\n" + JCS(receipt))`.
- A consumer MUST recompute both digests and reject a report paired with a different request or
  receipt. Missing, malformed or mismatched digests → reject; no verdict transfer.
- Legacy report:

```ts
type LegacyVerificationReport = {
  contractVersion: '0.1'
  ferVersion: string
  legacy: true
  executionId: string
  requestDigest: Digest | null   // null when the v0.1 source has no request binding
  receiptDigest: Digest          // sha256("fer.receipt.v0.1\n" + JCS(v0.1 receipt))
  verdict: 'INCOMPLETE' | 'FAIL'
  cleanupVerdict: LegacyCleanupVerdict
  checks: VerificationCheck[]
  limitations: Limitation[]
}
```

A v0.1 report MUST NOT be `PASS`; `requestDigest: null` requires
`fer.integrity.legacy-no-request-binding`.

## 11. Required checks and predicates (RV-03, RV-09)

The check inventory is normative. Applicability and scope are derived from the request/receipt,
not supplied by the report producer. The report MUST contain exactly one check for every required
row; missing, duplicate, unknown, scope-mismatched or applicability-mismatched IDs are `FAIL`.
`NOT_APPLICABLE` is permitted only where the table says so.

```ts
type CheckId =
  | 'fer.check.contract/1'
  | 'fer.check.request-binding/1'
  | 'fer.check.task-binding/1'
  | 'fer.check.placement/1'
  | 'fer.check.input-digest/1'
  | 'fer.check.output-digest/1'
  | 'fer.check.output-limit/1'
  | 'fer.check.egress-policy/1'
  | 'fer.check.lifecycle/1'
  | 'fer.check.producer-claims/1'
  | 'fer.check.capabilities/1'
  | 'fer.check.cleanup/1'

type VerificationCheck = {
  id: CheckId
  scope: 'execution' | 'cleanup'
  outcome: 'PASS' | 'FAIL' | 'UNSUPPORTED' | 'NOT_EVALUATED' | 'NOT_APPLICABLE'
  detail?: string
}
```

| ID | Scope | Applicability | Required inputs | Predicate / failure semantics |
| --- | --- | --- | --- | --- |
| `contract/1` | execution | always | request, receipt, capability descriptor | Strict schemas and `contractVersion:'0.2'`; unknown fields/version mismatch → FAIL. |
| `request-binding/1` | execution | always | request, receipt | `receipt.requestDigest === computeRequestDigest(request)` and `receipt.policyVersion === request.policyVersion`; missing/mismatch → FAIL. |
| `task-binding/1` | execution | always | request, receipt | Exact `executionId`, `taskId`, `policyVersion`; `providerExecutionId` non-empty; `actualPlacement` complete; missing/mismatch → FAIL. |
| `placement/1` | execution | always | request, receipt | Provider in `request.placement.providers` when present; slug equality when specified; config digest equality when specified; missing actual placement → FAIL; absent actual config digest → limitation unless request requires it. |
| `input-digest/1` | execution | always | request, receipt | Exact key set of `inputDigests` equals request input IDs; each digest equals request digest; extra/missing/mismatch → FAIL. |
| `output-digest/1` | execution | outputs or `expectedOutput.paths` present | request, receipt, artifact bytes | `null` → NOT_EVALUATED; partial set → NOT_EVALUATED; extra → FAIL; exact set with metadata/digests recomputed → PASS; no output obligation → NOT_APPLICABLE; unresolved `expectedOutput.schema` → NOT_EVALUATED. |
| `output-limit/1` | execution | always | request, receipt | Evidence maxima equal request limits; enforcement not `unsupported`; retained/artifact bounds; observed/provider byte consistency; malformed/missing → FAIL; known truncation → PASS + limitation; unknown completeness → INCOMPLETE + mandatory limitation. |
| `egress-policy/1` | execution | always | request, receipt | Normalized policy equality; allowlist destinations compared as sets (sorted); mismatch → FAIL. |
| `lifecycle/1` | execution | always | request, receipt | `endedAt` required for terminal status; `createdAt <= startedAt <= endedAt` when present; `completed` requires `exitCode`; timestamps valid; mismatch/absence → FAIL. |
| `producer-claims/1` | execution | always | receipt | Exactly exit-code and egress-policy, unique; exit claim matches `exitCode` (`undefined` → NOT_EVALUATED claim); egress claim matches normalized policy; missing/duplicate/unknown/wrong → FAIL. |
| `capabilities/1` | execution | always | request, receipt, descriptor | `receipt.capabilityDigest` matches descriptor digest; for `deny_all`/allowlist, egress value must be `enforced` (reported_only → INCOMPLETE + limitation; unsupported → FAIL); TTL unsupported → FAIL; termination capability must support the claimed evidence. |
| `cleanup/1` | cleanup | always | receipt | Valid `ReceiptCleanupResult`; `not_attempted` in a receipt → FAIL; confirmed absence with `execution_lookup` subject in a receipt → FAIL (no fabricated provider resource); `PASS` iff confirmed, `INCOMPLETE` iff unknown, `FAIL` iff failed/invalid; `cleanupVerdict` derived; forbidden evidence → FAIL. |

Verdict rules:

- Execution `verdict` uses execution-scope checks only.
- Any required execution-scope `FAIL` → `verdict:'FAIL'`.
- Any execution-scope `UNSUPPORTED`/`NOT_EVALUATED` → `verdict:'INCOMPLETE'`.
- Execution `NOT_APPLICABLE` allowed only for `output-digest/1` with no output obligation; all
  other execution checks are always required and cannot be not-applicable.
- Missing/duplicate/unknown execution check IDs → `FAIL` (not PASS/INCOMPLETE).
- `cleanup/1` does not affect `verdict`; it produces `cleanupVerdict`. Invalid cleanup evidence →
  `cleanupVerdict:'failed'` and report limitation; unknown → `cleanupVerdict:'unknown'`. A receipt
  or v0.2 report containing `not_attempted` fails `cleanup/1` / report validation.
- `PASS` is attainable with no output bytes only when no output obligation exists; otherwise
  `output-digest/1` is `NOT_EVALUATED` and verdict `INCOMPLETE`.

### 11.1 Predicate details

- **contract/1**: parse request, receipt and capability descriptor with strict schemas; require
  `contractVersion:'0.2'`, `ferVersion` semver, non-empty IDs; any unknown field/version → FAIL.
- **request-binding/1**: parse request; compute `requestDigest` per §5; require exact equality with
  `receipt.requestDigest` and `receipt.policyVersion === request.policyVersion`; otherwise FAIL.
- **task-binding/1**: require exact `executionId`, `taskId`, `policyVersion`; `providerExecutionId`
  non-empty; `actualPlacement.provider`/`slug` non-empty; otherwise FAIL. `providerExecutionId`
  is not compared to request fields.
- **placement/1**: if `request.placement` absent or `providers` empty, accept any actual provider;
  if `providers` present, actual provider ∈ set; if `slug` present, exact equality; if
  `configurationDigest` present, exact equality and actual present; otherwise FAIL. If actual
  config digest absent and no request constraint, PASS + `fer.integrity.configuration-unbound`.
- **input-digest/1**: key set of `receipt.inputDigests` MUST equal request input ID set; each value
  MUST equal the request digest; any extra/missing/mismatch FAIL.
- **output-digest/1**: applicability is `expectedOutput.paths` non-empty OR `receipt.outputs`
  non-empty. With `artifacts:null` → NOT_EVALUATED. With `[]` and applicability → NOT_EVALUATED.
  With any artifact not in receipt → FAIL. With a receipt output not present → NOT_EVALUATED.
  With exact set: compare id/path/bytes/mediaType/digest and recompute SHA-256; any mismatch FAIL.
  If `expectedOutput.schema` is present and no registered schema validator is supplied →
  NOT_EVALUATED; a declared schema is not ignored. No obligation → NOT_APPLICABLE.
- **output-limit/1**: require evidence present and schema-valid; maxima equal request limits;
  `enforcement !== 'unsupported'`; `artifactBytes <= maxOutputBytes`; each retained ≤ its budget;
  `observedBytes >= retainedBytes` and provider total consistency; otherwise FAIL. Truncation/unknown completeness
  add limitations; complete requires evidence.
- **egress-policy/1**: normalize allowlist destinations as a set (sort); compare mode and set to
  request; any mismatch FAIL. `allow_all` equality is mode equality; `deny_all` equality is mode
  equality.
- **lifecycle/1**: require `endedAt` for terminal status; `createdAt <= startedAt <= endedAt` when
  timestamps present; `completed` requires `exitCode`; `startedAt`/`endedAt` ISO-8601 with offset;
  any violation FAIL. `status` is execution-only; cleanup is not read here.
- **producer-claims/1**: exactly two unique claims: exit-code and egress-policy. If `exitCode` is
  defined, exit claim PASS iff `exitCode===0`, else FAIL; if undefined, the required claim outcome
  MUST be `NOT_EVALUATED`; any other outcome FAIL. Egress claim PASS iff normalized egress equals
  request. Missing/duplicate/unknown/wrong FAIL.
- **capabilities/1**: `capabilityDigest` equals JCS digest of the supplied descriptor; missing/
  mismatch FAIL. For `deny_all`/`allowlist`, egress `enforced` required; `reported_only` →
  INCOMPLETE + limitation; `unsupported` → FAIL. `allow_all` may pass reported/unsupported with
  limitation. `ttl:'unsupported'` FAIL. `cleanup=confirmed` documented evidence requires a
  compatible termination value/assurance; known-ID confirmed evidence requires
  `providerResourceId.assurance >= documented` (declared-only → FAIL/unconfirmed); otherwise FAIL.
- **cleanup/1**: parse `ReceiptCleanupResult` and evidence schema; reject forbidden state/evidence;
  `PASS` iff confirmed, `INCOMPLETE` iff unknown, `FAIL` iff failed/invalid; `not_attempted` or a
  confirmed `execution_lookup` absence subject in a receipt FAIL. `cleanupVerdict` is derived from
  the same evidence; it does not change execution `verdict`.

### 11.2 Required positive/negative predicate vectors

For each check, conformance MUST include a positive fixture and at least one negative fixture
producing the specified outcome. The conformance inventory (see review package) includes T-03,
T-04, T-10, T-18, T-19 and the per-check matrix.

## 12. Lifecycle record, integrity and lease (RV-16)

```ts
type LifecycleRecord = {
  schemaVersion: '0.2'
  contractVersion: '0.2'
  executionId: string
  taskId: string
  phase: 'creating'|'created'|'running'|'completed'|'failed'|'cleanup_unknown'|'reconciled'
  cleanup: 'cleanup_pending'|'cleanup_not_attempted'|'cleanup_unknown'|'cleanup_failed'|'cleanup_confirmed'
  requestDigest: Digest
  intent: ExecutionIntent          // redacted; no secret values
  idempotencyKey: string
  createdAt: string
  updatedAt: string
  deadlineAt: string
  attempts: number
  providerExecutionId?: string
  lastError?: Limitation
  lastAttemptAt?: string
  leaseUntil?: string
}
```

Integrity procedure before any creating/idempotency recovery:

1. Validate record schema and `schemaVersion`/`contractVersion`.
2. Reconstruct canonical redacted `ExecutionIntent`.
3. Recompute `requestDigest`.
4. Compare with persisted `requestDigest`.
5. On any failure: record `intent_integrity_failure` (limitation), refuse creating recovery,
   keep cleanup unknown, and do not issue a provider create.

The digest is a **consistency** mechanism, not tamper evidence. It detects accidental or
partial modification and cross-record mismatch. It does NOT prevent an actor with write access
from rewriting intent and digest consistently. An unkeyed local digest MUST NOT be described as
tamper-evident. The local store is trusted only to the extent of its filesystem permissions or an
external anchor; neither is provided by v0.2.2.

Known-ID cleanup: if `providerExecutionId` is persisted, inspect/terminate by that ID may proceed
even when intent integrity fails or secrets are unavailable. The result follows §8 evidence rules.

| Integrity state | Creating/idempotency recovery | Known-ID inspect/terminate |
| --- | --- | --- |
| schema/version valid, digest matches, secrets resolve | allowed if all §7 gates hold | allowed |
| schema/version valid, digest mismatch | refused; `intent_integrity_failure`; cleanup unknown | allowed; no intent/secret use |
| schema/version invalid | refused; limitation; cleanup unknown | allowed if the persisted provider ID is readable independently |
| no known provider ID | no creating request without valid intent | not available |

A known-ID termination does not require the persisted intent to be trusted; it uses only the
provider ID and provider policy. If the record cannot be parsed enough to read the ID, no known-ID
path exists.

Lease:

- `leaseScope: 'single_process'`. The lock/map/lease are in-process only.
- The claim is persisted before recovery; concurrent in-process passes skip a live lease.
- Two processes can claim/race; no CAS/fencing; no cross-process guarantee.
- Deployment MUST run one reconciler or provide an external single-writer lock.
- Cross-process CAS/fencing is deferred and MUST NOT be claimed.

## 13. Ledger conflict semantics (RV-20)

```ts
type LedgerRecord = {
  ledgerVersion: '0.2'
  executionId: string
  recordedAt: string
  receiptDigest: Digest
  reportDigest: Digest
  recordDigest: Digest
  receipt: ExecutionReceipt
  report: VerificationReport
}

class LedgerConflictError extends Error {
  executionId: string
  existingRecordDigest: string
  incomingRecordDigest: string
  existingRecordRef: string
  incomingRecordRef: string
  conflictAt: string
}
```

- `receiptDigest = sha256("fer.receipt.v0.2\n" + JCS(receipt))`.
- `reportDigest = sha256("fer.report.v0.2\n" + JCS(report))`.
- `recordDigest = sha256("fer.ledger.v0.2\n" + JCS({receipt, report}))`.
- `recordDigest` excludes `recordedAt` and storage metadata; identical receipt/report content
  must produce the same digest regardless of JSON key order.
- Identical record content (same `recordDigest`) returns the existing record; no append.
- Different content for the same execution ID raises `LedgerConflictError`; the original record is
  preserved and the incoming record is not appended/overwritten.
- Ledger conflict does not mutate lifecycle, does not trigger reconciliation, and does not
  automatically mark execution failed/unknown. It is a ledger-level evidence conflict.
- Ledger scope is single-process only. Cross-process append conflict, distributed consensus and
  tamper evidence are not guaranteed and MUST NOT be claimed.

## 14. Limitations, errors and registry (RV-19)

One representation is normative:

```ts
type LimitationCode =
  | 'fer.trust.provider-claims-unverified'
  | 'fer.trust.isolation-not-verified'
  | 'fer.trust.egress-not-enforced'
  | 'fer.integrity.configuration-unbound'
  | 'fer.integrity.stream-completeness-unknown'
  | 'fer.integrity.cleanup-unconfirmed'
  | 'fer.integrity.cleanup-failed'
  | 'fer.integrity.outputs-not-supplied'
  | 'fer.integrity.outputs-incomplete'
  | 'fer.integrity.attestation-not-verified'
  | 'fer.integrity.legacy-no-request-binding'
  | 'fer.integrity.capability-descriptor-unbound'
  | 'fer.integrity.intent-integrity-failure'
  | 'fer.integrity.unknown-output-schema'

type Limitation = { code: LimitationCode; detail?: string }
```

Rules:

- Receipts and reports use `Limitation[]`; no parallel `string[]` limitation field.
- Codes are stable; implementations MUST NOT invent a different code for a listed condition.
- `detail` is optional unless a rule says otherwise; consumers MUST ignore unknown codes but
  SHOULD surface them.
- Mandatory limitations:
  - unknown cleanup → `fer.integrity.cleanup-unconfirmed`
  - failed cleanup → `fer.integrity.cleanup-failed`
  - unknown stream completeness → `fer.integrity.stream-completeness-unknown`
  - missing artifact bytes → `fer.integrity.outputs-not-supplied`
  - partial artifacts → `fer.integrity.outputs-incomplete`
  - absent config digest → `fer.integrity.configuration-unbound`
  - unverified attestation → `fer.integrity.attestation-not-verified`
  - legacy no request binding → `fer.integrity.legacy-no-request-binding`
  - unbound descriptor → `fer.integrity.capability-descriptor-unbound`
- A limitation never turns a FAIL into PASS; mandatory limitations may make a check
  INCOMPLETE, not silently successful.

Errors:

```ts
class ExecutionAlreadyExistsError extends Error { executionId: string; existingPhase: string; existingCleanup: string }
class PreflightValidationError extends Error { outcome: PreflightFailedOutcome }
```

## 15. Compatibility and migration

- v0.2.2 wire contract remains `contractVersion: '0.2'`; the document revision is not a wire field.
- v0.2.1 receipts lack `actualPlacement`, `requestDigest`, `capabilityDigest`, `outputLimits`
  completeness fields, report binding and cleanup verdict. They are not v0.2.2-conformant.
  A v0.2.2 verifier MUST reject them as `FAIL`/`INCOMPLETE`; it MUST NOT synthesize missing fields.
- v0.1 receipts use `contractVersion:'0.1'` and `LegacyVerificationReport`; they never become v0.2
  PASS. If the legacy `ferVersion` is absent, the legacy report carries `'0.1'` plus
  `fer.integrity.legacy-no-request-binding`; if present, it is carried verbatim.
- Migration without re-execution is not possible for missing provider/evidence fields. Re-run or
  retain as legacy; do not fabricate.
- Forward compatibility: unknown fields fail strict schemas; new contract versions require a new
  `contractVersion`/parser. No silent field promotion.

## 16. Conformance requirements

The normative conformance inventory is `docs/fer-v0.2.2-review-package.md` (T-01–T-22 plus
additional T-23–T-31). It is part of this contract by reference.

- Each test MUST define setup, fault, expected outcome, expected report/check result and invariant.
- v0.2.2 conformance requires T-01–T-31 to pass in at least two independent implementations using
  shared fixtures, plus the canonicalization vectors in §5.1.
- The current repository has no v0.2.2 implementation; baseline v0.1 tests are not evidence of
  v0.2.2 conformance. This document MUST NOT claim any test has been executed against v0.2.2.
- Interoperability requirement: two implementations processing identical fixtures MUST produce
  byte-identical canonical intent JSON/digests and identical per-check outcomes/verdicts.
- **FER contract conformance** is the T-01–T-31 matrix plus §5.1 vectors, run against the fake
  adapter/controlled fixtures. **Provider adapter conformance** is a separate claim: registered
  absence policies, capability descriptor, TTL/termination behavior and provider-specific tests.
  Passing one does not establish the other.
- A provider-specific policy test (for example T-12) is required for that provider's absence
  confirmation, but it is not a substitute for the contract-level matrix.

## 17. Residual risks and open questions

See `docs/fer-v0.2.2-review-package.md` for the full register. Contract-level residuals:

- Provider-specific absence policies/probe windows remain provider data; v0.2.2 defines the
  registration and conformance requirement, not universal values.
- Attestation/issuer trust remains external; FER does not establish issuer trust.
- Secret-ref syntax/authority remains external; FER binds reference identity, not resolved values.
- `configurationDigest` canonical format/authority remains external and optional.
- Cross-process CAS/fencing is deferred; single-process only.
- Provider isolation and egress enforcement are not independently attested.
- Provider TTL is a backstop.
- Local lifecycle/ledger stores are not cross-process safe or tamper-evident.

## 18. Decision traceability

This document encodes G-01–G-12 and RV-01–RV-20. The detailed decision-to-section-to-test mapping
is in `docs/fer-v0.2.2-review-package.md`; it is normative for traceability, not an implementation
claim.