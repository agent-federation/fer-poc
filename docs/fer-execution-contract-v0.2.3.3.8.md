# FER Execution Contract v0.2.3.3.8

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.

**Document revision:** v0.2.3.3.8 (Stage A trust-semantics correction: R7-01–R7-05).
**Wire contract version:** `contractVersion: '0.2'` (the document revision is not a wire field).
**Baseline:** `agent-federation/fer-poc` at `80fb38aeb727bc5ef74af831ddd7e32459f7fcf7` (v0.2.3.3.7); v0.2.3.3.7 and earlier documents remain unchanged.
**Scope:** normative contract text, schemas, predicates, canonicalization, conformance requirements.
**Targeted revision:** trust-semantics correction only — responseShapeDigest, registry-payload provenance construction, evidence/payload binding, assurance monotonicity and provider-response authenticity (R7-01–R7-05); v0.2.3.3.7 files are preserved. R7-06–R7-26 remain open and are listed in the review package.

This document addresses the R7-01–R7-05 trust-semantics findings at the contract level. It is documentation
only. It does not implement or validate v0.2.3.3.8, does not close audit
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
  of v0.2.3.3.8.

## 2. Version taxonomy

```ts
type ContractVersion = '0.1' | '0.2'
type FerVersion = string // semantic version: /^\d+\.\d+\.\d+$/
type DocumentRevision = '0.2.3.3.8' // not a wire field
```

Rules:

- `contractVersion` selects parsing/verification compatibility. v0.2.3.3.8 uses `'0.2'`.
- `ferVersion` identifies the producing implementation. In a v0.2 receipt/report it MUST match
  the semver pattern when present. `LegacyVerificationReport.ferVersion` is intentionally a free
  string carrying the v0.1 source value (or `'0.1'`); it is not a v0.2 implementation version and
  is exempt from the semver rule.
- The document revision (`v0.2.3.3.8`) MUST NOT be used as a wire contract version.
- v0.2 `ExecutionRequest` carries `contractVersion: '0.2'` and MUST NOT carry `requestDigest` or
  `ferVersion`.
- v0.2 receipts/reports carry `contractVersion: '0.2'` and `ferVersion`.
- v0.1 receipts/reports use the legacy path. The legacy report carries `contractVersion: '0.1'`,
  `ferVersion` (the carried legacy implementation version, or `'0.1'` if absent), and
  `legacy: true`.
- v0.1 receipts MUST NOT become v0.2 PASS reports. No adapter may synthesize a request digest,
  request binding, actual placement, cleanup evidence, or output evidence that the legacy record
  did not contain.

## 2.1 Evidence provenance, trust anchors and registry identity

Digest integrity is not authenticity. Every digest defined by this contract proves only that the
presented bytes are internally consistent. It MUST NOT be used as proof that a provider actually
emitted the statement.

```ts
type RegistryEntryType =
  | 'absence_policy' | 'response_shape' | 'schema_artifact'
  | 'conformance_evidence' | 'policy_status'
  | 'stream_evidence' | 'destruction_observation'

type RegistryRef = {
  registryId: string
  registryVersion: string
  entryType: RegistryEntryType
  entryId: string
  entryDigest: Digest
}

type EvidenceProvenance =
  | { kind: 'trusted_registry'; registryId: string; registryVersion: string; registryDigest: Digest; entryType: RegistryEntryType; entryId: string; entryDigest: Digest; trustAnchorRef: string }
  | { kind: 'external_verified'; policyRef: string; statementDigest: Digest; result: 'verified' }
  | { kind: 'unverified'; reason: 'self_asserted' | 'unavailable' | 'untrusted_registry' | 'rejected' | 'external_verification_deferred' }

type StreamEvidencePayload = Omit<ProviderStreamEvidence, 'provenance' | 'evidenceDigest'>
type DestructionObservationPayload = Omit<ProviderDestructionObservation, 'provenance'>
type SchemaArtifactPayload = Omit<SchemaArtifact, 'provenance'>
type ConformanceArtifactPayload = Omit<EvidenceArtifact, 'provenance'>
type ConformanceEvidencePayload = Omit<ConformanceEvidence, 'artifact'> & { artifact: ConformanceArtifactPayload }
type PolicyStatusPayload = Omit<PolicyStatus, 'artifact'> & { artifact: ConformanceArtifactPayload }

type RegistryEntry = {
  registryId: string
  registryVersion: string
  entryType: RegistryEntryType
  entryId: string
  payload: AbsencePolicy | ResponseShape | SchemaArtifactPayload |
           ConformanceEvidencePayload | PolicyStatusPayload |
           StreamEvidencePayload | DestructionObservationPayload
  entryDigest: Digest
}

type RegistrySnapshot = {
  registryId: string
  registryVersion: string
  entries: RegistryEntry[]     // canonically sorted; exact membership
  registryDigest: Digest
}

type ValidatorDescriptor = {
  validatorId: string
  validatorVersion: string
  validatorDigest: Digest
  schemaDigest: Digest
}

type ValidatorBinding = {
  descriptor: ValidatorDescriptor
  implementationRef: string          // deployment artifact reference
  implementationDigest: Digest       // executable artifact digest; MUST equal descriptor.validatorDigest
  validate: (value: unknown, signal: AbortSignal) => Promise<boolean>
}

type VerifierContext = {
  contextId: string
  trustAnchorRef: string
  registrySnapshots: RegistrySnapshot[]
  schemaValidators: Record<Digest, ValidatorBinding>
  verificationTime: string
  contextDigest: Digest
}
```

Rules:

- **Integrity** is the digest match over presented bytes. **Configuration trust** is the verifier
  using an expected `VerifierContext` anchored outside producer input. **Evidence provenance** is a
  validated relationship to a registry/provider statement. **Issuer trust** is external and outside
  FER. These properties MUST NOT be conflated.
- `VerificationInput` is producer-controlled verification data. `VerifierContext` is supplied by
  the verifier deployment, not by the producer. A producer-supplied `trustAnchorRef`,
  `registryDigest`, `registrySnapshot`, `VerifierContext` or equivalent is ordinary untrusted input
  and MUST NOT establish trusted configuration.
- `trusted_registry` is accepted only when all hold:
  - `VerifierContext.trustAnchorRef` equals the deployment-configured anchor;
  - the exact `(registryId, registryVersion)` snapshot exists in `VerifierContext`;
  - the snapshot `registryDigest` recomputes;
  - `entryType`/`entryId` resolve to exactly one entry;
  - `entryDigest` recomputes over the exact entry envelope;
  - the referenced trust anchor/registry is not producer-supplied.
  This is trust in local configuration, not provider authenticity. The provenance's
  `trustAnchorRef`/`registryDigest` are claims only; the verifier MUST compare them with
  `VerifierContext` and MUST NOT use the producer-supplied values as the anchor.
- **Constructed `trusted_registry` provenance (R7-02):** registry-resident payloads carry no
  `provenance` field and MUST NOT contain one; their `provenance` is not producer input. After
  validating the deployment anchor, snapshot identity/order/uniqueness, `registryDigest`,
  entry identity and `entryDigest` and validating the payload against its type in §2.2, the
  verifier MUST construct:
  `{ kind:'trusted_registry', registryId: snapshot.registryId, registryVersion:
  snapshot.registryVersion, registryDigest: snapshot.registryDigest, entryType: entry.entryType,
  entryId: entry.entryId, entryDigest: entry.entryDigest, trustAnchorRef:
  context.trustAnchorRef }`.
  That constructed object is the `trusted_registry` provenance for registry-resident payloads
  (`schema_artifact`, `conformance_evidence`, `policy_status`, `stream_evidence`,
  `destruction_observation`, and absence/response-shape references). Integrity (computed
  `artifactDigest`/payload consistency), registry membership (snapshot identity, canonical order,
  `entryDigest`/`registryDigest`) and evidence provenance (the constructed relationship to the
  deployment-configured trust anchor) are distinct checks and MUST NOT be conflated. None is a
  provider signature or proof that the provider emitted the statement. A producer-supplied
  provenance field inside `RegistryEntry.payload` is invalid under strict payload validation.
- **Evidence-to-payload binding (R7-03):** when an evidence object (`ProviderStreamEvidence`,
  `ProviderDestructionObservation`, or any evidence object citing `trusted_registry` provenance)
  cites a registry entry, the verifier MUST resolve the unique trusted payload and compare the
  evidence object to that payload. The comparison excludes only `provenance` and, for stream
  evidence, `evidenceDigest`; every remaining field MUST equal the resolved payload, with absent
  and explicit `null` optional `providerTotalBytes` normalized to `null`. The evidence object's
  explicit provenance, when present, MUST equal the constructed `trusted_registry` provenance
  above. Missing/multiple resolution, provenance mismatch or any content mismatch makes the
  evidence invalid: the affected check MUST be `FAIL` (stream completeness → `output-limit/1`;
  destruction observation → `cleanup/1` with `cleanupVerdict:'failed'`), with mandatory
  `fer.integrity.registry-payload-mismatch` (and `fer.integrity.cleanup-failed` for cleanup/1);
  it MUST NOT establish `complete`, `destroyed`, PASS or confirmed cleanup. The resolved trusted
  payload, not the producer-supplied evidence fields, is authoritative.
- `external_verified` is **DEFERRED** in v0.2.3.3.8. No external verifier is part of FER's trusted
  context; any `external_verified` provenance is treated as `unverified` /
  `external_verification_deferred`, yields INCOMPLETE, and MUST NOT establish complete/destroyed/
  conformance/policy-active. A future deployment-level extension MUST define the external verifier
  artifact, resolver, issuer/key trust and status; FER does not implement PKI or issuer trust.
- `unverified` evidence MAY be integrity-checked but MUST NOT establish `complete`, `destroyed`,
  conformance passed or policy active. It yields INCOMPLETE/unknown with a mandatory limitation.
- If `VerifierContext` is missing or invalid, verification is INCOMPLETE/FAIL; no fallback to
  producer-supplied trust context, latest registry or permissive mode.
- The verifier MUST use one immutable `VerifierContext` for the entire verification operation.
  Registry replacement/substitution mid-verification is FAIL; historical snapshots are exact and
  never fall back to latest. TypeScript `readonly`/interface declarations are not sufficient.
- `contextDigest = sha256("fer.verifier-context.v0.2.3.3.1\n" + JCS({
  contextId, trustAnchorRef, verificationTime,
  registrySnapshots: VerifierContext.registrySnapshots in required canonical order,
  schemaValidators: { [schemaDigest]: { descriptor: { validatorId, validatorVersion, validatorDigest, schemaDigest }, implementationRef, implementationDigest } }
}))`. The preimage uses the actual `VerifierContext.schemaValidators` field name. `validate` function
bodies are not serialized; their executable artifact digests, implementation references and schema
digests are bound.
- `VerifierContext.registrySnapshots` MUST be in canonical order sorted by `registryId` then
  `registryVersion` (code-point comparator); a non-canonical array is invalid. `schemaValidators`
  is an object keyed by schema digest; its preimage entries are serialized as the map above without
  `validate` and JCS orders object keys. A preimage using another key name (such as the retired
  `validatorBindings` name) or an unsorted `registrySnapshots` array is invalid.
- At verification start the verifier MUST make a private deep-frozen snapshot of `VerifierContext`
  (registry snapshots, nested entries/payloads, validator bindings, anchor, time), compute
  `contextDigest`, and use only that snapshot. It MUST re-check the digest before every snapshot/
  entry resolution.
- **Source-context mutation after snapshot creation:** changing the original deployment context
  (including its registry arrays/nested entries/validators/time) MUST NOT affect the current
  verification; the operation continues using its isolated snapshot. It is not a failure of the
  in-flight operation.
- **Snapshot mutation or integrity violation:** changing the private snapshot, any nested entry, a
  validator binding, or the time after snapshot creation is FAIL. A `contextDigest` mismatch at any
  recheck is FAIL; no trusted evidence is accepted. Implementations that keep references rather
  than an isolated copy are non-conformant.
- `schemaValidators` bindings MUST be deterministic and pure: same descriptor/schema/input yields the
  same result; no mutable external state, current time, locale, environment or randomness.
- `ValidatorDescriptor.validatorDigest` MUST identify the executable validator artifact, not merely a
  producer-supplied descriptor. `ValidatorBinding.implementationDigest` MUST equal it. The verifier
  deployment MUST resolve the executable artifact and validate this binding before creating the
  context; this is a deployment responsibility. FER requires that the selected implementation
  remains fixed for the operation and that replacing an implementation while retaining the same
  descriptor/digest is not accepted as equivalent. `Object.freeze()` is not executable-integrity or
  purity proof.
- Validator descriptor `schemaDigest` MUST equal the resolved schema artifact digest.
- `verificationTime` is fixed at snapshot creation; it cannot be changed by producer input or a
  registry entry.
- An evidence object whose only proof is a digest over its own fields is `unverified`.

| Context condition | Verification behavior |
| --- | --- |
| `VerifierContext` missing | INCOMPLETE; no PASS/confirmed |
| `trustAnchorRef` missing/mismatch | FAIL |
| registry snapshot missing | INCOMPLETE for affected evidence |
| registry digest mismatch | FAIL |
| source context mutated after snapshot | continue with isolated snapshot; no effect |
| snapshot/nested entry mutated | FAIL; contextDigest mismatch |
| validator implementation replaced after snapshot | FAIL; binding/digest mismatch |
| anchor/registry replaced mid-verification | FAIL; one immutable context only |
| historical snapshot unavailable | INCOMPLETE; latest fallback forbidden |
| producer supplies trust anchor/registry/context fields | ignore/reject; never override verifier context |
| duplicate/ambiguous registry entry | FAIL |
| non-canonical `entries` array order | FAIL (independent order validation; digest may still match) |

### 2.2 Registry entry identity and digest binding

`entryDigest = sha256("fer.registry-entry.v0.2.3.3\n" + JCS({
  registryId, registryVersion, entryType, entryId, payload }))`.

`registryDigest = sha256("fer.registry.v0.2.3.3\n" + JCS({
  registryId, registryVersion,
  entries: sorted(entries, by entryType then entryId).map(({entryType, entryId, entryDigest}) =>
    ({entryType, entryId, entryDigest}))
}))`.

Rules:

- Entry identity is `(registryId, registryVersion, entryType, entryId)`; it MUST resolve to exactly
  one entry. The same `entryId` under different entry types is distinct; a resolver that omits
  `entryType` is ambiguous and MUST fail.
- Duplicate identities, duplicate entry types/IDs, missing/extra/substituted entries, or a digest
  mismatch make the snapshot invalid.
- Entries are sorted by `entryType` (code-point) then `entryId` (code-point); object keys use JCS.
  The `entries` array in the snapshot MUST be in this canonical order. Conformance to this order is
  a mandatory independent validation step: the verifier MUST verify the array order before accepting
  the snapshot. A non-canonical array is invalid (FAIL) even when the recomputed `registryDigest`
  matches, because `registryDigest` intentionally commits to the sorted `(entryType, entryId,
  entryDigest)` set. The digest algorithm is unchanged; determinism comes from requiring this
  independent order check for every snapshot used by verification.
- The registry digest commits to the exact `(entryType, entryId, entryDigest)` set, not merely a
  subset. The registry payload cannot authenticate its own trust anchor.
- Historical snapshots are immutable and may coexist. Verification uses the exact referenced
  version/digest; missing historical snapshot → unknown/INCOMPLETE. Fallback to latest is forbidden.
- Type-specific payload validation validates `RegistryEntry.payload` against exactly one payload
  schema per `entryType` (the union declared in §2.1), not against the full evidence type:
  - `absence_policy` → `AbsencePolicy`
  - `response_shape` → `ResponseShape`
  - `schema_artifact` → `SchemaArtifactPayload` (`SchemaArtifact` without `provenance`)
  - `conformance_evidence` → `ConformanceEvidencePayload` (`ConformanceEvidence` with
    `ConformanceArtifactPayload` artifact, without `provenance`)
  - `policy_status` → `PolicyStatusPayload` (`PolicyStatus` with `ConformanceArtifactPayload`
    artifact, without `provenance`)
  - `stream_evidence` → `StreamEvidencePayload` (`ProviderStreamEvidence` without `provenance` and
    without `evidenceDigest`)
  - `destruction_observation` → `DestructionObservationPayload` (`ProviderDestructionObservation`
    without `provenance`)
- Provenance is validated separately from payload validation. A registry entry payload never carries
  or establishes `EvidenceProvenance`; a payload containing a provenance/evidenceDigest field fails
  strict payload validation. For a registry-resident payload the verifier constructs
  `trusted_registry` provenance from the validated snapshot/entry/trust anchor per §2.1; this is
  the only accepted provenance for that resolved payload. When an evidence object carries an
  explicit `provenance`, it MUST validate under §2.1 and, for `trusted_registry`, MUST equal the
  constructed provenance and the evidence content MUST equal the resolved payload per §2.1
  (R7-03). `provenance.entryType`, when present, MUST match the resolved entry's `entryType`.
  Integrity (payload/artifact digests), registry membership (`entryDigest`/`registryDigest`/
  snapshot identity) and evidence provenance (constructed trust relationship) are separate checks
  and none authenticates the provider.
- A digest match proves integrity only. A trusted registry proves the verifier used expected local
  configuration; it does not prove provider authenticity.

### 2.4 Trust-anchor semantics and limits

- `VerifierContext` originates from the verifier deployment/control plane. It is not a producer
  input and is not inferred from evidence.
- `trustAnchorRef` is an opaque deployment identifier. FER does not independently authenticate it,
  does not resolve a certificate chain, and does not establish issuer trust.
- `trusted_registry` proves only that the verifier used the expected local anchor/snapshot/entry; it
  does NOT prove provider authenticity, issuer identity or federation-level trust.
- Local deployment compromise, malicious verifier configuration or a compromised control plane is
  outside the guarantees of this revision. No federation-wide trust authority is introduced.
- `external_verified` remains deferred; no external verifier/issuer/key trust is assumed.
- FER does not add a new implementation dependency on a trust service; a deployment may supply a
  trusted local context, with the residual assumptions above.

### 2.5 Registry/context digest domain compatibility

- Registry entry and registry digest domain separators remain `fer.registry-entry.v0.2.3.3` and
  `fer.registry.v0.2.3.3`. This is intentional format compatibility with v0.2.3.3, not a migration:
  existing v0.2.3.3 registry snapshots do not need rehashing.
- `contextDigest` keeps `fer.verifier-context.v0.2.3.3.1` because the context binding was introduced
  in v0.2.3.3.1. v0.2.3.3.2 adds validator implementation digests/references to the context preimage,
  so a v0.2.3.3.1 context digest is invalid and MUST be recomputed; the domain name is unchanged for
  compatibility. v0.2.3.3.7 corrects the preimage key to `schemaValidators`, defines canonical
  `registrySnapshots` order, and excludes `validate`; any context digest computed with the retired
  `.6` `validatorBindings` key or unsorted snapshots is invalid and MUST be recomputed. The domain
  separator remains unchanged; registry entry/registry formats do not change.
- The two domains are independent: registry compatibility does not imply context authenticity;
  context binding does not authenticate the provider. No automatic rehash or silent domain change is
  permitted.

### 2.3 External verification extension point — DEFERRED

v0.2.3.3.8 does not accept `external_verified` for PASS/confirmed cleanup. No external verifier is
part of the trusted `VerifierContext`. The following types document the extension boundary for a
future deployment decision; they are not accepted evidence in this revision.

```ts
type ExternalVerificationResult = {
  resultId: string
  statementDigest: Digest
  subject: CleanupSubject
  evidenceType: 'stream_evidence' | 'destruction_observation' | 'absence_response'
  policyRef: string
  policyVersion: string
  result: 'verified' | 'rejected'
  issuerRef: string              // opaque; FER does not authenticate it
  verifiedAt: string
  validUntil: string
  status: 'active' | 'revoked'
  artifact: EvidenceArtifact     // exact verifier output; digest + provenance
}

interface ExternalVerifier {
  verify(statementDigest: Digest, policyRef: string, policyVersion: string): Promise<ExternalVerificationResult>
}
```

- An external verifier trust model, resolver, issuer-key trust and status source are outside FER and
  outside v0.2.3.3. No default external verifier is configured.
- Any `external_verified` provenance in v0.2.3.3.8 is converted to `unverified` with
  `external_verification_deferred`; it cannot establish complete/destroyed/conformance/policy-active.
- A future revision MUST define the trusted external verifier context, artifact resolution and
  status behavior before accepting this provenance kind.
- Producer-supplied `result:'verified'` (even with recomputed digests) is not external verification.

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
  contractVersion: '0.2'
  receipt: ExecutionReceipt
}

type NoResourceCleanup = TerminationResult & { cleanup: 'not_attempted' }
type UnknownCleanup = TerminationResult & { cleanup: 'unknown' }

type NotCreatedOutcome = {
  kind: 'not_created'
  contractVersion: '0.2'
  executionId: string
  taskId: string
  evidence: NotCreatedEvidence
  cleanup: NoResourceCleanup
  occurredAt: string
}

type AmbiguousOutcome = {
  kind: 'ambiguous'
  contractVersion: '0.2'
  executionId: string
  taskId: string
  executionState: 'unknown' | 'failed' | 'timed_out' | 'cancelled'
  evidence: AmbiguousEvidence
  cleanup: UnknownCleanup
  attemptConsumed: boolean
  occurredAt: string
}

type PreflightFailedOutcome = {
  kind: 'preflight_failed'
  contractVersion: '0.2'
  error: PreflightError
  cleanup: NoResourceCleanup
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
- Serialization: `contractVersion: '0.2'`; `kind` discriminates; no optional receipt fields may be
  used to encode non-created outcomes. `ExecutionReceipt` is never present for `not_created`,
  `ambiguous` or `preflight_failed`.

### 3.0.1 attemptConsumed invariants

| Outcome | `attemptConsumed` | Lifecycle/recovery effect |
| --- | --- | --- |
| `preflight_failed` | false | no record, no provider call, no recovery |
| `not_created` | false | no recovery; terminal `cleanup_not_attempted` |
| `ambiguous` | true by default; false only when it is known that no create POST was sent and no recovery claim was made | one lifecycle attempt if true; no task retry |
| `receipt` | not applicable | existing creation; cleanup reconciliation is separate |

If it is unknown whether a create POST was sent, `attemptConsumed` MUST be true (fail closed).
Only a positively established no-POST/no-claim case may set it false. A recovery claim increments
the lifecycle attempt before the provider operation; a crash after claim consumes it. Caller task
retries are outside FER and do not increment this counter.

## 3.1 ExecutionReceipt and supporting types

`ExecutionReceipt` exists only for a created provider resource. All fields are strict; unknown
fields fail validation. `providerExecutionId` and `actualPlacement` are non-empty when present.

```ts
type Digest = `sha256:${string}` // exactly 64 lowercase hex characters

type ArtifactRef = {
  id: string
  path: string
  digest: Digest
  bytes: number // non-negative integer; equals data.length when bytes are supplied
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

type ExpectedOutput = { paths?: string[]; schema?: Digest }

type ActualPlacement = {
  provider: string
  slug: string
  providerApiVersion: string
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

type ExitCodeClaim = {
  checkId: 'fer.claim.exit-code'
  outcome: 'PASS' | 'FAIL' | 'UNSUPPORTED' | 'NOT_EVALUATED'
  detail?: string
}

type EgressClaim = {
  checkId: 'fer.claim.egress-policy'
  outcome: 'PASS' | 'FAIL' | 'UNSUPPORTED' | 'NOT_EVALUATED'
  detail?: string
}

type ProducerClaims = {
  checkerId: string
  checkerVersion: string
  claims: [ExitCodeClaim, EgressClaim] // one each, no duplicate IDs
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

`capabilityDigest = sha256("fer.capabilities.v0.2\n" + JCS(NormalizedProviderCapabilities))`. Normalization (attestation validation/downgrade) happens before this digest; raw descriptor bytes are not hashed.

A receipt represents a created resource, so its `cleanup` MUST NOT be `not_attempted`.
`cleanup=not_attempted` is valid only for `not_created`/`preflight_failed` outcomes. A receipt
with `cleanup=not_attempted` fails `fer.check.cleanup/1`. `outputs` MAY be empty for a created
execution that failed/timed out/cancelled before collection; `outputLimits` evidence is still
mandatory and `output-digest/1` follows §11.3.

### 3.1.1 Canonical array ordering for receipt, report and ledger digests

JCS preserves array order, so every array that contributes to `receiptDigest`,
`reportDigest` or `recordDigest` has a normative canonical order. Before computing any of these
digests, implementations MUST normalize arrays recursively as follows and MUST produce the same
digest for any permutation of the same elements. Wire input order is not semantically significant;
validation rules (uniqueness, required membership, inventory) apply to the normalized content.

The comparator is the code-point comparator of §5 unless stated otherwise. Ties after the stated
key are broken by the UTF-8 byte order of each element's JCS serialization; duplicate elements are
preserved unless the schema forbids them. Arrays of unspecified element type (for example
`attempts`) use JCS byte order as the complete sort key.

| Array / map | Canonical ordering |
| --- | --- |
| `receipt.outputs` | by `id`, then `path`, then `digest` (code-point), then JCS tie-break |
| `receipt.limitations`, `report.limitations`, `TerminationResult.limitations` | by `code`, then `detail ?? ""` (code-point), then JCS tie-break |
| `report.checks` | by `id` (code-point), then JCS tie-break; one check per inventory row, duplicates invalid |
| `receipt.producerClaims.claims` | fixed tuple order `[fer.claim.exit-code, fer.claim.egress-policy]`; not sorted |
| `receipt.egress.allowlist.destinations` | sorted set of destination strings (code-point); duplicates rejected at ingress |
| `receipt.inputDigests` (object) | keys sorted by code point (also by JCS) |
| `receipt.attempts`, `AdapterStatus.attempts`, other receipt/report arrays | JCS byte order of each element |
| `ConfirmedEvidence.observed_absent_after_termination.observations` | by `observedAt`, then `responseDigest` (code-point), then JCS tie-break |
| `RecoverResult.multiple.executions`, `RecoveryOutcome.multiple.executions` | by `providerExecutionId`, then `executionId` (code-point), then JCS tie-break |
| `verificationInput.artifacts` (when non-null) | by `id`, then `path`, then `digest` (code-point), then JCS tie-break |
| `verificationInput.providerResponses` | by `operation`, then `providerApiVersion`, then numeric `status` ascending, then `bodyBase64` (code-point), then JCS tie-break |
| `verificationInput.providerBindings` | by `executionId`, then `provider`, then `providerExecutionId`, then `bindingDigest` (code-point), then JCS tie-break |
| `verificationInput.destructionObservations` | by `observationId`, then `executionId`, then `providerExecutionId`, then `observedAt` (code-point), then JCS tie-break |
| `verificationInput.streamEvidence` | by `evidenceId`, then `stream`, then `observedAt` (code-point), then JCS tie-break |

Rules:

- `providerResponses`, `providerBindings`, `destructionObservations` and `streamEvidence` are
  `VerificationInput` arrays, not receipt fields; they are ordered canonically for reproducible
  evidence resolution and for any digest or index derived from them. They do not enter
  `receiptDigest`/`reportDigest` directly.
- `recordDigest` uses the canonicalized receipt and report; `recordedAt` and storage metadata remain
  excluded. Two semantically equivalent records whose only difference is permutation of a canonical
  array MUST have the same `recordDigest` and MUST NOT raise `LedgerConflictError`.
- An implementation MUST NOT rely on wire order for digest equality, evidence selection or duplicate
  detection.
- Canonical array normalization does not legalize duplicate IDs/paths, duplicate checks, duplicate
  limitations or missing required checks; those are validated separately and fail as specified.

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
- `expectedOutput.schema`, when present, is a `Digest` (`sha256:` + 64 lowercase hex). It identifies
  a JSON Schema Draft 2020-12 artifact by content digest. It is not a validator identity and is not
  a provider signature.
- `environment` names match `^[A-Za-z_][A-Za-z0-9_]*$`; duplicate names fail by exact code-point
  equality (case-sensitive, no Unicode normalization); literal values are ≤ 8 KiB; secret references
  use the reference form, not values. A provider with a case-insensitive environment MUST be
  rejected or handled by an adapter conformance rule; the contract does not silently merge `PATH`
  and `Path`.
- Paths are byte/code-point exact after canonicalization; no Unicode normalization. A provider
  filesystem that normalizes NFC/NFD or case MUST reject colliding paths or document the adapter
  conformance test; the contract does not assume filesystem normalization.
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
    schema: Digest | null
  }
}

type EgressPolicyCanonical =
  | { mode: 'deny_all' }
  | { mode: 'allow_all' }
  | { mode: 'allowlist'; destinations: string[] } // sorted, set semantics
```

Normalization rules:

- Optional scalar fields (`cwd`, `image`, `schema`) normalize to `null`. Optional structured fields
  `placement` and `expectedOutput` are always present as canonical objects with `null`/empty
  members, never as absent or `null` objects. Optional arrays normalize to `[]`. Absent and explicit
  values MUST NOT produce different canonical intents. On the wire, optional fields are omitted,
  not `null`.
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

**Vector C (non-ASCII).** This vector distinguishes code-point array ordering from JCS object-key
ordering and catches UTF-16/code-point mistakes.

```json
{"command":"echo café","contractVersion":"0.2","cwd":null,"egress":{"destinations":["a.example","münich.example"],"mode":"allowlist"},"environment":[{"name":"MODE","source":"literal","value":"café"}],"executionId":"exec-c","expectedOutput":{"paths":["/tmp/fer/z.txt","/tmp/fer/é.txt"],"schema":null},"image":null,"inputs":[{"bytes":6,"digest":"sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03","id":"input:a","mediaType":"text/plain","path":"/tmp/fer/café.txt"}],"limits":{"commandTimeoutSeconds":1,"maxOutputBytes":1024,"maxStderrBytes":65536,"maxStdoutBytes":65536,"ttlSeconds":60},"placement":{"configurationDigest":null,"providers":[],"slug":null},"policyVersion":"fer-poc-0","taskId":"task-c"}
```

`requestDigest` = `sha256:9d5836f5b9e16cbfe7723ce76e2191016e966465f4e1369480fa325bad935296`.

Array order is code-point order (`z` before `é`; `a.example` before `münich.example`). Object key
order follows RFC 8785 JCS; these are separate comparators and MUST NOT be conflated.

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
  resourceIdReuse: Claim<'forbidden' | 'possible' | 'unknown'>
  isolation: Claim<'isolated' | 'shared' | 'unknown' | 'unsupported'>
  ttl: Claim<'provider_enforced' | 'fer_enforced' | 'both' | 'unsupported'>
}

type AdapterConfiguration = {
  provider: string
  slug: string
  providerApiVersion: string
  configurationDigest?: Digest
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
  | { kind: 'provider_confirmed_absent'; subject: CleanupSubject; registryRef: RegistryRef; policyRef: string; responseDigest: Digest; providerCode?: string }
  | { kind: 'documented_not_found'; subject: CleanupSubject; registryRef: RegistryRef; policyRef: string; responseDigest: Digest; providerCode?: string }
```

`assuranceAtLeast(actual, minimum)` is a total order predicate:

| actual \ minimum | declared | documented | tested_once | attested |
| --- | --- | --- | --- | --- |
| declared | true | false | false | false |
| documented | true | true | false | false |
| tested_once | true | true | true | false |
| attested | true | true | true | true |

`unsupported` is not an assurance and MUST NOT appear in that column. The assurance total order is
`declared < documented < tested_once < attested`.

A `validAttestation` is present only when `attestation` exists, `attestation.policyResult ===
'accepted'` under an external policy, `issuedAt <= verificationTime < validUntil`, and
`attestation.subject` matches the normalized descriptor's provider/slug/configuration digest.
Missing, expired, foreign-subject, rejected or unverified attestations are invalid
(`validAttestation = false`) and add `fer.integrity.attestation-not-verified`.

**Assurance normalization MUST NOT increase assurance (R7-04).** For every claim:
`normalizedAssurance = min(claim.assurance, validAttestation ? 'attested' : 'documented')` using
the total order above (where `min` is the lower assurance). In particular, a `declared` claim can
never become `documented`; a valid attestation cannot raise a lower claim; and a claim above
`documented` is capped at `documented` when its attestation is missing or invalid. Normalized
results:

| Claim assurance | Attestation state | `normalizedAssurance` | Mandatory limitation |
| --- | --- | --- | --- |
| `declared` / `documented` | missing | unchanged | none |
| `declared` / `documented` | invalid (expired/foreign/rejected/unverified) | unchanged | `fer.integrity.attestation-not-verified` |
| `declared` / `documented` | valid accepted | unchanged (never raised) | none |
| `tested_once` | valid accepted | `tested_once` | none |
| `tested_once` | missing or invalid | `documented` | `fer.integrity.attestation-not-verified` |
| `attested` | valid accepted | `attested` | none |
| `attested` | missing or invalid | `documented` | `fer.integrity.attestation-not-verified` |

The normalized claim used for `capabilityDigest` carries `assurance: normalizedAssurance`;
attestation metadata is retained only when valid and accepted, and invalid attestation metadata is
omitted so the digest is deterministic. Normalization occurs **before** `capabilityDigest`: the
digest is over the normalized descriptor, not the raw descriptor. FER does not establish issuer
trust. A `declared` claim remains below the `documented` threshold for known-ID confirmed cleanup
even when an invalid attestation is attached.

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
  | { kind: 'multiple'; executions: AdapterExecution[]; basis: RecoverBasis; subject: CleanupSubject; observedAt: string }
  | { kind: 'unsupported'; basis?: RecoverBasis; reason: string }

type RecoveryCleanupResult = TerminationResult & {
  cleanup: 'confirmed' | 'unknown' | 'failed'
}

type RecoveryOutcome =
  | { kind: 'found'; execution: AdapterExecution; cleanup: RecoveryCleanupResult }
  | { kind: 'absent'; subject: CleanupSubject; cleanup: RecoveryCleanupResult }
  | { kind: 'ambiguous'; subject: CleanupSubject; cleanup: RecoveryCleanupResult }
  | { kind: 'multiple'; subject: CleanupSubject; executions: AdapterExecution[]; cleanup: RecoveryCleanupResult }
  | { kind: 'unsupported'; cleanup: RecoveryCleanupResult }
```

`found` includes failed/creating/destroyed resources. `RecoveryOutcome.absent` is the only place a
lookup-based absence may be represented without a `providerExecutionId`; it uses
`subject.kind='execution_lookup'` and `subject.executionId`. It is not a receipt and MUST NOT be
converted into an `ExecutionReceipt`.

`absent` maps to termination evidence as follows:

- `RecoverResult.absent.subject` MUST equal `evidence.subject`; a mismatch is invalid.
- `provider_confirmed_absent` maps to `ConfirmedEvidence.provider_confirmed_absent` with the same
  `subject`, `registryRef`, `policyRef` and `responseDigest`; `registryRef` MUST resolve to an
  `absence_policy` entry in the verifier context.
- `documented_not_found` maps to `ConfirmedEvidence.documented_absent` only when the registered
  policy, subject kind/operation, response digest and conformance evidence match; otherwise to
  `UnknownEvidence.insufficient_absence`.
- A generic not-found, unregistered policy or subject mismatch is never confirmed; it maps to
  `RecoverResult.ambiguous`/`RecoveryOutcome.ambiguous` with cleanup unknown.
- `unsupported` is never `absent` evidence.
- R7-05 provider-response authenticity (§8.1) applies to recovery `absent` paths too: caller-supplied
  `providerResponses` cannot confirm absence, so recovery cleanup remains `unknown` with
  `fer.trust.provider-response-unauthenticated` and `fer.integrity.cleanup-unconfirmed` unless
  separate authenticated evidence is defined.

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

type ProviderDestructionObservation = {
  observationId: string
  executionId: string
  providerExecutionId: string
  bindingDigest: Digest
  providerApiVersion: string
  state: 'destroyed'
  observedAt: string
  responseDigest: Digest
  provenance: EvidenceProvenance
}

type TerminateResult = TerminationResult & {
  cleanup: 'confirmed' | 'unknown' | 'failed'
}

type InspectResult =
  | { kind: 'found'; execution: AdapterExecution; identity: ProviderResourceIdentity; state: 'creating'|'running'|'failed'|'destroyed'|'paused'; observedAt: string }
  | { kind: 'not_found'; evidence: AbsentEvidence | UnknownEvidence; observedAt: string }
  | { kind: 'ambiguous'; evidence: UnknownEvidence; observedAt: string }
  | { kind: 'unsupported'; reason: string }
  | { kind: 'error'; error: OperationError }

interface RecoveryOperations {
  inspect(providerExecutionId: string, signal: AbortSignal): Promise<InspectResult>
  terminate(providerExecutionId: string, signal: AbortSignal): Promise<TerminateResult>
  lookupByExecutionId(executionId: string, signal: AbortSignal): Promise<RecoverResult>
}
```

Provider/resource binding and idempotency:

```ts
type ProviderResourceIdentity = {
  providerExecutionId: string
  executionIdTag?: string
  createdAt: string
  generation?: string
}

type ProviderResourceBinding = {
  executionId: string
  provider: string
  slug: string
  providerApiVersion: string
  providerExecutionId: string
  resourceGeneration: string | null
  executionIdTag: string | null
  firstSeenAt: string
  evidenceRef: string
  bindingDigest: Digest
}

type IdempotencyKeyBinding = {
  key: string
  executionId: string
  requestDigest: Digest
  provider: string
  providerApiVersion: string
  firstSeenAt: string
  lifetimeEndsAt: string
}
```

`bindingDigest = sha256("fer.provider-binding.v0.2\n" + JCS({ executionId, provider, slug,
providerApiVersion, providerExecutionId, resourceGeneration, executionIdTag, firstSeenAt,
evidenceRef }))`.

Binding rules:

- A `found` result MUST persist `providerExecutionId` and a `ProviderResourceBinding` before any
  inspect/terminate call and before the next reconciliation pass. If persistence fails, do not
  terminate; cleanup remains unknown and a `fer.integrity.binding-not-persisted` limitation is
  recorded.
- The binding is immutable for the execution. A later lifecycle update may not change its ID,
  generation/tag, provider, slug, API version or digest. A mismatch is an ownership failure.
- `ProviderCapabilities.technical.resourceIdReuse` states `forbidden|possible|unknown`. If
  `possible` or `unknown`, `resourceGeneration`/`executionIdTag` MUST be non-null where the provider
  supplies them; before destructive operation, inspect must return the same generation/tag as the
  binding. If the provider does not supply a generation and reuse is possible/unknown, no
  destructive operation may be confirmed; cleanup remains unknown.
- Known-ID inspect/terminate is allowed only when the persisted binding validates: executionId,
  provider, slug, providerApiVersion, providerExecutionId, resourceGeneration/executionIdTag,
  firstSeenAt, evidenceRef and `bindingDigest`. A non-empty provider ID alone is never ownership.
- If `resourceIdReuse` is `possible`/`unknown`, inspect MUST return the same resource generation/
  execution tag as the binding before terminate. `InspectResult.found.identity` supplies this
  evidence; missing/mismatched generation cannot authorize destructive operation; cleanup remains
  unknown with `fer.integrity.ownership-unverified`.
- If intent integrity fails but the binding validates, known-ID cleanup may proceed. If the binding
  is missing/invalid, do not terminate; cleanup unknown with `fer.integrity.ownership-unverified`.
- The binding is a local consistency binding, not cryptographic ownership. The trust boundary
  remains local filesystem permissions/external anchor.
- **Best-effort generation check (V6-11 accepted residual):** the pre-terminate generation/tag check
  is best-effort and is not an atomic fence. If the provider supports an atomic
  terminate-if-generation/if-tag operation, the adapter SHOULD use it where available; otherwise a
  provider ID reuse between `inspect` and `terminate` is a bounded TOCTOU window that FER cannot
  rule out. Implementations MUST NOT claim atomic fencing or ownership proof; a confirmed teardown
  still requires post-termination destruction/absence evidence bound to the same
  `ProviderResourceBinding` and generation/tag where applicable. This residual is recorded in §17
  and the review package.

Idempotency-key rules:

- A key is scoped to one `executionId`, one `requestDigest`, one provider and one provider API
  version. It is immutable for the execution; rotation requires a new execution, not a reused key.
- `IdempotencyKeyBinding.lifetimeEndsAt` MUST cover the reconciliation deadline. If the provider
  key may expire or be reassigned, no potentially creating recovery may be issued after that
  point.
- When a key resolves:
  - expected resource: compare `ProviderResourceIdentity.executionIdTag`/generation/metadata where
    available; if consistent, persist binding and proceed; otherwise ambiguous, no terminate.
  - different resource: `RecoveryOutcome.ambiguous`, no termination/confirmation, cleanup unknown.
  - multiple resources: `RecoveryOutcome.multiple` (or ambiguous with all IDs), no termination of
    one, cleanup unknown; do not choose silently.
  - no resource: absent only under a registered policy; otherwise unknown; no new creating request.
  - ambiguous result: unknown; no creating call.
- A key resolving to an unexpected resource MUST NOT authorize termination. It is an ownership
  failure, not cleanup evidence.

Crash boundaries (single-process scope only):

| Crash point | Required restart behavior |
| --- | --- |
| Before lookup | No ID; retry only through a satisfied safe gate; no unconditional create |
| After lookup/found, before binding persistence | No terminate; next pass may lookup again; if key expired, unknown |
| After binding persistence, before inspect | Known-ID inspect/terminate using validated binding |
| After inspect, before terminate | Known-ID terminate; retain ID on failure |
| After terminate request, before result persistence | Known-ID retry; no confirmed claim until evidence persisted |

No crash boundary authorizes a second creating request. A key expiry/rotation does not remove the
known-ID cleanup path.

Operation rules:

- `inspect`/`terminate`: known-ID path only; MUST NOT create. `inspect` returns found/not-found/
  unsupported/error; `terminate` returns `TerminationResult` with cleanup confirmed/unknown/failed
  (not `not_attempted`). `InspectResult.found` with state `destroyed` maps to
  `provider_confirmed_destruction` using the valid `ProviderResourceBinding`, provider API version
  and response digest; other found states map to `RecoveryOutcome.found` and require termination.
  `InspectResult.not_found` maps to absence evidence subject `provider_resource` only under a
  matching `inspect` policy, otherwise to `ambiguous`/`insufficient_absence`; `unsupported`/`error`
  map to unknown.
- `lookupByExecutionId`: lookup path only; MUST NOT create. It returns found/absent/ambiguous/
  multiple/unsupported; `absent`/`ambiguous`/`multiple` carry `subject.kind='execution_lookup'`.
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
- `RecoveryOutcome.absent.subject` MUST equal `cleanup.evidence.subject`; `ambiguous`/`multiple`
  subjects MUST equal any subject in their evidence. A mismatch is invalid.
- `RecoveryOutcome.multiple` MUST carry cleanup unknown and all discovered IDs; no single resource
  may be terminated or confirmed from a multiple result.

A declared-only idempotency (`assurance: 'declared'`) MUST NOT authorize a creating recovery.
Recovery attempt consumption is one lifecycle claim per pass; a crash after claim consumes the
attempt; `maxAttempts`/deadline bound retries. No task retry.

## 7.1 Execution deadline and budget separation (G-04, RV-14)

```ts
interface LifecycleStore {
  begin(request: ExecutionRequest, deadlineMs?: number): Promise<LifecycleRecord>
  update(executionId: string, patch: Record<string, unknown>, expectedRecordVersion: number): Promise<LifecycleRecord>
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
  `executionDeadlineAt = acceptedAt + executionDeadlineMs`. The lifecycle record separately stores
  `reconciliationDeadlineAt`; `deadlineAt` is not a normative field.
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
  | { kind:'provider_confirmed_destruction'; providerExecutionId:string; bindingDigest:Digest; providerApiVersion:string; destructionObservationId:string; destructionObservationDigest:Digest; observedAt:string }
  | { kind:'provider_confirmed_absent'; subject:CleanupSubject; registryRef:RegistryRef; policyRef:string; policyDigest:Digest; providerApiVersion:string; responseDigest:Digest; observedAt:string }
  | { kind:'documented_synchronous_deletion'; providerExecutionId:string; registryRef:RegistryRef; policyRef:string; policyDigest:Digest; providerApiVersion:string; responseDigest:Digest; observedAt:string }
  | { kind:'documented_absent'; subject:CleanupSubject; registryRef:RegistryRef; policyRef:string; policyDigest:Digest; providerApiVersion:string; responseDigest:Digest; observedAt:string }
  | { kind:'observed_absent_after_termination'; providerExecutionId:string; registryRef:RegistryRef; policyRef:string; policyDigest:Digest; providerApiVersion:string; observations:AbsenceObservation[] }

type AbsenceObservation = {
  observedAt: string
  responseDigest: Digest
}

type UnknownEvidence =
  | { kind:'ambiguous_404'; subject:CleanupSubject; observedAt:string; operation:'delete'|'lookup'|'inspect'; detail:string }
  | { kind:'insufficient_absence'; subject:CleanupSubject; observedAt:string; detail:string }
  | { kind:'teardown_unknown'; providerExecutionId?:string; observedAt:string; detail:string }
  | { kind:'ownership_unverified'; subject:CleanupSubject; observedAt:string; detail:string }

type FailedEvidence = { kind:'teardown_failed'; providerExecutionId:string; observedAt:string; detail:string }
type NotAttemptedEvidence =
  | { kind:'preflight_validation'; detail:string }
  | { kind:'not_created'; reason:'adapter_confirmed_no_resource'|'provider_rejected_before_resource'; policyRef?:string }
```

### 8.1 Absence policy registry and response verification

`AbsencePolicy` is supplied to the verifier as immutable, versioned content. A `policyRef` string
alone is never proof of registration.

```ts
type EvidenceArtifact = {
  artifactId: string
  bytesBase64: string
  artifactDigest: Digest
  provenance: EvidenceProvenance
}

type SchemaArtifact = EvidenceArtifact & {
  provider: string
  providerApiVersion: string
  mediaType: string
}

type ConformanceArtifact = {
  result: 'passed' | 'failed'
  policyId: string
  policyVersion: string
  policyDigest: Digest
  provider: string
  providerApiVersion: string
  operation: 'delete' | 'lookup' | 'inspect'
  responseShapeId: string
  validUntil: string
}

type PolicyStatusArtifact = {
  policyId: string
  policyVersion: string
  policyDigest: Digest
  status: 'active' | 'revoked'
  effectiveAt: string
}

type ResponseShape = {
  shapeId: string
  shapeVersion: string
  provider: string
  providerApiVersion: string
  operation: 'delete' | 'lookup' | 'inspect'
  mediaType: string
  validator: 'json_schema' | 'exact_bytes' | 'status_only'
  schemaArtifactId: string
  schemaArtifactDigest: Digest
}

type ConformanceEvidence = {
  conformanceId: string
  policyId: string
  policyVersion: string
  policyDigest: Digest
  provider: string
  providerApiVersion: string
  operation: 'delete' | 'lookup' | 'inspect'
  responseShapeId: string
  result: 'passed' | 'failed'
  artifact: EvidenceArtifact       // bytes MUST parse as ConformanceArtifact
  validUntil: string
}

type PolicyStatus = {
  policyId: string
  policyVersion: string
  policyDigest: Digest
  status: 'active' | 'revoked'
  effectiveAt: string
  artifact: EvidenceArtifact       // bytes MUST parse as PolicyStatusArtifact
}

type AbsencePolicy = {
  policyId: string
  policyVersion: string
  provider: string
  providerApiVersion: string
  operation: 'delete' | 'lookup' | 'inspect'
  subjectKind: 'provider_resource' | 'execution_lookup'
  acceptedHttpStatus: number[]
  responseShapeId: string
  responseShapeDigest: Digest
  conformanceId: string
  assurance: 'documented' | 'tested_once' | 'attested'
  validFrom: string
  validUntil: string
  visibility: {
    minProbes: number          // >= 2 for lookup/observed absence
    consistencyWindowMs: number // > 0
  }
}

type AbsencePolicyDigestInput = AbsencePolicy
```

- `policyDigest = sha256("fer.absence-policy.v0.2.3.3\n" + JCS(AbsencePolicyDigestInput))`.
- `artifactDigest = sha256("fer.evidence-artifact.v0.2\n" + JCS({artifactId, bytesBase64}))` for
  schema/conformance/status artifacts. `schemaArtifactDigest` MUST equal the schema artifact's
  `artifactDigest`. The digest is integrity only. Registry-resident artifact payloads carry no
  `provenance` field; the verifier validates their integrity and registry membership under §2.2
  and constructs `trusted_registry` provenance from the validated snapshot/entry/trust anchor per
  §2.1 (R7-02). A digest alone is neither provenance nor provider authenticity.
- `responseShapeDigest = sha256("fer.response-shape.v0.2\n" + JCS(ResponseShape))` where
  `ResponseShape` is the exact resolved `response_shape` payload object (the fields of the type
  above, not the registry entry envelope and not the schema artifact). The verifier resolves
  `responseShapeId` to exactly one `response_shape` entry in the trusted snapshot whose `entryId`
  equals `responseShapeId` and whose payload `shapeId` equals that value, validates its integrity,
  membership and constructed provenance, and recomputes `responseShapeDigest` over that payload.
  It MUST equal `AbsencePolicy.responseShapeDigest`. Missing/ambiguous resolution or mismatch MUST
  NOT confirm absence: cleanup remains `unknown` (`cleanup/1` INCOMPLETE, `cleanupVerdict:'unknown'`)
  with `fer.integrity.response-shape-digest-mismatch` for a digest mismatch (or
  `fer.integrity.policy-unavailable` for missing/ambiguous resolution), plus
  `fer.integrity.cleanup-unconfirmed`. The digest vector is in the review package §2.3.
- The registry is part of `VerifierContext.registrySnapshots`; it is not a producer input. The
  verifier MUST resolve exactly one `absence_policy` entry by
  `(registryId, registryVersion, entryType, entryId)` and verify its `entryDigest`/registry
  membership under §2.2. `policyRef` MUST encode registryId/version/entryId (for example
  `registryId@version#entryId`); multiple historical snapshots/versions MAY coexist and are
  distinct keys. Evidence `registryRef.entryType` MUST be `absence_policy`; the verifier resolves
  the entry, recomputes `policyDigest` from its payload and compares it with evidence `policyDigest`.
  `registryRef.entryDigest` is the separate registry-envelope digest and MUST NOT be equated with
  `policyDigest`.
- The verifier MUST resolve `responseShapeId` to exactly one `ResponseShape`, verify
  `responseShapeDigest` per the digest rule above/`schemaArtifactDigest`, resolve the exact
  `SchemaArtifact` payload from the trusted snapshot, validate its integrity, membership and
  constructed `trusted_registry` provenance per §2.1/§2.2 (no provenance field is required in the
  payload), and execute the declared validator: `json_schema` (validate parsed body), `exact_bytes`
  (byte equality against the resolved schema artifact bytes), or `status_only` (status only, which
  cannot alone confirm absence). The validator implementation is trusted verifier configuration
  keyed by schema digest; the `ValidatorDescriptor.schemaDigest` MUST equal the schema artifact
  digest, the descriptor MUST be included in `contextDigest`, and a producer-supplied validator is
  not accepted.
- `conformanceId` MUST resolve to exactly one `ConformanceEvidence` entry with `result:'passed'`,
  matching policyId/version/digest/provider/API/operation/shape, `validUntil` after `observedAt`;
  its nested `artifact` digest MUST recompute, its bytes MUST parse as `ConformanceArtifact`, the
  parsed result/policy/shape MUST match, and its integrity/membership plus constructed
  `trusted_registry` provenance MUST validate under §2.1/§2.2. A string reference or self-declared
  `result` alone is not conformance.
- Revocation is verified from `PolicyStatus` by `(policyId, policyVersion, policyDigest)` at
  `observedAt`: `active` or a revoked record whose `effectiveAt` is after `observedAt` is acceptable;
  a revoked record effective before `observedAt`, missing status, mismatched digest, or invalid
  `status.artifact` integrity/membership/constructed `trusted_registry` provenance makes the result
  unknown. The status artifact digest MUST recompute, its bytes MUST parse as
  `PolicyStatusArtifact`, and parsed policy/status/effectiveAt MUST match; self-declared
  `status:'active'` is not revocation proof.
- Registration/trust boundary: the registry snapshot is supplied by the verifier deployment in
  `VerifierContext`, never by the producer. It is accepted only when the context anchor matches and
  the exact snapshot/entry digest/membership validates under §2.1/§2.2. If the context is missing
  or untrusted, registry provenance is unverified and no confirmed result is possible. `policyRef`
  and a digest alone are not registration proof.
- Policy binding: `provider`, `providerApiVersion`, `operation`, `subjectKind`,
  `acceptedHttpStatus`, `responseShapeId`/digest, `conformanceId`, `assurance`, visibility and
  validity MUST match the evidence and actual provider/API version.
- `responseDigest = sha256("fer.absence-response.v0.2\n" +
  JCS({ operation, providerApiVersion, status, bodyBase64 }))`, where `bodyBase64` is the exact
  response body bytes, `status` is the HTTP status, and `operation` is the policy operation. No
  headers or timestamps are in the digest. The verifier MUST recompute it from response bytes
  available in verification input; if unavailable, unknown.
- **Provider-response authenticity (R7-05):** `providerResponses` are caller/producer-supplied,
  unauthenticated bytes. Recomputing `responseDigest` proves only internal byte consistency, not
  that the provider emitted the response; a digest is not provenance (§2.1). v0.2.3.3.8 defines no
  provider-response authentication mechanism (external verification remains deferred). Therefore
  `providerResponses` MUST NOT by themselves establish `provider_confirmed_absent`,
  `documented_synchronous_deletion`, `documented_absent` or `documented_not_found` as confirmed
  cleanup. Any cleanup confirmation whose response bytes come solely from `providerResponses` MUST
  be reported as `cleanup/1` INCOMPLETE and `cleanupVerdict:'unknown'`, with mandatory
  `fer.trust.provider-response-unauthenticated` and `fer.integrity.cleanup-unconfirmed`
  limitations; it MUST NOT be `confirmed` or `PASS`. The type name `provider_confirmed_absent`
  does not assert provider authenticity; without separate authenticated evidence it maps to
  unknown. A future authenticated provider-response evidence mechanism requires its own trust
  model and is not defined here.
- `observedAt` MUST be in `[validFrom, validUntil)` and before any `PolicyStatus` revocation effective at or before `observedAt`; if revoked, status evidence decides. A historical
  confirmation is verified against the exact `policyDigest`, not the current registry document; a
  changed or removed policy cannot retroactively confirm or refute history. If the exact historical
  policy is unavailable, the result is unknown.
- Lookup/observed absence requires `visibility.minProbes >= 2` and
  `visibility.consistencyWindowMs > 0`; the observations MUST have at least minProbes entries,
  ordered timestamps, `lastObservedAt - firstObservedAt >= consistencyWindowMs`, same
  provider/API/operation/policy and all accepted response shapes/statuses. Conflicting observations
  are unknown.
- A single generic 404, stale route, authorization-masked response or timeout MUST remain
  `ambiguous_404`/unknown. A DELETE 404, inspect not-found and lookup 404 are distinct operations;
  a policy for one MUST NOT authorize another. `lookup` produces `execution_lookup` subject;
  `delete`/`inspect` produce `provider_resource`.
- Propositions remain distinct: `execution_lookup` absence means no resource associated with the
  lookup key; `provider_resource` absence means the named provider resource is absent;
  `provider_confirmed_destruction` means a previously known resource was destroyed. None implies
  another.
- `documented_synchronous_deletion`/`documented_absent` require registered policy + conformance
  test; attestation is optional, not required. They remain subject to R7-05 provider-response
  authenticity when response bytes are caller-supplied; confirmed cleanup is then unavailable.
- `destructionObservationDigest = sha256("fer.destruction-observation.v0.2\n" + JCS({
  observationId, executionId, providerExecutionId, bindingDigest, providerApiVersion, state,
  observedAt, responseDigest }))`. The digest is integrity only; `provenance` is separate and MUST
  be validated under §2.1. A `ProviderDestructionObservation` evidence object citing
  `trusted_registry` MUST equal the resolved `DestructionObservationPayload` after removing only
  `provenance`, and its provenance MUST equal the constructed `trusted_registry` provenance per
  §2.1 (R7-03). Any mismatch makes `cleanup/1` FAIL (`cleanupVerdict:'failed'`) with mandatory
  `fer.integrity.registry-payload-mismatch` and `fer.integrity.cleanup-failed`; it MUST NOT establish
  `provider_confirmed_destruction`.
- `provider_confirmed_destruction` requires a known provider resource, valid `providerResourceBinding`,
  a matching `ProviderDestructionObservation` (state `destroyed`, observation ID/digest, response
  digest, API version) bound to the resolved trusted payload per §2.1, and no absence policy. A bare
  `AdapterStatus.completed` or an unbound inspect state is not destruction evidence.
- `cleanup/1` MUST validate the policy registry lookup, policy digest, subject/operation/provider/
  API version, response digest, observations, validity and assurance. Presence of a `policyRef`
  string alone is not sufficient.

A receipt's confirmed absence MUST use `provider_resource` subject; `execution_lookup` is valid only
in `RecoveryOutcome.absent`/`ambiguous` and MUST NOT be copied into a receipt. `RecoveryOutcome.absent`
is "not associated", not destruction; cleanup may be confirmed only under a lookup policy with
visibility evidence, otherwise unknown.

`cleanup=not_attempted` is valid only for `not_created`/`preflight_failed` outcomes; a receipt or
recovery of a found/absent resource MUST NOT use it. `cleanup_pending` is the initial lifecycle state;
`pending()` selects pending/unknown/failed only.

`CLEANUP_TIMEOUT_MS = 30_000` is normative. Every teardown attempt, including normal-path teardown,
gets an independent timeout and MUST NOT be shortened by the execution deadline or caller abort.
Timeout yields unknown/failed, never confirmed.

Runtime `TerminationResultSchema` MUST reject every forbidden cleanup/evidence pair. Tests MUST
iterate the full cleanup × evidence matrix and include representative `@ts-expect-error` checks.

## 9. Output limits, streams and artifact provenance (RV-06, RV-07, RV-10)

`ExecutionLimits` is defined in §4. `maxOutputBytes` applies to collected artifact bytes.
`maxStdoutBytes` and `maxStderrBytes` are separate budgets (not a shared aggregate); defaults are
65,536 each.

```ts
type ProviderStreamEvidence = {
  evidenceId: string
  executionId: string
  provider: string
  slug: string
  providerApiVersion: string
  stream: 'stdout' | 'stderr'
  completeness: 'complete' | 'truncated'
  observedBytes: number
  providerTotalBytes?: number
  observedAt: string
  source: string                 // provider API operation/response reference
  provenance: EvidenceProvenance
  evidenceDigest: Digest          // integrity only; not provenance
}

type StreamCompletenessEvidence =
  | { kind: 'provider_reported'; value: 'complete' | 'truncated'; providerEvidenceId: string; providerEvidenceDigest: Digest }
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
- `artifactBytes` MUST equal the sum of unique `receipt.outputs[].bytes`; duplicate output
  IDs or paths are `FAIL` before summation. Each output `bytes` MUST be a non-negative integer and,
  when bytes are supplied, equal `data.length`. `artifactBytes` and output sums MUST be ≤
  `maxOutputBytes`; otherwise `FAIL`. Overflowed/fractional/negative/unsafe-integer values are
  `FAIL`.
- `retainedBytes` MUST be a non-negative integer ≤ its budget; `observedBytes` MUST be a
  non-negative integer ≥ `retainedBytes`; `providerTotalBytes`, when present, MUST be a
  non-negative integer ≥ `observedBytes`.
- `ProviderStreamEvidence.evidenceDigest = sha256("fer.stream-evidence.v0.2\n" +
  JCS({evidenceId, executionId, provider, slug, providerApiVersion, stream, completeness,
  observedBytes, providerTotalBytes ?? null, observedAt, source}))`. Optional
  providerTotalBytes is normalized to `null`; absent and explicit null MUST NOT differ. The digest is
  integrity only; `provenance` is separate and MUST be validated under §2.1.
- `completeness.kind='provider_reported'` resolves exactly one `ProviderStreamEvidence` by
  `providerEvidenceId`, verifies `providerEvidenceDigest`, validates its `provenance` under §2.1,
  and requires exact execution/provider/slug/API version/stream match,
  `evidence.observedBytes === stream.observedBytes`, and
  `evidence.providerTotalBytes === stream.providerTotalBytes` when present. When the evidence cites
  `trusted_registry`, the evidence object MUST equal the resolved `StreamEvidencePayload` after
  excluding only `provenance` and `evidenceDigest`, and its provenance MUST equal the constructed
  `trusted_registry` provenance per §2.1 (R7-03); the resolved trusted payload is authoritative.
  Content/provenance mismatch → `output-limit/1` FAIL with mandatory
  `fer.integrity.registry-payload-mismatch`; never complete or PASS. If provenance is unverified,
  complete/truncated is not confirmed; the check is INCOMPLETE.
  `complete` is valid only when the provider explicitly reports complete AND, when
  `providerTotalBytes` is present, `providerTotalBytes === observedBytes`. Missing evidence,
  digest mismatch, subject mismatch, payload mismatch, or contradictory totals →
  INCOMPLETE/FAIL, never complete. Local `observedBytes === retainedBytes` is NOT proof of
  completeness.
- `completeness.kind='adapter_enforced'` is valid only for `value:'truncated'` with
  `reason:'adapter_budget'` and the adapter's limit; it proves local truncation, not provider
  completeness.
- `completeness.kind='unknown'` covers missing provider length/statement or unverifiable
  completeness. It MUST NOT be reported as complete. Unknown completeness adds
  `fer.integrity.stream-completeness-unknown` and makes `output-limit/1` INCOMPLETE; it is never a
  silent complete result.
- Known truncation adds `fer.integrity.stream-truncated`; provider truncation requires provider
  evidence; adapter truncation uses `adapter_enforced`. `output-digest/1` is unaffected by stream
  completeness; it covers artifact bytes only.
- **Requested limits** are `request.limits`; **enforced mode** is `outputLimits.enforcement`;
  **observed bytes** are `observedBytes`/`completeness`. Evidence cannot redefine requested limits.
  `limits` are mandatory; only the two log budgets have defaults.
- `fer.check.output-limit/1` checks schema, maxima equality, enforcement, `artifactBytes`
  reconciliation with outputs, per-artifact byte/data-length consistency, retained/provider bounds
  and completeness. Missing/malformed/inconsistent evidence is `FAIL`; known truncation is PASS +
  `fer.integrity.stream-truncated`; unknown completeness is INCOMPLETE + mandatory limitation.
  `PASS` does not imply complete logs.
- Stream completeness affects `output-limit/1` (completeness evidence and mandatory limitation). It
  does not change `output-digest/1`, which covers artifact bytes, not stdout/stderr. Unknown
  completeness is never reported as complete.
- Artifact verifier input:

```ts
type CollectedArtifact = ArtifactRef & { data: Uint8Array }
type VerificationArtifacts = CollectedArtifact[] | null

type AbsenceResponseEvidence = {
  operation: 'delete' | 'lookup' | 'inspect'
  providerApiVersion: string
  status: number
  bodyBase64: string                 // caller-supplied, unauthenticated; see R7-05 §8.1
}

type VerificationInput = {
  request: ExecutionRequest
  receipt: ExecutionReceipt
  artifacts: VerificationArtifacts
  capabilities: ProviderCapabilities          // normalized descriptor (after attestation validation)
  providerResponses: AbsenceResponseEvidence[]
  providerBindings: ProviderResourceBinding[]
  destructionObservations: ProviderDestructionObservation[]
  streamEvidence: ProviderStreamEvidence[]
}

// VerifierContext is supplied separately by the verifier deployment.
// verifyExecution(request, receipt, verificationInput, verifierContext)
```

- `capabilities` is a required verifier input. Its canonical digest MUST equal
  `receipt.capabilityDigest`; missing/mismatch → `fer.check.capabilities/1` FAIL.
- `providerResponses` entries are caller-supplied, unauthenticated response bytes; recomputing
  `responseDigest` is integrity only. They MUST NOT confirm absence/destruction by themselves and
  remain subject to the R7-05 unknown/limitations outcome in §8.1/§11.1.
- `VerificationInput` evidence arrays (`artifacts`, `providerResponses`, `providerBindings`,
  `destructionObservations`, `streamEvidence`) MUST be canonicalized per §3.1.1 before evidence
  resolution or any derived digest; wire array order is not semantically significant.
- Artifact bytes are caller-supplied; they are checked for consistency with receipt metadata and
  recomputed digests. They are NOT authenticated to the provider. Matching bytes do not prove
  provider origin.
- `output-digest/1` outcome and precedence are defined exclusively by the authoritative table in
  §11.3. Other sections MUST reference §11.3 rather than restating output outcomes.
- `expectedOutput.schema` resolution/validation is defined in §11.4; output byte integrity and
  schema validation are separate stages.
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
- `report.executionId` MUST equal `request.executionId` and `receipt.executionId`; mismatch is
  invalid. It is not covered by either digest and MUST be checked explicitly.
- `requestDigest` MUST equal the canonical intent digest of the request. `receiptDigest` MUST equal
  `sha256("fer.receipt.v0.2\n" + JCS(canonicalize(receipt)))`, where `canonicalize` applies §3.1.1
  array ordering recursively. `reportDigest` for the report is
  `sha256("fer.report.v0.2\n" + JCS(canonicalize(report)))`.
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
not supplied by the report producer. The report MUST contain exactly one check for every row in
the inventory, including conditional rows: `output-digest/1` is always present and uses
`NOT_APPLICABLE` only under O-01 (§11.3); `cleanup/1` is always present. Missing,
duplicate, unknown, scope-mismatched or applicability-mismatched IDs (including a missing or
duplicated `cleanup/1`) make the report invalid and are `FAIL`; consumers MUST reject it.
`NOT_APPLICABLE` is permitted only for `output-digest/1` under O-01 (§11.3) with no paths, no schema and no receipt outputs.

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
  outcome: 'PASS' | 'FAIL' | 'INCOMPLETE' | 'UNSUPPORTED' | 'NOT_EVALUATED' | 'NOT_APPLICABLE'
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
| `output-digest/1` | execution | always present; applicability/outcome per §11.3 | request, receipt, artifacts, VerifierContext | See authoritative §11.3 table. |
| `output-limit/1` | execution | always | request, receipt, VerifierContext, stream evidence | Evidence maxima equal request limits; enforcement not `unsupported`; retained/artifact bounds; observed/provider byte consistency; malformed/missing → FAIL; known truncation → PASS + limitation; unknown completeness → INCOMPLETE + mandatory limitation. |
| `egress-policy/1` | execution | always | request, receipt | Normalized policy equality; allowlist destinations compared as sets (sorted); mismatch → FAIL. |
| `lifecycle/1` | execution | always | request, receipt | `endedAt` required for terminal status; `createdAt <= startedAt <= endedAt` when present; `completed` requires `exitCode`; timestamps valid; mismatch/absence → FAIL. |
| `producer-claims/1` | execution | always | receipt | Exactly exit-code and egress-policy, unique; exit claim matches `exitCode` (`undefined` → NOT_EVALUATED claim); egress claim matches normalized policy; missing/duplicate/unknown/wrong → FAIL. |
| `capabilities/1` | execution | always | request, receipt, VerifierContext, normalized descriptor, actual placement | `receipt.capabilityDigest` matches normalized descriptor digest; descriptor configuration provider/slug/API version/config digest must match actual placement; for `deny_all`/allowlist, egress value must be `enforced` (reported_only → INCOMPLETE + limitation; unsupported → FAIL); TTL unsupported → FAIL; termination capability must support the claimed evidence. |
| `cleanup/1` | cleanup | always | receipt, VerifierContext, provider responses, provider bindings, destruction observations, stream evidence | Valid `ReceiptCleanupResult`; `not_attempted` in a receipt → FAIL; confirmed absence with `execution_lookup` subject in a receipt → FAIL (no fabricated provider resource); `PASS` iff confirmed, `INCOMPLETE` iff unknown, `FAIL` iff failed/invalid; `cleanupVerdict` derived; forbidden evidence → FAIL. |

Verdict rules:

- Execution `verdict` uses execution-scope checks only.
- Any required execution-scope `FAIL` → `verdict:'FAIL'`.
- Any execution-scope `INCOMPLETE`/`UNSUPPORTED`/`NOT_EVALUATED` → `verdict:'INCOMPLETE'`.
- Execution `NOT_APPLICABLE` allowed only for `output-digest/1` under O-01 (§11.3); all
  other execution checks are always required and cannot be not-applicable.
- Missing/duplicate/unknown execution check IDs → `FAIL` (not PASS/INCOMPLETE).
- Missing/duplicate `cleanup/1` makes the report invalid and is `FAIL`; `cleanupVerdict` MUST NOT
  be derived from a receipt when the cleanup check is absent.
- `cleanup/1` does not affect `verdict`; it produces `cleanupVerdict`. Invalid cleanup evidence →
  `cleanupVerdict:'failed'` and report limitation; unknown → `cleanupVerdict:'unknown'`. A receipt
  or v0.2 report containing `not_attempted` fails `cleanup/1` / report validation.
- `PASS` with no output bytes is possible only under O-01 (§11.3). Any output obligation without
  complete, valid evidence yields `INCOMPLETE`/`FAIL`, never `PASS`.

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
- **output-digest/1**: outcome and precedence are exclusively §11.3; schema resolution/validation is
  §11.4. This predicate detail MUST NOT restate a different outcome mapping.
- **output-limit/1**: require evidence present and schema-valid; maxima equal request limits;
  `enforcement !== 'unsupported'`; `artifactBytes === sum(unique outputs[].bytes)`;
  `artifactBytes <= maxOutputBytes`; each retained/observed/provider total is a non-negative integer
  and consistent; otherwise FAIL. Provider-reported completeness resolves the exact
  `ProviderStreamEvidence` entry/digest/subject; missing/mismatched evidence → INCOMPLETE. Known
  truncation adds `fer.integrity.stream-truncated`; unknown completeness adds
  `fer.integrity.stream-completeness-unknown` and INCOMPLETE.
- **egress-policy/1**: normalize allowlist destinations as a set (sort); compare mode and set to
  request; any mismatch FAIL. `allow_all` equality is mode equality; `deny_all` equality is mode
  equality.
- **lifecycle/1**: require `endedAt` for terminal status; `createdAt <= startedAt <= endedAt` when
  timestamps present; `completed` requires `exitCode`; `startedAt`/`endedAt` ISO-8601 with offset;
  any violation FAIL. `status` is execution-only; cleanup is not read here.
- **producer-claims/1**: exactly two unique claims: exit-code and egress-policy. If `exitCode` is
  defined, exit claim PASS iff `exitCode===0`, else FAIL; if undefined, the required claim outcome
  MUST be `NOT_EVALUATED`; any other outcome FAIL. Egress claim PASS iff normalized egress equals
  the **request** policy (not merely the receipt echo). Missing/duplicate/unknown/wrong FAIL.
  Exit-code consistency is not independent execution proof; add
  `fer.trust.producer-claims-consistency-only` whenever the exit claim is evaluated.
- **capabilities/1**: `capabilityDigest` equals JCS digest of the supplied normalized descriptor;
  missing/mismatch FAIL. Descriptor `configuration.provider/slug/providerApiVersion` MUST equal
  `actualPlacement.provider/slug/providerApiVersion`; a descriptor `configurationDigest`, when
  present, MUST equal actual placement and be present there; otherwise FAIL. For
  `deny_all`/`allowlist`, egress `enforced` required; `reported_only` → INCOMPLETE + limitation;
  `unsupported` → FAIL. `allow_all` may pass reported/unsupported with limitation. `ttl:'unsupported'`
  FAIL. Assurance used here is the normalized monotone value from §7 (R7-04); normalization MUST
  NOT raise a claim. `cleanup=confirmed` documented evidence requires a compatible termination
  value/assurance; known-ID confirmed evidence requires normalized `providerResourceId.assurance
  >= documented` (declared-only → FAIL/unconfirmed); otherwise FAIL.
- **cleanup/1**: parse `ReceiptCleanupResult` and evidence schema; reject forbidden state/evidence;
  `PASS` iff confirmed, `INCOMPLETE` iff unknown, `FAIL` iff failed/invalid; `not_attempted` or a
  confirmed `execution_lookup` absence subject in a receipt FAIL. `responseShapeDigest` mismatch
  from §8.1 MUST NOT confirm absence and yields INCOMPLETE/`cleanupVerdict:'unknown'` with
  `fer.integrity.response-shape-digest-mismatch`. Any absence/synchronous-deletion evidence whose
  response bytes come solely from caller-supplied `providerResponses` MUST remain INCOMPLETE /
  `cleanupVerdict:'unknown'` with `fer.trust.provider-response-unauthenticated` and
  `fer.integrity.cleanup-unconfirmed`; it MUST NOT PASS as confirmed. `cleanupVerdict` is derived
  from the same evidence; it does not change execution `verdict`.

### 11.2 Required positive/negative predicate vectors

For each check, conformance MUST include a positive fixture and at least one negative fixture
producing the specified outcome. The conformance inventory (see review package) includes T-03,
T-04, T-10, T-18, T-19 and the per-check matrix.

### 11.3 Authoritative output-digest/1 decision table

This is the **only** normative decision table for `output-digest/1`. Rows are evaluated top-to-bottom;
the first matching row wins. Other sections MUST reference this table.

Definitions:

- Output obligation exists iff `expectedOutput.paths` is non-empty, `expectedOutput.schema` is
  non-null, or `receipt.outputs` is non-empty.
- `artifacts:null` means no artifact byte evidence was supplied. `[]` means an explicitly empty set.
- Schema target paths are `expectedOutput.paths`; schema validation applies to each receipt output
  whose path is in that set.
- `NOT_APPLICABLE` is used only for O-01; it does not mean "not checked" for an obligation.
- An artifact "corresponds" to a receipt output when its ID or its path matches that receipt
  output. O-06 applies only when neither the artifact ID nor its path matches any receipt output;
  O-08/O-09 compare an artifact against the receipt output it corresponds to. O-12 uses the unique
  ID/path set of supplied artifacts versus the unique ID/path set of receipt outputs.
- Evaluation is by complete enumeration: evaluate every row against the complete input, collect
  **all** matching rows, and apply the first (highest) matching row in table order. Fixtures MUST
  enumerate all matching rows, not only the winning row.
- Missing schema artifact is O-05e; a present schema artifact/entry/registry digest or membership
  failure is O-05a/O-05c. O-05b is a descriptor.schemaDigest mismatch; O-05d is duplicate/ambiguous
  binding or executable binding invalidity.

| ID | First-matching condition | `output-digest/1` | Mandatory limitations | Verdict impact |
| --- | --- | --- | --- | --- |
| O-01 | No obligation and `artifacts` is `null` or `[]` | `NOT_APPLICABLE` | none | no impact |
| O-02 | `receipt.outputs` has duplicate IDs or duplicate paths | `FAIL` | `fer.integrity.output-duplicate-id` / `output-duplicate-path` | execution FAIL |
| O-03 | An `expectedOutput.paths` entry is absent from `receipt.outputs` | `FAIL` | `fer.integrity.expected-output-missing` | execution FAIL |
| O-05a | Schema artifact exists but its digest differs from `expectedOutput.schema` | `FAIL` | `fer.integrity.schema-artifact-digest-mismatch` | execution FAIL |
| O-05b | `ValidatorBinding.descriptor.schemaDigest` differs from `expectedOutput.schema` | `FAIL` | `fer.integrity.schema-descriptor-mismatch` | execution FAIL |
| O-05c | A present registry entry digest, snapshot `registryDigest`, or snapshot membership check fails (missing schema artifact is O-05e) | `FAIL` | `fer.integrity.schema-registry-membership-mismatch` | execution FAIL |
| O-05d | Validator binding is duplicated/ambiguous or its executable binding is invalid | `FAIL` | `fer.integrity.schema-validator-ambiguous` / `schema-validator-binding-invalid` | execution FAIL |
| O-06 | A supplied artifact shares neither its ID nor its path with any `receipt.outputs` entry (undeclared) | `FAIL` | `fer.integrity.undeclared-artifact` | execution FAIL |
| O-07 | Supplied artifacts contain duplicate IDs or duplicate paths | `FAIL` | `fer.integrity.artifact-duplicate-id` / `artifact-duplicate-path` | execution FAIL |
| O-08 | For an artifact corresponding to a receipt output by ID or path: id/path/bytes/mediaType differs from that receipt output | `FAIL` | `fer.integrity.artifact-metadata-mismatch` | execution FAIL |
| O-09 | For an artifact corresponding to a receipt output by ID or path: recomputed SHA-256 of artifact bytes differs from the receipt output digest | `FAIL` | `fer.integrity.output-digest-mismatch` | execution FAIL |
| O-04 | `expectedOutput.schema` is present but `expectedOutput.paths` is empty/absent | `INCOMPLETE` | `fer.integrity.schema-target-undefined` | execution INCOMPLETE |
| O-05e | Schema artifact is missing from the trusted registry snapshot | `INCOMPLETE` | `fer.integrity.schema-artifact-unavailable` | execution INCOMPLETE |
| O-05f | Validator binding is missing from `VerifierContext.schemaValidators` | `INCOMPLETE` | `fer.integrity.schema-validator-missing` | execution INCOMPLETE |
| O-10 | `artifacts:null` with an output obligation | `NOT_EVALUATED` | `fer.integrity.outputs-not-supplied` | execution INCOMPLETE |
| O-11 | `artifacts:[]` with an output obligation | `INCOMPLETE` | `fer.integrity.outputs-incomplete` | execution INCOMPLETE |
| O-12 | Supplied artifact ID/path set is a strict subset of the unique receipt output ID/path set | `INCOMPLETE` | `fer.integrity.outputs-incomplete` | execution INCOMPLETE |
| O-13 | Invalid UTF-8 byte sequence, JSON parse failure, duplicate JSON object key, non-finite number, remote `$ref`, unsupported/unresolved local ref/anchor, or invalid schema (meta-schema failure) | `FAIL` | `fer.integrity.invalid-utf8` / `invalid-json` / `duplicate-json-key` / `schema-ref-remote` / `schema-ref-unresolved` / `schema-invalid` | execution FAIL |
| O-14 | Schema validator returns false | `FAIL` | `fer.integrity.schema-validation-failed` | execution FAIL |
| O-15 | Schema validator throws/rejects, resolves to non-boolean, exceeds timeout, abort is observed before result commit, or the deployment boundary cannot terminate it | `FAIL` | `fer.integrity.schema-validator-error` / `schema-validator-timeout` / `schema-validator-unterminated` | execution FAIL |
| O-16 | Full exact artifact set, all metadata/digests match, schema validation (if applicable) passes | `PASS` | none | no impact (execution PASS only if all other checks pass) |

Precedence rules:

- Structural/integrity contradictions O-02/O-03/O-05a–O-05d/O-06–O-09 take precedence over missing evidence O-04/O-05e/O-05f/O-10–O-12.
- Schema configuration failures O-04/O-05a–O-05f take precedence over byte-evidence availability; a
  broken schema binding is never reported as PASS because bytes are absent. O-05a–O-05d are FAIL;
  O-05e/O-05f are INCOMPLETE. Integrity contradictions precede missing evidence.
- `null` is O-10; `[]` is O-11; a strict subset is O-12. These are distinct.
- No artifact/obligation case may fall through to PASS.
- A missing receipt output is FAIL if it is an expected path (O-03); if it is merely absent from a
  strict subset, O-12/INCOMPLETE.
- If multiple rows match, the first row in this table wins. Structural/integrity contradictions O-02/O-03/O-05a–O-05d/O-06–O-09 precede schema applicability O-04 and missing-evidence O-05e/O-05f/O-10–O-12.

Overall verdict mapping: `FAIL` → execution `FAIL`; `INCOMPLETE`/`NOT_EVALUATED` → execution
`INCOMPLETE`; `PASS`/`NOT_APPLICABLE` do not by themselves change the execution verdict.

### 11.4 Schema identity and validation semantics

- `expectedOutput.schema` is a `Digest` (`sha256:` + 64 lowercase hex), not a free-form name.
- Resolution key is exactly the digest: `VerifierContext.schemaValidators[expectedOutput.schema]`.
  Missing binding is O-05f (INCOMPLETE); descriptor/key mismatch is O-05b (FAIL); duplicate/ambiguous
  binding or invalid executable binding is O-05d (FAIL).
- The schema artifact MUST resolve from the trusted registry snapshot by its `schema_artifact` entry
  and `artifactDigest === expectedOutput.schema`, where `artifactDigest` is the §8
  `fer.evidence-artifact.v0.2` digest over `{artifactId, bytesBase64}`; its integrity, registry
  membership, and constructed `trusted_registry` provenance MUST validate under §2.1/§2.2 (the
  payload carries no provenance field). The raw-byte SHA-256 of schema bytes is not the resolution
  key. Missing artifact is O-05e (INCOMPLETE); digest mismatch is O-05a (FAIL); registry
  entry/membership mismatch is O-05c (FAIL).
- The executable validator identity/binding is governed by F-12 (`implementationRef`,
  `implementationDigest`, descriptor/executable binding). A schema digest identifies schema content,
  not executable implementation; neither is a provider signature.
- Dialect: JSON Schema Draft 2020-12. `format` is annotation-only; no assertion. Remote `$ref` is
  prohibited and MUST NOT be fetched. Local `$ref` resolution is limited to same-document JSON
  Pointer fragments (`#` or `#/...`) only; plain-name `$anchor` fragments (`#foo`) are unsupported
  and map to O-13 `fer.integrity.schema-ref-unresolved`, as do unresolved local pointers. `$id`
  does not rebase local same-document pointer resolution, and no schema resolution may fetch a
  remote document.
- Schema validity: the schema artifact bytes MUST decode as strict UTF-8, parse as JSON without
  duplicate keys, and validate against the JSON Schema Draft 2020-12 meta-schema
  (`https://json-schema.org/draft/2020-12/schema`) before use. Invalid schema structure is O-13
  `fer.integrity.schema-invalid`; meta-schema validation is deployment-owned, like validator
  execution. Remote `$ref` and unsupported/unresolved local refs are classified as above.
- JSON parsing: output bytes MUST be decoded as strict UTF-8. Strict decoding rejects at the first
  invalid byte sequence; replacement-character decoding (`U+FFFD` substitution) or lossy decoding is
  forbidden and MUST NOT turn malformed input into text. Invalid UTF-8 is O-13 FAIL with
  `fer.integrity.invalid-utf8` and is not attempted as JSON. After strict decoding, invalid JSON is
  O-13 `fer.integrity.invalid-json`; duplicate object keys are O-13
  `fer.integrity.duplicate-json-key` (reject, not last-wins); non-finite numbers are O-13
  `fer.integrity.invalid-json`. Valid UTF-8 that is not valid JSON is `invalid-json`, never
  `invalid-utf8`.
- Validation applies to each receipt output whose path is in `expectedOutput.paths`; every target
  MUST pass. `validate(value, signal)` MUST resolve to a boolean. `false` → O-14; throw/rejection or
  a non-boolean resolution → O-15 `fer.integrity.schema-validator-error`; timeout/abort → O-15
  `fer.integrity.schema-validator-timeout`. `VALIDATOR_TIMEOUT_MS = 5_000`.
- Abort race: if the timeout abort is observed by the validator boundary before the validator result
  is committed, abort wins and the outcome is O-15 `fer.integrity.schema-validator-timeout`, even if
  the validator resolves `true` later in the same tick or after abort. If the result was committed
  before the abort was observed, that result is used (`true` continues, `false` → O-14).
- Timeout execution boundary (deployment-owned): a same-event-loop timer cannot interrupt
  synchronous code. The deployment MUST execute `validate(value, signal)` in an interruptible
  isolation boundary it owns (for example a worker/process) and MUST terminate that execution when
  the signal aborts. FER does not ship, schedule or distribute such a runtime; this is a deployment
  conformance requirement, not a new FER infrastructure dependency.
- On `VALIDATOR_TIMEOUT_MS` expiry, the deployment MUST abort/terminate the validator execution and
  the verifier records O-15 FAIL with `fer.integrity.schema-validator-timeout` (unless the result was
  committed before abort was observed). If the boundary cannot terminate the execution, the
  deployment is non-conformant: verification MUST NOT report PASS and records
  `fer.integrity.schema-validator-unterminated`; no trusted success is claimed.
- The deployment MUST validate the executable artifact binding and selected implementation under
  F-12 before the operation; it MUST keep that implementation fixed for the operation. FER checks
  the descriptor/implementation digests but does not provide the isolation boundary or function
  purity proof.
- Schema validation is separate from artifact byte integrity. `output-digest/1` always checks
  metadata/digest; schema validation is an additional stage. Output bytes are never compared to
  schema artifact bytes.
- `ResponseShape.validator='exact_bytes'` applies only to provider absence responses (§8), not to
  output artifacts. The contract defines no output `exact_bytes` comparison.

## 12. Lifecycle record, integrity, ownership and lease

```ts
type LifecycleRecord = {
  schemaVersion: '0.2'
  contractVersion: '0.2'
  recordVersion: number
  executionId: string
  taskId: string
  phase: 'creating'|'created'|'running'|'completed'|'failed'|'cleanup_unknown'|'reconciled'
  cleanup: 'cleanup_pending'|'cleanup_not_attempted'|'cleanup_unknown'|'cleanup_failed'|'cleanup_confirmed'
  requestDigest: Digest
  intent: ExecutionIntent          // redacted; no secret values
  idempotency: IdempotencyKeyBinding
  createdAt: string
  updatedAt: string
  executionDeadlineAt: string      // run deadline only
  reconciliationDeadlineAt: string // orphan reconciliation deadline only
  attempts: number
  providerExecutionId?: string
  providerBinding?: ProviderResourceBinding
  lastError?: Limitation
  lastAttemptAt?: string
  leaseUntil?: string
}
```

### 12.1 Integrity, ownership and write semantics

- `executionDeadlineAt` and `reconciliationDeadlineAt` are distinct fields. `executionDeadlineAt =
  acceptedAt + executionDeadlineMs`; `reconciliationDeadlineAt` is the bounded orphan-recovery
  deadline (default 10 minutes after `begin`). Neither is named `deadlineAt`.
- The record is written with an in-process versioned update:
  `update(executionId, patch, expectedRecordVersion): LifecycleRecord`. The patch is a merge of
  allowed mutable fields; immutable fields (`executionId`, `createdAt`, `requestDigest`, `intent`,
  `idempotency`, `providerBinding`) MUST NOT change. A version mismatch fails with
  `LifecycleConflictError`; the writer re-reads and retries within the pass.
- The single-process lease covers **all** lifecycle writers, not only reconciliation. A run-driver
  update and a reconciler update cannot interleave unsafely in one process. Cross-process writers
  are not safe; no CAS/fencing is claimed.
- `providerBinding` is persisted before any inspect/terminate; it is immutable. A lifecycle update
  that omits or changes it is invalid.
- Known-ID cleanup requires a valid `providerBinding`:
  - `providerBinding.executionId === record.executionId`;
  - provider/slug/providerApiVersion match the actual placement/descriptor;
  - providerExecutionId equals the binding and record;
  - `bindingDigest` recomputes;
  - firstSeenAt/evidenceRef are present.
  If valid, known-ID inspect/terminate may proceed even if intent integrity fails. If missing/
  inconsistent/unverifiable, no terminate; cleanup stays unknown with
  `fer.integrity.ownership-unverified`.
- Intent integrity procedure: validate record schema/version, reconstruct redacted intent,
  recompute `requestDigest`, compare. Failure records `fer.integrity.intent-integrity-failure`,
  refuses creating recovery, and does not by itself block a validated known-ID cleanup.
- The digest is consistency-only, not tamper evidence. An actor with local write access can rewrite
  intent and digest consistently; only a local filesystem/external anchor protects against that.
  No cryptographic ownership is claimed. The known-ID binding is also local consistency, not a
  signed provider ownership proof.
- The owner check must never infer ownership from a non-empty provider ID alone. A mismatch is
  never allowed to fall through to termination.

| Integrity/binding state | Creating/idempotency recovery | Known-ID inspect/terminate |
| --- | --- | --- |
| schema/version valid, digest matches, secrets resolve | allowed if all §7 gates hold | allowed with valid binding |
| intent digest mismatch, binding valid | refused; integrity limitation | allowed with valid binding |
| intent schema invalid, binding valid/readable | refused; limitation | allowed with valid binding |
| binding missing/invalid | refused | **not allowed**; cleanup unknown, ownership-unverified |
| binding valid but record executionId/provider mismatch | refused | **not allowed**; ownership mismatch |
| no provider ID | no creating request without valid intent | not available |

### 12.2 Crash/update boundaries

- Persist `found` provider ID and binding before inspect/terminate.
- Persist the binding before releasing the recovery claim; a crash after binding persistence leaves
  a known-ID cleanup path.
- Preserve the binding and provider ID on inspect/terminate failure; never overwrite them with an
  empty value.
- A failed lifecycle write does not authorize termination; record unknown and retry bounded.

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

- `receiptDigest = sha256("fer.receipt.v0.2\n" + JCS(canonicalize(receipt)))`.
- `reportDigest = sha256("fer.report.v0.2\n" + JCS(canonicalize(report)))`.
- `recordDigest = sha256("fer.ledger.v0.2\n" + JCS(canonicalize({receipt, report})))`.
- Canonicalization follows §3.1.1 for every array; semantically equivalent receipt/report content
  with permuted arrays produces the same `receiptDigest`, `reportDigest` and `recordDigest`.
- `recordDigest` excludes `recordedAt` and storage metadata; identical receipt/report content
  must produce the same digest regardless of JSON key order or canonical-array input order.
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
type KnownLimitationCode =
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
  | 'fer.integrity.output-duplicate-id'
  | 'fer.integrity.output-duplicate-path'
  | 'fer.integrity.expected-output-missing'
  | 'fer.integrity.schema-target-undefined'
  | 'fer.integrity.schema-artifact-unavailable'
  | 'fer.integrity.schema-validator-missing'
  | 'fer.integrity.schema-artifact-digest-mismatch'
  | 'fer.integrity.schema-descriptor-mismatch'
  | 'fer.integrity.schema-registry-membership-mismatch'
  | 'fer.integrity.schema-validator-ambiguous'
  | 'fer.integrity.schema-validator-binding-invalid'
  | 'fer.integrity.undeclared-artifact'
  | 'fer.integrity.artifact-duplicate-id'
  | 'fer.integrity.artifact-duplicate-path'
  | 'fer.integrity.artifact-metadata-mismatch'
  | 'fer.integrity.output-digest-mismatch'
  | 'fer.integrity.invalid-json'
  | 'fer.integrity.invalid-utf8'
  | 'fer.integrity.duplicate-json-key'
  | 'fer.integrity.schema-ref-remote'
  | 'fer.integrity.schema-ref-unresolved'
  | 'fer.integrity.schema-invalid'
  | 'fer.integrity.schema-validation-failed'
  | 'fer.integrity.schema-validator-error'
  | 'fer.integrity.schema-validator-timeout'
  | 'fer.integrity.schema-validator-unterminated'
  | 'fer.integrity.stream-truncated'
  | 'fer.integrity.binding-not-persisted'
  | 'fer.integrity.ownership-unverified'
  | 'fer.trust.producer-claims-consistency-only'
  | 'fer.integrity.policy-unavailable'
  | 'fer.integrity.policy-expired'
  | 'fer.integrity.policy-revoked'
  | 'fer.integrity.provider-version-mismatch'
  | 'fer.integrity.unknown-schema-validator'
  | 'fer.integrity.response-shape-digest-mismatch'
  | 'fer.integrity.registry-payload-mismatch'
  | 'fer.trust.provider-response-unauthenticated'

type LimitationCode = string // known codes below; unknown codes are surfaced
type Limitation = { code: LimitationCode; detail?: string }
```

Rules:

- Receipts and reports use `Limitation[]`; no parallel `string[]` limitation field.
- Known codes are stable; implementations MUST NOT invent a different code for a listed condition.
  Unknown codes are allowed for extensions and MUST match `^fer\.[a-z0-9.-]+$`; consumers MUST
  surface unknown codes while preserving known-code semantics. The registry is open, not a closed
  union; known mandatory conditions have fixed codes.
- `detail` is optional unless a rule says otherwise.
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
  - malformed output/schema UTF-8 → `fer.integrity.invalid-utf8`
  - valid UTF-8 invalid JSON → `fer.integrity.invalid-json`
  - response-shape digest mismatch → `fer.integrity.response-shape-digest-mismatch`
  - evidence content/provenance mismatch with resolved registry payload → `fer.integrity.registry-payload-mismatch`
  - caller-supplied unauthenticated provider response bytes → `fer.trust.provider-response-unauthenticated`
- A limitation never turns a FAIL into PASS; mandatory limitations may make a check
  INCOMPLETE, not silently successful.

Errors:

```ts
class ExecutionAlreadyExistsError extends Error { executionId: string; existingPhase: string; existingCleanup: string }
class PreflightValidationError extends Error { outcome: PreflightFailedOutcome }
class LifecycleConflictError extends Error { executionId: string; expectedRecordVersion: number; actualRecordVersion: number }
```

## 15. Compatibility and migration

- v0.2.3.3.8 keeps the wire contract at `contractVersion: '0.2'`; the document revision is not a wire field.
- v0.2.1 receipts lack `actualPlacement`, `requestDigest`, `capabilityDigest`, `outputLimits`
  completeness fields, report binding and cleanup verdict. They are not v0.2.3.3.8-conformant.
  A v0.2.3.3.8 verifier MUST reject them as `FAIL`/`INCOMPLETE`; it MUST NOT synthesize missing fields.
- v0.1 receipts use `contractVersion:'0.1'` and `LegacyVerificationReport`; they never become v0.2
  PASS. If the legacy `ferVersion` is absent, the legacy report carries `'0.1'` plus
  `fer.integrity.legacy-no-request-binding`; if present, it is carried verbatim.
- Migration without re-execution is not possible for missing provider/evidence fields. Re-run or
  retain as legacy; do not fabricate.
- Forward compatibility: unknown fields fail strict schemas; new contract versions require a new
  `contractVersion`/parser. No silent field promotion.

## 16. Conformance requirements

The normative conformance inventory is `docs/fer-v0.2.3.3.8-review-package.md` (T-01–T-22 plus
additional T-23–T-109). It is part of this contract by reference.

- Each test MUST define setup, fault, expected outcome, expected report/check result and invariant.
- v0.2.3.3.8 conformance requires T-01–T-109 to pass in at least two independent implementations using
  shared fixtures, plus the canonicalization vectors in §5.1.
- The current repository has no v0.2.3.3.8 implementation; baseline v0.1 tests are not evidence of
  v0.2.3.3.8 conformance. This document MUST NOT claim any test has been executed against v0.2.3.3.
- Interoperability requirement: two implementations processing identical fixtures MUST produce
  byte-identical canonical intent JSON/digests and identical per-check outcomes/verdicts.
- **FER contract conformance** is the T-01–T-109 matrix plus §5.1 vectors, run against the fake
  adapter/controlled fixtures. **Provider adapter conformance** is a separate claim: registered
  absence policies, capability descriptor, TTL/termination behavior and provider-specific tests.
  Passing one does not establish the other.
- A provider-specific policy test (for example T-12) is required for that provider's absence
  policy behavior, but it is not a substitute for the contract-level matrix; caller-supplied
  `providerResponses` remain unauthenticated and cannot confirm absence by themselves (R7-05).

## 17. Residual risks and open questions

See `docs/fer-v0.2.3.3.8-review-package.md` for the full register. Contract-level residuals:

- Provider-specific absence policies/probe windows remain provider data; v0.2.3.3.8 defines the
  registration and conformance requirement, not universal values.
- Attestation/issuer trust remains external; FER does not establish issuer trust.
- Secret-ref syntax/authority remains external; FER binds reference identity, not resolved values.
- `configurationDigest` canonical format/authority remains external and optional.
- Cross-process CAS/fencing is deferred; single-process only.
- Provider isolation and egress enforcement are not independently attested.
- Provider TTL is a backstop.
- Local lifecycle/ledger stores are not cross-process safe or tamper-evident.
- R7-06–R7-26 remain open findings from the independent re-audit of v0.2.3.3.7; Stage A v0.2.3.3.8
  addresses only R7-01–R7-05.
- Caller-supplied `providerResponses` are unauthenticated; no provider-response authentication
  mechanism is defined in this revision, so confirmed absence cannot rely on them alone (R7-05).
- Constructed `trusted_registry` provenance proves local deployment configuration/membership, not
  provider authenticity or issuer trust (R7-02).
- Provider ID reuse between `inspect` and `terminate` (TOCTOU) is an accepted bounded residual when
  the provider has no atomic terminate-if-generation/tag operation; adapters SHOULD use such an
  operation when available, and FER does not claim atomic fencing or cryptographic ownership.

## 18. Decision traceability

This document encodes G-01–G-12 and RV-01–RV-20. v0.2.3.3.8 additionally records the R7-01–R7-05 Stage A dispositions and open R7-06–R7-26; prior V6-01–V6-15
disposition matrix and prior-finding register. The detailed decision-to-section-to-test mapping
is in `docs/fer-v0.2.3.3.8-review-package.md`; it is normative for traceability, not an implementation
claim.