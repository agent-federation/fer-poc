# E1b design audit — strict structural ingress for `ExecutionReceipt`

**Status:** DESIGN AUDIT ONLY · no Implementation GO · this PR adds this document only; no code, test, contract or runtime change.
**Repo:** `agent-federation/fer-poc` @ `b628a92` (E1a merged, PR #40).
**Baseline:** FER execution contract `v0.2.3.3.11`, pinned `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE`.
**Pin evidence:** `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md` sha256 `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6` is byte-identical to `git show c10f0fe:docs/fer-execution-contract-v0.2.3.3.11.md`.
**Local baseline:** `bun run typecheck` passes; `bun test tests/experimental` = 102 pass / 0 fail.
**Revision:** r2 (review response) — case-level separation for B-1/B-2/B-3, explicit irreducible-conflict register, and the opaque-value strictness boundary. Documentation only; the recommendation remains **NO IMPLEMENTATION GO**.

---

## 0. Verdict at a glance

| Question | Answer |
| --- | --- |
| Is a safe E1b slice possible? | **Yes, but only after one owner decision bundle.** A receipt-only, structural-only slice is definable and testable. |
| Can E1b include semantic predicates? | No. §11.0 assigns them to evaluation, and most need `ExecutionRequest`/`VerificationInput`; E1b must not merge levels. |
| Is the contract unambiguous enough to code now? | **No.** 3 blocking ambiguities decide whether a case is a rejection or a check `FAIL`. Guessing would silently violate SA-09 or §10.1 step 1. |
| Recommendation | **HOLD implementation; issue one owner decision on B-1/B-2/B-3, then GO for the A-only slice.** |

---

## 1. Level definitions (fixed for this audit)

| Level | Meaning | Owner of the rule | E1b |
| --- | --- | --- | --- |
| **A. Structural validation** | Is the JSON value a well-formed `ExecutionReceipt` per §3.1/§8/§8.1/§9 types, plus §10.1 step 1 cleanup legality? Shape, keys, JSON types, discriminants, required/optional, explicit `null`, digest syntax, union pairing. | E1b | **In scope** |
| **B. Context-independent semantic predicate** | Deterministic local consistency over validated producer input (`request`, `receipt`, `VerificationInput`) that yields a check outcome/limitation. §11.0 left column. | Later predicate stage (E1c candidate) | **Out of scope** |
| **C. Context-dependent check** | Needs admitted `VerifierContext`: registry resolution, trust anchor, provenance, payload binding, policy/status/conformance, validator execution, attestation time, or digest recomputation against trusted data. §11.0 right column. | Later evidence stage (E2+) | **Out of scope** |

E1b must never merge A/B/C into one function or one result type. A rejects input; B produces a check outcome; C produces trusted/untrusted evidence outcomes.

**Strictness boundary (exact-key validation).** "Unknown fields fail" applies to objects for which the contract declares a schema: the receipt, `actualPlacement`, `outputLimits`, `StreamLimitEvidence`, each `completeness` variant, a cleanup branch, each evidence variant, `CleanupSubject`, `RegistryRef`, `AbsenceObservation`, `AdapterStatus`, `ExecutionCost`, `ProducerClaims`, each claim and each `Limitation`. It does not apply recursively to opaque payloads. `attempts` is declared `unknown[]` in both `ExecutionReceipt` and `AdapterStatus`; its elements are opaque JSON values with no declared schema, so E1b validates only that the field is an array and never descends into an element to invent keys or types. The strict JSON parser still rejects malformed JSON, duplicate object keys anywhere (including inside an opaque element), invalid UTF-8 and non-finite numbers before any schema validation; that is a parser rule, not a schema rule. Canonical JCS ordering of `attempts` is a §3.1.1 digest concern and is out of E1b.

---

## 2. Source-to-code requirements

Level column: `A` = E1b; `B` = context-independent predicate; `C` = context-dependent. "Current code" is what exists at `b628a92`.

### 2.1 Envelope, identity, placement, lifecycle

| ID | Requirement | Contract | Level | Current code | E1b disposition |
| --- | --- | --- | --- | --- | --- |
| R-01 | Receipt is a strict object; unknown fields fail for every schema-defined object (not inside opaque `unknown` values) | §3.1 | A | pattern: `execution-request.ts:292 checkExactKeys` (private) | new receipt validator; reuse extracted primitive |
| R-02 | `contractVersion` presence and JSON type; a well-formed but unsupported version string | §2; §3.1; §11.1 `contract/1`; §15 | A for missing/wrong type; **A vs B irreducible conflict** for a well-formed unsupported string | `execution-request.ts` request version check | new; boundary decision **B-2**; do not reject every non-`'0.2'` value by default |
| R-03 | `ferVersion: FerVersion` | §2; §3.1; §11.1 `contract/1` | A string; B semver | none | new |
| R-04 | `requestDigest` is a `Digest` | §3.1; §11.1 `request-binding/1` | A syntax; B equality (digest computation excluded) | `Digest` in E1a | new field; reuse Digest |
| R-05 | `executionId`/`taskId`/`policyVersion` strings; exact request equality | §3.1; §11.1 `task-binding/1` | A string; B equality | E1a string checks | new |
| R-06 | `providerExecutionId` present and a string; non-empty | §3.1; §11.1 `task-binding/1` | A presence/type; **A vs B irreducible conflict** for non-empty; B cross-field binding | none | new; boundary decision **B-1**; conflict recorded in §5.1 |
| R-07 | `capabilityDigest` is a `Digest`; equals normalized capabilities digest | §3.1; §7; §11.1 `capabilities/1` | A syntax; B/C equality | E1a Digest | new |
| R-08 | `status` ∈ `completed\|failed\|timed_out\|cancelled` | §3.1 | A | none | new |
| R-09 | `actualPlacement` required strict object: `provider`, `slug`, `providerApiVersion`, optional `configurationDigest` | §3.1; §11.1 `task-binding/1`, `placement/1` | A presence/shape/type; B non-empty `provider`/`slug` and completeness; B/C equality | none | new; §3.1 states no non-empty rule for `provider`/`slug` |
| R-10 | `createdAt` required; `startedAt?`, `endedAt?`, `endReason?`, `exitCode?`, `durationMs?` | §3.1; §11.1 `lifecycle/1` | A JSON types; B ISO-8601/order/terminal/exitCode | none | new |
| R-11 | `egress` strict `EgressPolicy` union; allowlist destinations strings | §3.1; §4; §11.1 `egress-policy/1` | A shape; B normalized set equality | `EgressPolicy` in E1a | reuse type |
| R-12 | `receipt.egress.allowlist.destinations` duplicates rejected **at ingress** | §3.1.1 | A | E1a duplicate helper (private) | new primitive call |
| R-13 | `inputDigests` object whose every value is a `Digest` | §3.1; §11.1 `input-digest/1` | A value syntax; B key set/equality | E1a Digest | new |
| R-14 | `outputs` is `ArtifactRef[]` with strict entries `{id,path,digest,bytes,mediaType}` | §3.1; §9 | A shape; B duplicate/metadata/bytes; C digest recomputation | `ArtifactRef` in E1a | reuse type; new array rules |
| R-15 | `outputLimits` required | §3.1; §9 | A | none | new (§2.2) |
| R-16 | `cleanup` required `ReceiptCleanupResult`; `not_attempted` forbidden; branch/evidence pair legal | §3.1; §8; §8.1; §10.1 step 1 | A | M0 `CleanupEvaluationInput.structural` (`fer-evaluator.ts:129`) | new (§2.3); feeds M0 slot 1:1 |
| R-17 | `cost?` strict `ExecutionCost` | §3.1 | A | none | new |
| R-18 | `attempts?` is `unknown[]` | §3.1 | A array only; elements opaque, no recursive schema | none | new |
| R-19 | `producerClaims` strict `{checkerId,checkerVersion,claims}` | §3.1; §11.1 `producer-claims/1` | A shape; B tuple uniqueness/consistency | none | new |
| R-20 | `limitations` is `Limitation[]` (`{code:string,detail?:string}`) | §3.1; §14 | A shape; B/C mandatory codes | `Limitation` in `fer-types.ts:100` | reuse type; new validator |

### 2.2 `OutputLimitEvidence` (§9)

| ID | Requirement | Contract | Level | Current code | E1b disposition |
| --- | --- | --- | --- | --- | --- |
| R-21 | Exact keys: `maxOutputBytes`, `artifactBytes`, `maxStdoutBytes`, `stdout`, `maxStderrBytes`, `stderr`, `enforcement` | §9 | A | none | new |
| R-22 | `enforcement` ∈ `adapter\|provider\|both\|unsupported`; `unsupported` → `output-limit/1` FAIL | §9; §11.0 | A enum; B FAIL | none | new |
| R-23 | Evidence maxima equal request limits | §9 | B | none | out of E1b |
| R-24 | `artifactBytes` = sum of unique `receipt.outputs[].bytes`; ≤ `maxOutputBytes`; overflow/fractional/negative/unsafe → FAIL | §9 | B | none | out of E1b |
| R-25 | `stdout`/`stderr` strict `StreamLimitEvidence`: `retainedBytes`, `observedBytes`, optional `providerTotalBytes`, `completeness` | §9 | A shape | none | new |
| R-26a | `providerTotalBytes`: explicit `null` is never a permitted wire value | §9 SA-02 Option A | **A** (unambiguous: type-level rejection; §11.0 does not classify `null`) | none | new |
| R-26b | `providerTotalBytes`: non-number JSON type (string/boolean/object/array) | §9 SA-02 Option A | **A** (JSON type mismatch) | none | new |
| R-26c | `providerTotalBytes`: negative, fractional or unsafe-integer number | §9 step (1) "strict schema/type parse … non-integer/unsafe"; §11.0 "retained/observed/providerTotalBytes local safe-integer/range/consistency" | **Irreducible A vs B conflict** — neither side may be chosen silently | none | blocked by **B-3**; owner decision |
| R-26d | `providerTotalBytes`, when present, `>= observedBytes` | §9 step (2) range checks; §11.0 local range predicate | **B** (both readings classify the relation as a predicate) | none | out of E1b |
| R-26e | Absence matches only absence; present matches only the same number | §9 equality rules | **B** local; **C** for equality with trusted `ProviderStreamEvidence` | none | out of E1b |
| R-27 | `retainedBytes`/`observedBytes`: non-negative integer domain; `retainedBytes` ≤ budget; `observedBytes` ≥ `retainedBytes` | §9; §11.0 | **Irreducible A vs B conflict** for the integer/non-negative domain (IC-1); **B** for the range relations | none | domain blocked by **B-3**; ranges out of E1b |
| R-28 | `completeness` union: `provider_reported` / `adapter_enforced` / `unknown`, exact payload fields and enums | §9 | A | none | new |
| R-29 | `provider_reported` resolves trusted `ProviderStreamEvidence`, checks digest/subject/provenance/payload | §9; §11.0 | C | none | out |
| R-30 | `adapter_enforced` only `value:'truncated'`, `reason:'adapter_budget'`, `limitBytes`; local truncation predicate | §9; §11.0 | A enums; B predicate | none | new enums; predicate out |
| R-31 | `unknown` completeness adds `fer.integrity.stream-completeness-unknown` and makes `output-limit/1` INCOMPLETE | §9; §11.0 | B local | M0 stream limitation not modeled | out; later M0 input |
| R-32 | Malformed local `outputLimits` evidence → `output-limit/1` FAIL | §11.0 | **A** for shape errors; **irreducible A vs B** for the integer/non-negative domain of `providerTotalBytes`/`retainedBytes`/`observedBytes` (IC-1); **B** for range/consistency. `limitBytes` and `max*Bytes` have no stated integer/safe domain and are not part of IC-1. | none | partially blocked by **B-3** |

### 2.3 Cleanup, termination and evidence (§8, §8.1)

| ID | Requirement | Contract | Level | Current code | E1b disposition |
| --- | --- | --- | --- | --- | --- |
| R-33 | `TerminationResult` is a `cleanup`-discriminated union with `evidence`, optional `providerStatus`, optional `limitations` | §8 | A | M0 models outcomes only, not evidence | new |
| R-34 | Canonical evidence-kind inventory is complete and consistent (5 confirmed, 4 unknown, `teardown_failed`, 2 not-attempted) | §8.1 SA-07 table | A inventory | none | new |
| R-35 | `not_attempted` is valid only for `not_created`/`preflight_failed`; a v0.2 receipt containing it is structurally invalid and rejected entirely | §3.1; §8.1; §10.1 step 1 | A | M0 rejects via `structural` | new |
| R-36 | `ConfirmedEvidence` five variants with their exact fields | §8.1 | A shape; C resolution | none | new |
| R-37 | `UnknownEvidence` four variants with their exact fields | §8.1 | A | none | new |
| R-38 | `FailedEvidence` = `teardown_failed`; valid `teardown_failed` → cleanup failed | §8.1; §11.0 | A shape; B outcome | M0 `aggregateCleanup` predicate outcomes | new shape |
| R-39 | `CleanupSubject` union; a **confirmed absence** in a receipt MUST use `provider_resource`, never `execution_lookup` | §7; §8.1; §11.0 `cleanup/1` | A union shape; **B subject-kind FAIL** | none | new; B out of E1b |
| R-40 | `RegistryRef` shape `{registryId,registryVersion,entryType,entryId,entryDigest}`; `entryType` must be `absence_policy` for absence evidence | §2.1; §8.1 | A shape; **A or B `entryType`?** | none | new; ambiguity **N-6** |
| R-41 | `policyRef` encodes `registryId@version#entryId` | §8.1 | A string; B syntax | none | new; ambiguity **N-7** |
| R-42 | `responseDigest`, `policyDigest`, `destructionObservationDigest`, `bindingDigest` are `Digest` | §3.1; §8.1 | A syntax; C recomputation/comparison | E1a Digest | new fields |
| R-43 | `observations` is `AbsenceObservation[]`; visibility `minProbes`/window/order/policy binding | §8.1 | A shape; C counts/window | none | new shape |
| R-44 | R7-05: confirmation solely from caller `providerResponses` → `unknown` + `provider-response-unauthenticated` + `cleanup-unconfirmed` | §8.1; §10.1 step 5 | B/C (needs VerificationInput) | M0 `providerResponsesOnly` already models it | out of E1b |
| R-45 | Receipt cleanup claim vs evaluated evidence: §10.1 step 6 table | §10.1 step 6 | B | M0 `aggregateCleanup` implements it | out of E1b |
| R-46 | Duplicate destruction `observationId` → FAIL; carried destruction digest mismatch → FAIL | §8.1; §11.0 | B but needs `VerificationInput` / digest | none | out of E1b |
| R-47 | Trusted registry policy/shape/schema/conformance/status, provenance, payload equality, validator execution | §8.1; §11.0 | C | M0 takes admission conditions only | out of E1b |

### 2.4 Ingress mechanics

| ID | Requirement | Contract | Level | Current code | E1b disposition |
| --- | --- | --- | --- | --- | --- |
| R-48 | Strict UTF-8 (no lossy decode), JSON grammar only, duplicate keys rejected, non-finite numbers rejected | §11.4 (applied to producer input by §10.1 step 1) | A | `strict-json.ts:330 parseStrictJson` | **reuse unchanged** |
| R-49 | Byte/depth caps enforced before parsing; hard ceilings not call-site raisable | implementation boundary (E1a precedent) | A | `strict-json.ts` options | reuse |
| R-50 | Any structural failure rejects the entire producer input: no `VerificationReport`, no verdict, no ledger append | §10.1 step 1; §2.1 SA-08 first row | A | M0 `validateEvaluationInput` rejects on `structural` invalid | align; no M0 change |
| R-51 | `VerifierContext` is not parsed or validated here | §2.1 SA-08 | A boundary | M0 takes admission conditions separately | no change |
| R-52 | E1b performs no digest computation, no JCS, no canonicalization, no registry resolution | task constraints; §3.1.1 deferred | A boundary | `fer-report.ts` canonicalization is report-only | no reuse for receipt |

---

## 3. Dependency map of `ExecutionReceipt`

Only receipt-reachable types. §2.1/§8.1 registry payload types (`AbsencePolicy`, `ResponseShape`, `EvidenceArtifact`, `EvidenceProvenance`, `RegistrySnapshot`, `VerifierContext`, `ProviderStreamEvidence`, `ProviderDestructionObservation`, `ProviderResourceBinding`) are **not** reachable from the receipt type and are out of E1b.

```text
ExecutionReceipt (§3.1)
├─ contractVersion: '0.2'                         §2
├─ ferVersion: FerVersion                        §2
├─ requestDigest: Digest ────────────────────────┐
├─ executionId, taskId, policyVersion: string    │
├─ status: 'completed'|'failed'|'timed_out'|'cancelled'
├─ actualPlacement: ActualPlacement              │  §3.1
│  ├─ provider: string                          │
│  ├─ slug: string                              │
│  ├─ providerApiVersion: string                │
│  └─ configurationDigest?: Digest ──────────────┤
├─ providerExecutionId: string                  │
├─ capabilityDigest: Digest ────────────────────┤
├─ createdAt: string                            │
├─ startedAt?, endedAt?, endReason?: string      │
├─ exitCode?: number                            │
├─ durationMs?: number                          │
├─ egress: EgressPolicy                         │  §3.1/§4
│  ├─ {mode:'deny_all'}                         │
│  ├─ {mode:'allow_all'}                        │
│  └─ {mode:'allowlist'; destinations:string[]} │
├─ inputDigests: Record<string, Digest> ─────────┤
├─ outputs: ArtifactRef[]                       │  §3.1
│  └─ ArtifactRef {id,path,digest:Digest,bytes:number,mediaType}
├─ outputLimits: OutputLimitEvidence            │  §9
│  ├─ maxOutputBytes: number                    │
│  ├─ artifactBytes: number                     │
│  ├─ maxStdoutBytes: number                    │
│  ├─ stdout: StreamLimitEvidence               │
│  │  ├─ retainedBytes: number                  │
│  │  ├─ observedBytes: number                  │
│  │  ├─ providerTotalBytes?: number            │
│  │  └─ completeness: StreamCompletenessEvidence
│  │     ├─ {kind:'provider_reported'; value:'complete'|'truncated';
│  │     │   providerEvidenceId:string; providerEvidenceDigest:Digest}
│  │     ├─ {kind:'adapter_enforced'; value:'truncated';
│  │     │   reason:'adapter_budget'; limitBytes:number}
│  │     └─ {kind:'unknown'; reason:'no_provider_length'|
│  │         'no_provider_statement'|'unverifiable'}
│  ├─ maxStderrBytes: number                    │
│  ├─ stderr: StreamLimitEvidence  (same shape) │
│  └─ enforcement: 'adapter'|'provider'|'both'|'unsupported'
├─ cleanup: ReceiptCleanupResult                │  §8/§8.1
│  = TerminationResult & {cleanup:'confirmed'|'unknown'|'failed'}
│  ├─ confirmed → ConfirmedEvidence
│  │  ├─ provider_confirmed_destruction {providerExecutionId, bindingDigest:Digest,
│  │  │   providerApiVersion, destructionObservationId, destructionObservationDigest:Digest, observedAt}
│  │  ├─ provider_confirmed_absent {subject:CleanupSubject, registryRef:RegistryRef,
│  │  │   policyRef, policyDigest:Digest, providerApiVersion, responseDigest:Digest, observedAt}
│  │  ├─ documented_synchronous_deletion {providerExecutionId, registryRef, policyRef,
│  │  │   policyDigest, providerApiVersion, responseDigest, observedAt}
│  │  ├─ documented_absent {subject, registryRef, policyRef, policyDigest,
│  │  │   providerApiVersion, responseDigest, observedAt}
│  │  └─ observed_absent_after_termination {providerExecutionId, registryRef, policyRef,
│  │      policyDigest, providerApiVersion, observations:AbsenceObservation[]}
│  ├─ unknown → UnknownEvidence
│  │  ├─ ambiguous_404 {subject, observedAt, operation:'delete'|'lookup'|'inspect', detail}
│  │  ├─ insufficient_absence {subject, observedAt, detail}
│  │  ├─ teardown_unknown {providerExecutionId?, observedAt, detail}
│  │  └─ ownership_unverified {subject, observedAt, detail}
│  ├─ failed → teardown_failed {providerExecutionId, observedAt, detail}
│  ├─ not_attempted → NotAttemptedEvidence   ← FORBIDDEN in receipt
│  │  ├─ preflight_validation {detail}
│  │  └─ not_created {reason:'adapter_confirmed_no_resource'|
│  │      'provider_rejected_before_resource'; policyRef?}
│  ├─ providerStatus?: AdapterStatus           │  §3.1
│  │  ├─ state: 'provisioning'|'running'|'completed'|'failed'|'timed_out'|'cancelled'
│  │  ├─ startedAt?, endedAt?, endReason?: string
│  │  ├─ cost?: ExecutionCost
│  │  └─ attempts?: unknown[]
│  └─ limitations?: Limitation[]
├─ cost?: ExecutionCost                        │  §3.1
│  ├─ estimatedMicroUsd: number
│  ├─ hourlyMicroUsd?: number
│  └─ rateCardVersion?: string
├─ attempts?: unknown[]                        │
├─ producerClaims: ProducerClaims              │  §3.1
│  ├─ checkerId, checkerVersion: string
│  └─ claims: [ExitCodeClaim, EgressClaim]
│     └─ {checkId:'fer.claim.exit-code'|'fer.claim.egress-policy',
│         outcome:'PASS'|'FAIL'|'UNSUPPORTED'|'NOT_EVALUATED', detail?:string}
└─ limitations: Limitation[]                   │  §14
   └─ {code:string, detail?:string}

Digest            = `sha256:${string}`  (exactly 64 lowercase hex)   §3.1
CleanupSubject    = {kind:'provider_resource'; providerExecutionId:string}
                  | {kind:'execution_lookup'; executionId:string}    §7
RegistryRef       = {registryId, registryVersion,
                     entryType: RegistryEntryType,
                     entryId, entryDigest: Digest}                    §2.1
AbsenceObservation= {observedAt:string, responseDigest:Digest}      §8.1
Limitation        = {code:string, detail?:string}                    §14
```

**Closure size:** 1 root + 12 direct field types + 8 nested unions/records. It does not pull in `ExecutionRequest`, `ProviderCapabilities`, `VerifierContext`, `EvidenceProvenance` or any registry payload.

---

## 4. Cleanup × evidence compatibility matrix

### 4.1 Matrix (48 cells)

`LEGAL` = accepted structurally in a receipt; `REJECT` = structural rejection (branch/evidence mismatch); `FORBIDDEN` = valid `TerminationResult` for other outcomes but structurally forbidden in a receipt (§3.1, §8.1, §10.1 step 1).

| `cleanup` ↓ / evidence → | `provider_confirmed_destruction` | `provider_confirmed_absent` | `documented_synchronous_deletion` | `documented_absent` | `observed_absent_after_termination` | `ambiguous_404` | `insufficient_absence` | `teardown_unknown` | `ownership_unverified` | `teardown_failed` | `preflight_validation` | `not_created` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `confirmed` | LEGAL | LEGAL | LEGAL | LEGAL | LEGAL | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT |
| `unknown` | REJECT | REJECT | REJECT | REJECT | REJECT | LEGAL | LEGAL | LEGAL | LEGAL | REJECT | REJECT | REJECT |
| `failed` | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | LEGAL | REJECT | REJECT |
| `not_attempted` | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | REJECT | **FORBIDDEN** | **FORBIDDEN** |

Totals: 10 accepted · 2 forbidden · 36 cross-family rejected.

### 4.2 Test cases for a future E1b PR

| ID | Case | Expected |
| --- | --- | --- |
| E1B-CL-P01…P05 | One minimal valid receipt per `ConfirmedEvidence` kind | accepted; evidence kind preserved exactly |
| E1B-CL-P06…P09 | One per `UnknownEvidence` kind | accepted |
| E1B-CL-P10 | `failed` + `teardown_failed` | accepted |
| E1B-CL-P11 | `providerStatus` and `limitations` present on each family | accepted; no interpretation |
| E1B-CL-R01 | `not_attempted` + `preflight_validation` | rejected: `cleanup-not-attempted` |
| E1B-CL-R02 | `not_attempted` + `not_created` | rejected: `cleanup-not-attempted` |
| E1B-CL-X01 | Enumerate all 48 cells programmatically | exactly 10 accepted, 2 not-attempted rejected, 36 mismatch rejected |
| E1B-CL-S01 | `cleanup` missing / null / non-string / unknown value | rejected |
| E1B-CL-S02 | `evidence` missing / null / non-object | rejected |
| E1B-CL-S03 | Evidence missing each required field (per kind) | rejected |
| E1B-CL-S04 | Evidence with an extra field | rejected |
| E1B-CL-S05 | Cleanup branch with an extra field (e.g. `cleanup:'not_attempted', reason:…`) | rejected |
| E1B-CL-S06 | `providerStatus` wrong shape / unknown `state` / `cost` wrong shape | rejected |
| E1B-CL-S07 | `limitations` non-array / entry non-object / `code` non-string | rejected |
| E1B-CL-S08 | `subject` missing payload, wrong discriminant, extra field | rejected |
| E1B-CL-B01 | `subject.kind:'execution_lookup'` on `provider_confirmed_absent` | **accepted by A** (B later FAILs); locked only after **B-1** |
| E1B-CL-B02 | `registryRef.entryType !== 'absence_policy'` | A or B per **N-6** |

---

## 5. Ambiguities that must not be resolved by guessing

Blocking = changes E1b's accept/reject boundary or public API.

| ID | Ambiguity | Contract evidence | Why a guess is unsafe | Options | Blocking |
| --- | --- | --- | --- | --- | --- |
| **B-1** | Required-field/JSON-type validation vs value predicates. For `providerExecutionId`: presence and `string` type are clear A; **non-empty** is claimed by both sides. For `actualPlacement`: presence/shape/type are clear A; §11.1's non-empty `provider`/`slug` and completeness are B; cross-field equality is B/C. §3.1's "`actualPlacement` is non-empty" has no defined meaning for an object and is not a basis for making `provider`/`slug` structural. | §3.1 type block and "`providerExecutionId` and `actualPlacement` are non-empty when present"; §11.0 `task-binding/1` row (independent); §11.1 `task-binding/1` ("`providerExecutionId` non-empty; `actualPlacement.provider`/`slug` non-empty"); §10.1 step 1 | Presence/type is unambiguous. For `providerExecutionId`, the non-empty constraint is a genuine §3.1 vs §11.1 conflict: A rejection means no report and suppresses the B `FAIL`; A acceptance defers it. `actualPlacement.provider`/`slug` have only the §11.1 predicate, so they stay B. | (a) A validates presence/type only, non-empty stays B; (b) A rejects empty, B still evaluates the remaining predicates; (c) owner writes a field-by-field boundary | **Yes** |
| **B-2** | `contractVersion` by case: (i) missing; (ii) wrong JSON type (`null`, number, boolean, object, array); (iii) exactly `'0.2'`; (iv) well-formed non-`'0.2'` string (`'0.1'` legacy, `'0.3'`/`'0.2.1'` unknown); (v) `'0.2'` but a v0.2.1 receipt missing v0.2.3.3.11 required fields. | §2 (`ContractVersion = '0.1' \| '0.2'`); §11.1 `contract/1` ("any unknown field/version → FAIL"); §10.1 step 1 (strict schema rejects); §15 (legacy v0.1 path; "v0.2.1 receipts … MUST be rejected as `FAIL`/`INCOMPLETE`") | (i)–(ii) are structural. (iii) is the normal path. For (iv), `'0.1'` belongs to a legacy path E1b does not own, while §11.1 says `FAIL` and §10.1 says reject. For (v), strict schema rejects missing required fields, but §15 describes a `FAIL`/`INCOMPLETE` report. One blanket rule for every non-`'0.2'` value would conflate these cases. | (a) A rejects only (i)–(ii); route `'0.2'` to E1b, `'0.1'` to legacy, and leave other well-formed strings to an owner decision; (b) A rejects every non-`'0.2'` value; (c) A accepts any string and lets `contract/1` FAIL | **Yes** |
| **B-3** | Numeric `outputLimits` fields with a stated integer/safe domain (`providerTotalBytes`, `retainedBytes`, `observedBytes`): (i) explicit `null`; (ii) non-number JSON type; (iii) negative, fractional or unsafe-integer number; (iv) range relation (`providerTotalBytes < observedBytes`, `retainedBytes > budget`); (v) absence-vs-present equality. `limitBytes` and the `max*Bytes` maxima have no stated integer/safe domain and are not part of this conflict. | §9 SA-02 Option A ("wire schema permits … finite non-negative safe integer … Explicit `null`, strings, booleans, negative, fractional, unsafe-integer … MUST be rejected at strict schema validation before digest verification"); §9 validation order steps (1)–(2); §11.0 `output-limit/1` independent predicates ("local safe-integer/range/consistency") | (i)–(ii) are plain type failures and §11.0 does not claim them. (iii) is genuinely double-classified: §9 puts it in strict schema, §11.0 in an independent predicate. (iv)–(v) are range/equality and both readings treat them as predicates. Assigning (iii) to B silently reverses §9; assigning it to A silently reverses §11.0. | (a) A: (i)–(ii); irreducible conflict (iii) recorded for the owner; B: (iv)–(v); (b) A: (i)–(iii) following §9; (c) A: (i)–(ii), B: (iii)–(v) following §11.0 | **Yes** |
| N-1 | Explicit `null` for optional receipt fields (`startedAt`, `endedAt`, `configurationDigest`, `cost`, `attempts`, `providerStatus`, `limitations`, …) | §3.1 does not state it; §4 states it for requests; §9 states it for `providerTotalBytes` | Only three places state the null rule. Rejecting all nulls is a plausible but unstated generalization. | (a) reject all explicit null (strict); (b) treat as absent; (c) reject only where stated | No (recommend a) |
| N-2 | `producerClaims.claims` tuple: exact length 2, positional `[exit, egress]`, duplicate checkId | §3.1 tuple; §3.1.1 fixed tuple order; §11.1 "exactly two unique claims" | Positional enforcement and uniqueness may belong to `producer-claims/1`, not ingress. | (a) A: exactly 2 objects with valid claim shape; B: uniqueness/order; (b) A enforces position too | No |
| N-3 | `ArtifactRef` in receipt: is `bytes` non-negative integer structural? Is `path` subject to §4/§5 path invariants? Are `id`/`mediaType` non-empty? | §3.1 type; §9 rules; §4 invariants are request-scoped | §9 says bytes violations are `FAIL`; §11.3 O-08 compares metadata. Applying request path rules to receipt outputs is not stated. | (a) A: JSON types only; B: §9 domains (same conflict class as IC-1); no invented path rules; (b) reuse request invariants | No |
| N-4 | `EgressPolicy` in receipt: empty allowlist / empty destination / duplicates | §4 (request invariants); §3.1.1 (duplicates at ingress); §11.1 `egress-policy/1` | Duplicates are explicitly ingress-invalid, but the other two are only request rules. | (a) A rejects only duplicates; B compares set to request; (b) inherit all §4 rules | No |
| N-5 | Numeric domains with no stated predicate: `exitCode`, `durationMs`, `cost.*`, `AdapterStatus.*`, `limitBytes`, `max*Bytes` | §3.1/§9/§7 give types and some rules only | Inventing integer/non-negative rules would create false rejections or false FAILs. | (a) A accepts finite JSON numbers; no B predicate until specified; (b) owner supplies domains | No |
| N-6 | `registryRef.entryType` must be `absence_policy`: structural (A) or predicate (B)? | §8.1 rule | It is a value constraint on a union field; §11.0 does not list it. | (a) A; (b) B | No |
| N-7 | `policyRef` encoding syntax `registryId@version#entryId`: validate? | §8.1 | The format is described by example, not a grammar. | (a) A string only; B later if owner defines a grammar; (b) define a grammar now | No |
| N-8 | `observations` structural minimum / duplicates / ordering | §8.1 visibility rules are policy-dependent | `minProbes` lives in the policy (C), so a structural minimum would be invented. | (a) A accepts any array of well-formed entries; C checks counts | No |
| N-9 | Rejection API shape and error taxonomy: no FER wire error is defined for a rejected receipt (only `PreflightFailedOutcome` for requests) | §10.1 step 1; §2.1 SA-08 row 1; §3 | Inventing a FER outcome/code would be a normative claim. E1b needs *some* result type. | (a) internal experimental `ReceiptRejection` (no FER wire object, no new FER code); (b) reuse `PreflightError` (wrong: request-shaped) | No (recommend a) |
| N-10 | Canonicalization at ingress: does E1b return wire order or §3.1.1-normalized arrays? | §3.1.1 | §3.1.1 is required before digest; E1b does no digest. Returning normalized arrays would be a mutation; returning raw order pushes work to E2. | (a) E1b returns raw order, canonicalization is a separate pure function in E2; (b) E1b canonicalizes | No |
| N-11 | `providerStatus` / cleanup `limitations` semantics: claims? validated? ignored? | §8 type; §10.1 step 6; §11.0 | No predicate reads `providerStatus`; limitations are producer claims. Treating them as trusted would violate §10.1 step 8. | (a) A shape only; never trusted; (b) owner defines predicates | No |
| N-12 | `ferVersion` "when present": receipt type marks it required; §2 says "when present" | §2; §3.1 | Required-vs-optional changes the missing-field test. | (a) required (type wins); (b) optional | No |

### 5.1 Irreducible normative conflicts (recorded, not resolved)

These are cases where two normative statements assign different failure modes to the same input. E1b MUST NOT pick one silently. Each remains blocked until the owner records a decision.

| ID | Input | Statement 1 | Statement 2 | Consequence | Required owner decision |
| --- | --- | --- | --- | --- | --- |
| **IC-1** | Integer/non-negative domain of `providerTotalBytes`, `retainedBytes`, `observedBytes`: negative, fractional or unsafe-integer | §9 SA-02: "MUST be rejected at strict schema validation before digest verification"; §9 `retainedBytes`/`observedBytes` MUST be non-negative integers | §11.0: "local safe-integer/range/consistency" is an independent `output-limit/1` predicate | Structural rejection (no report) vs check `FAIL` (report) | Choose A or B and record the deviation from the other clause. Explicit `null` and non-number types are not part of this conflict: they are A. Range relations are B under both readings. `limitBytes` and `max*Bytes` are outside IC-1: the contract states no integer/safe domain for them. |
| **IC-2** | (a) `contractVersion` is a well-formed unsupported string; (b) `contractVersion:'0.2'` but a v0.2.1 receipt is missing v0.2.3.3.11 required fields | §11.1 `contract/1`: version/field mismatch → `FAIL`; §15: v0.2.1 receipts "MUST be rejected as `FAIL`/`INCOMPLETE`" | §10.1 step 1: structural producer-input failure rejects entirely (no report) | No report vs `FAIL`/`INCOMPLETE` report | Decide routing by version: `'0.2'` → E1b; `'0.1'` → legacy path (not E1b); unknown string and v0.2.1-shape → choose rejection or report. |
| **IC-3** | Empty `providerExecutionId` | §3.1: "`providerExecutionId` and `actualPlacement` are non-empty when present" (type-section requirement) | §11.0/§11.1 `task-binding/1`: non-empty is a context-independent predicate | Structural rejection vs check `FAIL` | Confirm whether §3.1's sentence is a schema constraint or descriptive prose; if prose, non-empty stays B. `actualPlacement.provider`/`slug` are not in this conflict: §3.1 states nothing about them, and §11.1's non-empty rule for them is B. |

---

## 6. Proposed module architecture and public API

### 6.1 Modules (future E1b PR; nothing created now)

| File | Contents | Imports allowed |
| --- | --- | --- |
| `src/experimental/wire/primitives.ts` | Extracted, behavior-preserving leaf checks and problem collector from E1a: `isRecord`, `checkExactKeys`, `checkString`, `checkNumber`, `checkArray`, `checkObject`, `checkDigest`, `addProblem`, `Problems` | `strict-json.ts` types only |
| `src/experimental/wire/receipt-types.ts` | `ExecutionReceipt`, `ActualPlacement`, `ExecutionCost`, `AdapterStatus`, `ProducerClaims`/`ExitCodeClaim`/`EgressClaim`, `FerVersion`; re-export `ArtifactRef`, `EgressPolicy`, `Digest` from E1a | E1a wire types, `fer-types.ts` `Limitation` |
| `src/experimental/wire/receipt-cleanup.ts` | `TerminationResult` full union (§8, including `not_attempted` for other outcomes), `ReceiptCleanupResult`, all evidence unions, `CleanupSubject`, `RegistryRef`, `AbsenceObservation`; `classifyReceiptCleanup` matrix function | `receipt-types.ts` |
| `src/experimental/wire/receipt-output-limits.ts` | `OutputLimitEvidence`, `StreamLimitEvidence`, `StreamCompletenessEvidence` + structural check | `receipt-types.ts` |
| `src/experimental/wire/receipt.ts` | `validateExecutionReceipt`, `parseExecutionReceipt`, rejection types | `strict-json.ts`, `primitives.ts`, all above |
| `src/experimental/wire/index.ts` | add receipt exports | existing |

`execution-request.ts` would only swap its private helpers for `primitives.ts` in a **separate, no-behavior-change refactor**; its tests must stay identical and green. If the owner refuses that refactor, E1b duplicates the helpers and the design records the drift risk.

### 6.2 Public API (proposed; not implemented)

```ts
export type ReceiptValidationPhase = 'strict-schema' | 'cleanup-legality'

export type ReceiptProblemCode =
  | 'receipt-not-object' | 'unknown-field' | 'missing-field' | 'null-not-allowed'
  | 'type-mismatch' | 'contract-version' | 'invalid-discriminant' | 'digest-invalid'
  | 'unicode-invalid' | 'cleanup-not-attempted' | 'cleanup-evidence-mismatch'
  | 'cleanup-evidence-unknown' | 'provider-total-null'

export type ReceiptProblem = {
  phase: ReceiptValidationPhase
  code: ReceiptProblemCode
  path: string          // JSONPath-like: $.cleanup.evidence.kind
  detail: string
}

export type ExecutionReceiptRejection = {
  phase: ReceiptValidationPhase
  detail: string
  problems: ReceiptProblem[]
  executionId?: string  // echoed only when a well-formed string is present
}

export type ExecutionReceiptValidationResult =
  | { ok: true; receipt: ExecutionReceipt }
  | { ok: false; rejection: ExecutionReceiptRejection }

export type ExecutionReceiptIngressResult =
  | { ok: true; receipt: ExecutionReceipt }
  | { ok: false; stage: 'json'; problem: StrictJsonProblem }
  | { ok: false; stage: 'receipt'; rejection: ExecutionReceiptRejection }

export function validateExecutionReceipt(value: unknown): ExecutionReceiptValidationResult
export function parseExecutionReceipt(
  bytes: Uint8Array,
  options?: { maxBytes?: number; maxDepth?: number },
): ExecutionReceiptIngressResult
```

**Hard API properties:**
- no `VerificationReport`, `verdict`, `cleanupVerdict`, `ledger` or provider type appears in the result;
- no digest, registry, trust or provenance function is reachable;
- `ok:true` means *structurally well-formed*, never "conformant" or "verified";
- no mutation of input, no defaults, no canonicalization, deterministic problem order.

### 6.3 M0 integration point (no M0 change needed)

M0 already models exactly the step-1 boundary:

```ts
// fer-evaluator.ts:129
type CleanupEvaluationInput = {
  structural: 'valid' | { invalid: string }   // ← E1b's cleanup classification
  independent: CheckOutcome
  evidence?: CleanupEvidenceOutcome
  receiptClaim: CleanupEvidenceOutcome       // ← receipt.cleanup.cleanup
  ...
}
```

E1b can supply `structural` and `receiptClaim`; predicate/evidence fields are filled only by the later B/C stages. M0's `validateEvaluationInput` already turns `structural` invalid into `producer-input-rejected` with no report, matching §10.1 step 1.

---

## 7. Acceptance criteria

### 7.1 Positive (future E1b PR)

1. One minimal valid receipt accepted for each of the 10 receipt-legal cleanup kinds.
2. All optional receipt fields present, each egress mode, each completeness kind, `providerTotalBytes` absent and present → accepted.
3. Valid UTF-8 bytes through `parseExecutionReceipt` equal `validateExecutionReceipt(JSON.parse(...))` for the same document.
4. Full 48-cell matrix test: 10 accepted, 2 not-attempted rejected, 36 cross-family rejected.
5. Unknown fields rejected at every object level (top level, placement, output limits, stream evidence, completeness, cleanup branch, each evidence kind, subject, registry ref, observations, provider status, cost, producer claims, each claim, limitations).
6. Explicit `null` rejected for every optional field (if N-1 = a).
7. Duplicate `egress.allowlist.destinations` rejected at ingress (§3.1.1).
8. No input mutation; repeated calls give identical results; no I/O, no clock, no randomness.
9. Import graph of receipt modules contains no provider, lifecycle, ledger, verifier, evaluator, report, MVP, v0.1 contract module.
10. Existing E1a/M0 tests unchanged and green; `bun run typecheck` green.
11. No `VerificationReport`/verdict type is constructible from the E1b API.
12. A structurally valid receipt with arbitrary but syntactically valid digests is accepted (proves no digest computation).
13. A receipt whose `registryRef` names an unknown registry is accepted (proves no registry resolution).
14. Rejection problems are path-addressed and deterministically ordered.

### 7.2 Negative

1. Non-object (`null`, array, string, number, boolean) → rejected.
2. Each missing required top-level field → rejected.
3. `contractVersion`: missing / `null` / non-string → rejected at A. `'0.1'` is a defined legacy wire version and belongs to the legacy path, not the E1b v0.2 parser; `'0.3'`/`'0.2.1'` are unknown wire values whose rejection-vs-`contract/1 FAIL` mode is IC-2, pending **B-2**. No failure mode is asserted for them before the decision.
4. Invalid `Digest` (uppercase hex, 63/65 hex, missing prefix, non-hex, non-string) → rejected wherever a Digest is declared.
5. Unknown `status`, `enforcement`, completeness kind, evidence kind, claim checkId/outcome, cleanup value → rejected.
6. `cleanup:'not_attempted'` with either not-attempted evidence → rejected.
7. Every cross-family cleanup/evidence pair → rejected.
8. Evidence missing a required field, carrying an extra field, or with a wrong JSON type → rejected.
9. `providerTotalBytes`: `null` or a non-number → rejected at A; negative/fractional/unsafe is blocked by **B-3** (IC-1) and must not be asserted as either rejection or `FAIL` until decided; `< observedBytes` is a B predicate.
10. `producerClaims` with 0/1/3 entries, non-object entries, unknown checkId/outcome, extra key → rejected per **N-2**.
11. `limitations` non-array / entry non-object / `code` non-string / extra key → rejected.
12. `providerStatus`/`cost` wrong shape or unknown enum → rejected.
13. `outputs` non-array, entry non-object, missing ArtifactRef field → rejected.
14. `inputDigests` value non-Digest → rejected.
15. Duplicate JSON object keys, invalid UTF-8, non-finite number, oversized or over-deep document → rejected by `parseStrictJson`.
16. No rejection path returns a partially validated receipt.

### 7.3 Boundary locks (only after the owner decision)

These assert that A does **not** overreach into B. Each is locked only after its governing decision; the parenthesized option is shown where it matters.

- empty `providerExecutionId` → this is the only B-1 lock: under B-1(a) accepted by A, later `task-binding/1` FAIL; under B-1(b) rejected at A;
- duplicate `outputs[].id`/`path` → accepted by A, later O-02 FAIL (O-02 is unambiguously B);
- `outputLimits.maxOutputBytes ≠ request.limits.maxOutputBytes` → accepted by A, later `output-limit/1` FAIL (range/consistency is B under both readings);
- `ferVersion:'0.2'` → accepted by A, later `contract/1` FAIL (§11.1 assigns semver to the check; §3.1 makes no structural claim);
- non-ISO `createdAt` → accepted by A, later `lifecycle/1` FAIL;
- `subject.kind:'execution_lookup'` → accepted by A, later `cleanup/1` FAIL;
- `registryRef.entryType:'policy_status'` → accepted by A if N-6 = b;
- `providerTotalBytes < observedBytes` → accepted by A, later `output-limit/1` FAIL;
- an `attempts` element with arbitrary keys/nesting → accepted: opaque `unknown` payload, never recursively schema-validated.

---

## 8. Exclusions and risks

### 8.1 Explicit exclusions

- No `ExecutionReceipt` validator implementation, no `VerificationInput`, no `VerifierContext`.
- No digest computation, no JCS, no canonicalization, no `receiptDigest`/`reportDigest`.
- No trust, registry, provenance, policy, response-shape, schema-validator or attestation work.
- No provider, Sandcovery/E2B, PAP, DSH or federation integration.
- No change to the v0.1 verifier (`src/verifier.ts`), v0.1 contract (`src/contract.ts`), or M0/M1/M2 runtime.
- No change to tests or the pinned contract.
- No resolution of IC-1, IC-2 or IC-3 by E1b: they are recorded for the owner, not decided in code.
- No claim of normative conformance; the contract remains `DRAFT / NOT NORMATIVE`.

### 8.2 Risks

| Risk | Consequence | Mitigation |
| --- | --- | --- |
| Over-validation at A | Suppresses independently evaluable FAILs; violates SA-09 | Record each case as an irreducible conflict (§5.1) and require an owner decision; boundary-lock tests |
| Under-validation at A | Accepts forbidden cleanup pairs; violates §10.1 step 1 | Explicit cleanup matrix and full 48-cell test |
| Silent ambiguity resolution | Two implementations diverge on the same fixture | Ambiguity register (§5) with owner sign-off before code |
| Reusing the v0.1 `ExecutionReceiptSchema` | Wrong contract fields and semantics | Keep E1b experimental and independent; no import from `src/contract.ts` |
| Helper duplication with E1a | Two validators drift | Extract `primitives.ts` with an unchanged-behavior refactor |
| Treating `providerStatus`/receipt `limitations` as trusted | Producer claims override evaluated evidence | A validates shape only; never reads them as outcomes |
| Deferring canonicalization | E2 digest work needs a rework of E1b output | N-10 decision; keep canonicalization a separate pure function |
| Generated fixtures become self-fulfilling | Tests prove only implementation agreement | Matrix-driven and contract-derived fixtures; enumerate negative cases |
| TypeScript types mistaken for runtime validation | Malformed JSON passes at runtime | Every union discriminated and checked at runtime, as M0 does for `PredicateEvaluation` |
| Scope creep into B/C | E1b becomes an unapproved half-verifier | Module import rules and API type checks |

---

## 9. Recommendation

**No Implementation GO yet.** Request one owner decision covering the blocking items, then E1b can proceed as a bounded A-only slice.

| Decision | Recommendation | Why |
| --- | --- | --- |
| **B-1** structural vs predicate boundary | No default. A validates presence and JSON type. The **non-empty** rule for `providerExecutionId` is IC-3 and needs an owner decision: either A rejects (no report) or B produces `task-binding/1 FAIL`. `actualPlacement.provider`/`slug` non-empty and cross-field equality stay B/C. | §3.1 and §11.1 genuinely assign `providerExecutionId` non-empty to different levels; choosing either silently loses a contract-visible outcome. |
| **B-2** `contractVersion` | Do not reject every non-`'0.2'` value. A rejects missing/wrong-type only. Route `'0.2'` to E1b and `'0.1'` to the legacy path. Unknown well-formed strings and v0.2.1-shape receipts are IC-2: owner must choose no-report vs `FAIL`/`INCOMPLETE`. | §11.1, §15 and §10.1 give different answers for the same well-formed input; only a recorded decision can reconcile them. |
| **B-3** `outputLimits` domains | Do not assign all numeric domains to B. A: explicit `null` and non-number JSON types. IC-1 (negative/fractional/unsafe) remains unresolved: the owner must choose §9 strict-schema rejection or §11.0 independent predicate and record the deviation. B: range/consistency/equality. | §9 and §11.0 both speak normatively about the same values; silently choosing B reverses §9, silently choosing A reverses §11.0. |
| N-1 null policy | Reject explicit `null` everywhere | Consistent with §4/§9 strictness; documented as an experimental decision. |
| N-2 claims tuple | A: exactly two objects with valid claim shape; B: one-of-each and consistency | Keeps §11.1 `producer-claims/1` predicates out of ingress. |
| N-9 rejection API | Internal experimental `ExecutionReceiptRejection`; no FER wire error invented | The contract defines no receipt-rejection wire outcome. |
| N-10 canonicalization | Defer to E2 as a separate function | E1b does no digest; avoid mutating input. |

After that decision, the E1b implementation slice is: `receipt-types.ts` + `receipt-cleanup.ts` + `receipt-output-limits.ts` + `receipt.ts`, structural only, with the 48-cell matrix and the boundary-lock tests. Any inclusion of B predicates or C evidence requires a separate GO and a separate design.
