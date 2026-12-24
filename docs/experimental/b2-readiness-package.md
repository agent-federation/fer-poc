# B2 implementation readiness package

**Status:** READINESS PACKAGE · **B2 Implementation GO GRANTED (R10)** · **R8-pre ACCEPTED** · **R8-post ACCEPTED (CLOSED), 2026-12-24** · no schema, contract, M0 or runtime change in this document.
**Repository:** `agent-federation/fer-poc`, `main` @ `f7fcf40c5feb3a6a8d8a8a682c0343a8afff9955` (B2 implementation PR #52 at `bff2818`; R8-post technical evidence PR #54 at `f7fcf40`).
**Pinned contract:** FER execution contract `v0.2.3.3.11`, `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE` (unchanged; local copy sha256 `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`).
**Owner decisions:** `docs/experimental/b2-owner-decisions.md` (D1–D9, reproduced verbatim from PR #48 comment `8009488164`); **B2-R8 sequencing amendment accepted** (PR #50 comment `8012391247`); **B2-R8-pre accepted with B2-B08 clarification** (PR #51 comment `8012696920`); **B2-R10 Implementation GO granted** (PR #51 comment `8012697618`); **B2-R8-post owner acceptance recorded 2026-12-24** (`docs/experimental/b2-r8-post-evidence-reconciliation.md` §2).
**Design audit:** `docs/experimental/b2-design-audit.md`.
**Reconciliation memo:** `docs/experimental/b2-pre-go-gate-reconciliation.md`.
**Evidence tags:** **[FACT]** verified against the repository or the pinned contract copy; **[DESIGN RESOLUTION]** a choice made by this package to close a readiness criterion (not an owner decision and not contract text); **[ANALYSIS]** the author's reading; **[OPEN]** not closable by documentation.

---

## 1. Purpose and verdict

This document converts the accepted owner decisions D1–D9 into the design detail the B2 design audit left open: the A-level ingress boundary (R3), the per-predicate semantics (R5), the remaining design questions U5/U6/U8, the R8 test matrix, and the R6–R9 constraint confirmation.

[ANALYSIS] **Verdict: B2 IMPLEMENTATION MERGED (R10); R8-POST ACCEPTED (CLOSED) BY OWNER DECISION 2026-12-24.** R1–R7 and R9 are addressed by this package. R8 is split by the accepted owner decision **B2-R8** into **R8-pre** (accepted by the owner with the B2-B08 clarification, PR #51 comment `8012696920`) and **R8-post** (accepted by the owner on 2026-12-24 based on merged PR #52 implementation `bff2818` and PR #54 evidence `f7fcf40`; recorded in `docs/experimental/b2-r8-post-evidence-reconciliation.md` §2). R10 Implementation GO was granted separately by the owner (PR #51 comment `8012697618`); implementation merged in PR #52. Acceptance of R8-post was recorded after PR #52 merged and does not claim a pre-merge review.

---

## 2. Source baseline

| Artifact | Revision / state | Role |
| --- | --- | --- |
| `agent-federation/fer-poc` `main` | `f7fcf40` | Baseline (PR #54 merged; B2 implementation PR #52 at `bff2818`) |
| `docs/experimental/b2-design-audit.md` | merged in PR #48 | Inventory, R1–R10 criteria, open questions |
| PR #48 owner comment `8009488164` | created `2026-12-23T21:27:51Z` by `it-start` | D1–D9 decisions |
| `docs/experimental/b2-owner-decisions.md` | merged in PR #49 | Canonical verbatim record of D1–D9 |
| PR #50 owner comment `8012391247` | created `2026-12-23T23:07:40Z`; `B2-R8` accepted (PR #50 merged in `e0c58e9`) | Authority for the R8 split (§8.1) |
| PR #51 owner comment `8012696920` | `B2-R8-pre` ACCEPT WITH CLARIFICATION (PR #51 merged in `71b7e7c`) | Owner approval of the §7 matrix; mandatory B2-B08 canonical-ordering clarification |
| PR #51 owner comment `8012697618` | `B2-R10` Implementation GO GRANTED (PR #51 merged in `71b7e7c`) | Authority for B2 implementation; implementation only, not merge |
| PR #52 | B2 implementation merged in `bff2818` | B2 nine-predicate implementation, ingress, tests and docs |
| PR #54 | R8-post technical evidence merged in `f7fcf40` | B2-B24, B2-B02 and B2-B17 focused evidence tests; documentation updates |
| Owner Acceptance — B2 R8-post | **ACCEPTED (CLOSED), 2026-12-24**, recorded in `docs/experimental/b2-r8-post-evidence-reconciliation.md` §2 | Post-merge owner decision on merged implementation and evidence; not a pre-merge review |
| `docs/experimental/b2-pre-go-gate-reconciliation.md` | merged in PR #50 | R6/G2 scope conclusion and proposed R8 sequencing text (§2.3) |
| `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md` | pinned copy, sha256 verified | Contract text for every §/line citation |
| `src/experimental/predicates/**`, `src/experimental/fer-evaluator.ts` | B1/M0 baseline at `8ca781a`; B2 implementation at `bff2818`; M0 unchanged through `f7fcf40` | B1/M0 behaviour and merged B2 implementation |

---

## 3. R1 and R2 status

**R1 (inventory) — closed.** The B2 inventory is unchanged: `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06` (nine predicates; `b2-design-audit.md` §3.2).

**R2 (owner decisions) — closed.** D1–D9 are recorded verbatim in `b2-owner-decisions.md`. Their accepted options are D1=A, D2=A, D3=D, D4=A, D5=A, D6=C, D7=A, D8=A, D9=A. These are decision alternatives, not FER A/B/C validation levels. The record does not grant GO.

[DESIGN RESOLUTION] D3=D and D6=C delegate specification work rather than fully deciding it. This package specifies D3's field boundary in §4 and operationalizes D6 conservatively in §5.2 (`CL-06`). Where the specification goes beyond the owner's words, it is tagged `[DESIGN RESOLUTION]` and is not attributed to the owner.

---

## 4. R3 — A-level ingress specification

### 4.1 Ownership and entry-point contract

[FACT] D2 fixes the B2-specific subset as `{capabilities, providerResponses, destructionObservations}`, with strict A-level schemas in the §10.1 step-1 domain, and says existing request/receipt/artifacts stay in their existing interface and are not duplicated.

[DESIGN RESOLUTION] The B2 ingress is a separate value passed alongside the existing `{request, receipt, artifacts}` input:

```ts
type B2Ingress = {
  capabilities: ProviderCapabilities
  providerResponses: readonly AbsenceResponseEvidence[]
  destructionObservations: readonly ProviderDestructionObservation[]
}
```

- All three members are required when B2 evaluation is requested. Arrays may be empty.
- The existing B1 entry point without `B2Ingress` keeps current behaviour: B2 predicates stay deferred.
- A failure here is a **§10.1 step-1 producer structural rejection** (no `VerificationReport`, no verdict, no ledger append), not the design-local caller-contract guard used for `artifacts` in the B1 design. The local return may be `{ kind: 'rejected', problems }`, but it must never be serialized as a FER outcome.

### 4.2 `ProviderCapabilities` schema

[FACT] Type source: contract §7 `:1076`–`:1079`; `TechnicalCapabilities` `:1056`, `RecoveryCapabilities` `:1048`, `AdapterConfiguration` `:1066`, `Claim<T>` `:1041`, `Attestation` `:1030`.

| Path | Type | Presence | A rule | B2 / later use |
| --- | --- | --- | --- | --- |
| `capabilities` | object | required | exact keys `descriptorVersion`, `technical`, `configuration` | — |
| `descriptorVersion` | literal `'0.2'` | required | must equal | no B2 predicate |
| `technical` | object | required | exact keys `egress`, `create`, `recovery`, `termination`, `resourceIdReuse`, `isolation`, `ttl` | — |
| `technical.egress` | `Claim<'enforced'\|'reported_only'\|'unsupported'>` | required | Claim shape + value enum | `CA-07`, `CA-08` |
| `technical.create` | `Claim<'idempotent'\|'non_idempotent'\|'unknown'>` | required | Claim shape + value enum | C |
| `technical.recovery` | object | required | exact keys `idempotencyKey`, `providerResourceId`, `providerLookup` | C |
| `technical.recovery.idempotencyKey` | `Claim<'supported'\|'unsupported'>` | required | Claim shape + value enum | C |
| `technical.recovery.providerResourceId` | `Claim<'supported'\|'unsupported'>` | required | Claim shape + value enum | C |
| `technical.recovery.providerLookup` | union | required | supported branch exact keys `value`,`assurance`,`lookupKey`,`operation` with literals `'supported'`, `'executionId'`, `'lookupByExecutionId'`; unsupported branch exact keys `value`,`assurance` with literal `'unsupported'` | C |
| `technical.termination` | `Claim<'sync_destroyed'\|'async'\|'unknown'>` | required | Claim shape + value enum | C |
| `technical.resourceIdReuse` | `Claim<'forbidden'\|'possible'\|'unknown'>` | required | Claim shape + value enum | C |
| `technical.isolation` | `Claim<'isolated'\|'shared'\|'unknown'\|'unsupported'>` | required | Claim shape + value enum | C |
| `technical.ttl` | `Claim<'provider_enforced'\|'fer_enforced'\|'both'\|'unsupported'>` | required | Claim shape + value enum | `CA-09` (value); C (deadline) |
| `configuration` | object | required | exact keys `provider`, `slug`, `providerApiVersion`, optional `configurationDigest`, `egressMode`, `waitTimeoutMs`, `pollIntervalMs` | — |
| `configuration.provider` | string | required | type only | `CA-02` |
| `configuration.slug` | string | required | type only | `CA-03` |
| `configuration.providerApiVersion` | string | required | type only | `CA-04` |
| `configuration.configurationDigest` | `Digest` | optional | §3.1 digest syntax | `CA-05` |
| `configuration.egressMode` | `'deny_all'\|'allow_all'\|'allowlist'` | required | value enum | no B2 predicate |
| `configuration.waitTimeoutMs` | number | required | type only; no range is stated | no B2 predicate |
| `configuration.pollIntervalMs` | number | required | type only; no range is stated | no B2 predicate |

`Claim<T>` shape (every claim above): exact keys `value`, `assurance`, optional `evidenceRef`, optional `attestation`.

| Field | Type | Presence | A rule | B2 / later use |
| --- | --- | --- | --- | --- |
| `value` | claim-specific enum | required | enum from the row above | B (egress/TTL) or C |
| `assurance` | `'declared'\|'documented'\|'tested_once'\|'attested'` | required | value enum | C normalization |
| `evidenceRef` | string | optional | type only | C |
| `attestation` | `Attestation` | optional | shape below | C (never B2) |

`Attestation` shape: exact keys `issuer`, `subject`, optional `scope`, `issuedAt`, `validUntil`, `evidenceRef`, `verificationPolicy`, `policyResult`.

| Field | Type | Presence | A rule | B2 / later use |
| --- | --- | --- | --- | --- |
| `issuer` | string | required | type only | C |
| `subject` | object | required | exact keys `provider`, optional `slug`, optional `configurationDigest` | C |
| `subject.provider` | string | required | type only | C |
| `subject.slug` | string | optional | type only | C |
| `subject.configurationDigest` | `Digest` | optional | digest syntax | C |
| `scope` | string[] | optional | when present: array of strings only | C normalization (absence, emptiness, duplicates, token validity) |
| `issuedAt` | string | required | type only | C validity |
| `validUntil` | string | required | type only | C validity |
| `evidenceRef` | string | required | type only | C |
| `verificationPolicy` | string | required | type only | C |
| `policyResult` | `'accepted'\|'rejected'` | required | value enum | C |

**Explicit A exception for attestation scope.** [FACT] Contract §7 (`:1119`–`:1135`) says invalid scope tokens, missing/empty scope, duplicates and unknown tokens are handled by normalization/downgrade with `fer.integrity.attestation-not-verified`, **not** by rejecting the descriptor. Therefore `scope` is **optional** at A: its absence is not an A rejection. When present, A checks only that it is an array of strings. Absence, emptiness, duplicates, token validity, uniqueness and subject/time validity are C (`CA-10`/`CA-11`).

### 4.3 `AbsenceResponseEvidence` schema

[FACT] Type source: contract §9 `:1925`–`:1930`.

| Field | Type | Presence | A rule | B2 / later use |
| --- | --- | --- | --- | --- |
| `operation` | `'delete'\|'lookup'\|'inspect'` | required | value enum | B3/C (`CL-08`, `CL-11`) |
| `providerApiVersion` | string | required | type only | C |
| `status` | number | required | JSON number type only; no integer or range rule is stated | C |
| `bodyBase64` | string | required | type only; base64 validity is not a B2 predicate | B3/C (`CL-08`, `CL-11`) |

Exact keys only. Duplicate array entries are not rejected: no contract rule defines them and no B2 predicate owns them.

### 4.4 `ProviderDestructionObservation` and `EvidenceProvenance`

[FACT] Type sources: `ProviderDestructionObservation` §7 `:1261`–`:1271`; `EvidenceProvenance` §2.1 `:82`–`:85`; `RegistryEntryType` §2.1 `:69`–`:73`.

| Field | Type | Presence | A rule | B2 / later use |
| --- | --- | --- | --- | --- |
| `observationId` | string | required | type only | B2 `CL-04` uniqueness |
| `executionId` | string | required | type only | C |
| `providerExecutionId` | string | required | type only | C |
| `bindingDigest` | `Digest` | required | digest syntax | C |
| `providerApiVersion` | string | required | type only | C |
| `state` | literal `'destroyed'` | required | must equal | C |
| `observedAt` | string | required | type only | C ordering/validity |
| `responseDigest` | `Digest` | required | digest syntax | B3/C (`CL-08`) |
| `provenance` | `EvidenceProvenance` | required | union shape below | C trust (never B2) |

`EvidenceProvenance` union: exact keys per branch and a required `kind` discriminant.

| Branch `kind` | Required fields | A rule |
| --- | --- | --- |
| `trusted_registry` | `registryId`, `registryVersion`, `registryDigest`, `entryType`, `entryId`, `entryDigest`, `trustAnchorRef` | strings; `registryDigest`/`entryDigest` digest syntax; `entryType` ∈ `RegistryEntryType` |
| `external_verified` | `policyRef`, `statementDigest`, `result` | strings; `statementDigest` digest syntax; `result` literal `'verified'` |
| `unverified` | `reason` | `reason` ∈ `'self_asserted'\|'unavailable'\|'untrusted_registry'\|'rejected'\|'external_verification_deferred'` |

A validates the union shape only. Whether a `trusted_registry` provenance is actually trusted is C; B2 never accepts provenance as trust.

### 4.5 A-level validation rules

A1. The B2 ingress is an object with exactly the three keys of §4.1.
A2. Every object is checked for exact keys: required keys present, unknown keys rejected, optional keys either present with the right type or absent. `null` is never a valid value, including for optional fields.
A3. Arrays must be arrays; elements are validated in order; empty arrays are allowed.
A4. Strings are checked as JSON strings. Non-emptiness is **not** added unless the contract states a literal/enum or a §11.1/§8.1 rule.
A5. Numbers are checked as JSON numbers only; the strict JSON parser already excludes non-finite values. No range is invented.
A6. Literals and enums are checked exactly as declared in the contract types.
A7. `Digest` values are checked against the §3.1 `sha256:` + 64 lowercase hex syntax.
A8. No cross-object comparison is performed: no descriptor `configuration.*` versus `receipt.actualPlacement`, no egress value versus `request.egress.mode`, no TTL value versus a deadline.
A9. No trust or provenance resolution is performed: `trusted_registry` is shape-checked, never accepted as trusted.
A10. No attestation validity, scope-token, time or subject check is performed (C). `attestation.scope` is optional at A; absence, emptiness, duplicates and token validity are C normalization.
A11. No uniqueness check is performed at A: duplicate `observationId` is B2 `CL-04` (D5).
A12. No canonical-order requirement is enforced at A; arrays are normalized without rejection (§4.8).

### 4.6 A / B2 / C boundary

| Constraint | A (ingress) | B2 predicate | C (later) |
| --- | --- | --- | --- |
| Descriptor envelope/keys/types/required/unknown/enums/literals | **Yes** | no | no |
| `configuration.provider/slug/providerApiVersion` equality with `actualPlacement` | no | `CA-02`–`CA-04` | no |
| `configurationDigest` equality | no | `CA-05` | no |
| Egress claim value versus `request.egress.mode` | no | `CA-07`, `CA-08` | no |
| TTL value `'unsupported'` | no | `CA-09` | no |
| TTL deadline enforcement | no | no (deferred) | **Yes** |
| Attestation validity/scope/subject/time, normalized assurance, `capabilityDigest` | shape only | no | **Yes** (`CA-10`, `CA-11`) |
| Termination/cleanup assurance compatibility | no | no | **Yes** (`CA-12`) |
| `capabilityDigest` equality | no | no | B3 (`CA-06`) |
| `observationId` uniqueness | no | `CL-04` | no |
| Provider-response provenance | shape only | `CL-06` (conservative) | **Yes** (`CL-07`) |
| Destruction observation digest/binding/provenance | shape and digest syntax | no | B3 (`CL-05`) / C (`CL-07`) |
| `responseDigest` integrity | syntax | no | B3 (`CL-08`) |
| Absence policy/visibility | no | no | **Yes** (`CL-11`) |
| `registryRef.entryType === 'absence_policy'` | shape | no | unresolved (N-6, `CL-10`) |
| `policyRef` grammar | string | no | unresolved (N-7, `CL-09`) |

### 4.7 Rejection codes

[DESIGN RESOLUTION] These are implementation-local problem codes, not contract semantics. Each problem carries a JSON-path `detail`.

| Code | Condition |
| --- | --- |
| `b2-ingress-shape-invalid` | B2 ingress is not an object, a required member is missing, or an unknown member is present |
| `b2-descriptor-shape-invalid` | Descriptor object/claim/attestation/configuration missing a required field, carrying an unknown field, wrong JSON type, or `null` |
| `b2-descriptor-value-invalid` | Wrong literal/enum value, or malformed `Digest` syntax |
| `b2-provider-response-shape-invalid` | Response entry not an object, missing/unknown field, wrong type, `null` |
| `b2-provider-response-value-invalid` | `operation` outside its enum |
| `b2-destruction-observation-shape-invalid` | Observation or provenance entry not an object, missing/unknown field, wrong type, `null` |
| `b2-destruction-observation-value-invalid` | `state` not `'destroyed'`, malformed digest syntax, unknown provenance branch or enum value |

All problems are collected deterministically in document order (`capabilities` → `providerResponses` → `destructionObservations`, fields in declaration order), then the ingress is rejected as a whole.

### 4.8 Non-rejecting normalization

[FACT] Contract §3.1.1 (`:726`–`:733`) defines canonical order for `verificationInput.providerResponses` and `verificationInput.destructionObservations` and requires implementations not to rely on wire order for evidence selection or duplicate detection.

[DESIGN RESOLUTION] Before B2 predicates run, the two arrays are stably sorted using the §5 code-point comparator and the §3.1.1 keys:

- `providerResponses`: `operation`, `providerApiVersion`, numeric `status` ascending, `bodyBase64`, then JCS tie-break.
- `destructionObservations`: `observationId`, `executionId`, `providerExecutionId`, `observedAt`, then JCS tie-break.

Sorting never rejects, never removes duplicates, and never changes set semantics. It is not an A validation rule and not a predicate. The descriptor's `scope` array is **not** normalized in B2; scope canonicalization belongs to the `capabilityDigest` work (B3/C).

**JCS boundary.** [FACT] §3.1.1 uses the UTF-8 byte order of each element's JCS serialization as the final tie-break. [DESIGN RESOLUTION] B2 uses JCS **only** as that contract-defined ordering comparator for `providerResponses` and `destructionObservations`. It computes no JCS-based digest, defines no new digest scope and introduces no canonicalization mechanism of its own: the primary keys use the existing code-point comparator in the predicate layer (`src/experimental/predicates/combine.ts:compareCodePoints`), and the JCS tie-break is an ordering rule, not a hash preimage. The repository's existing canonical JSON serializer is `canonicalJson` in `src/experimental/fer-report.ts:265`; because the predicate layer may not import `fer-report.ts` at runtime (`e1c-independent-predicate-design.md` §13), how that pure serialization helper is shared without crossing the boundary is an implementation detail to settle under the existing boundary rules. It is not a new mechanism and it does not expand B2 scope.

### 4.9 `CT-05` / `CA-01` reconciliation

[FACT] The E1c design records `CT-05` (`contract/1` capability-descriptor schema) and `CA-01` (`capabilities/1` descriptor schema) as "A-unimplemented (descriptor ingress)" (`e1c-independent-predicate-design.md:142`, `:310`), while contract §11.0 (`:2285`) lists capability-descriptor schema among `contract/1`'s context-independent predicates.

[DESIGN RESOLUTION] Under D3 the descriptor strict schema is A structural validation. The B2 ingress therefore performs it **once**, and:

- `CT-05` and `CA-01` name that same A validation; neither becomes a B2 predicate and no second validator is introduced.
- `contract/1` and `capabilities/1` both consume the A result; an invalid descriptor never reaches either check (no competing schema validators).
- The nine-predicate B2 inventory is unchanged; `CA-01` stays an A row, as the design already classified it.
- §11.0's "capability-descriptor schema" entry is satisfied by the A rejection; this package does not invent a parallel B limitation for it.

---

## 5. R5 — predicate semantics

### 5.1 Common rules

- Every predicate returns a `PredicateResult`-shaped value (`id`, `check`, `outcome`, `limitations`, optional `detail`). No predicate constructs a `VerificationReport`, verdict or `cleanupVerdict`.
- B2 predicate outcomes use `PASS`, `FAIL`, `INCOMPLETE` or `DEFERRED`. `DEFERRED` contributes `INCOMPLETE` and is never `PASS`.
- `NOT_APPLICABLE` is **not** used for `capabilities/1` or `cleanup/1`: M0 `validateEvaluationInput` permits it only for `output-digest/1` (`fer-evaluator.ts:262`–`:267`).
- Check combination uses the existing rank `FAIL > INCOMPLETE > UNSUPPORTED > NOT_EVALUATED > PASS`; limitations are deduplicated by code + detail.
- When a predicate has no subject (for example `CA-05` with no descriptor digest), the result is **omitted**, not replaced by `PASS` or `NOT_APPLICABLE` (§6).
- B2 never resolves registry entries, trust anchors, validators, provenance or `verificationTime`, and never produces `evidence: 'confirmed'`.

### 5.2 Per-predicate specification

| ID | Applies when | Non-violation | Violation | Mandatory limitation | Deferred behaviour | Check effect |
| --- | --- | --- | --- | --- | --- | --- |
| `CA-02` | always | `PASS`: descriptor `configuration.provider` equals `actualPlacement.provider` | `FAIL`: mismatch | none | none | contributes to `capabilities/1` independent |
| `CA-03` | always | `PASS`: `configuration.slug` equals `actualPlacement.slug` | `FAIL`: mismatch | none | none | same |
| `CA-04` | always | `PASS`: `configuration.providerApiVersion` equals `actualPlacement.providerApiVersion` (exact string equality; no non-emptiness rule, §6) | `FAIL`: mismatch | none | none | same |
| `CA-05` | descriptor `configurationDigest` is present | `PASS`: actual digest present and equal | `FAIL`: actual absent or different | none | descriptor digest absent → result omitted | same |
| `CA-07` | `request.egress.mode` is `deny_all` or `allowlist` | `PASS`: `technical.egress.value === 'enforced'` | `INCOMPLETE` for `reported_only`; `FAIL` for `unsupported` | `fer.trust.egress-not-enforced` on `INCOMPLETE` | not applicable under `allow_all` → result omitted (`CA-08` owns it) | same |
| `CA-08` | `request.egress.mode` is `allow_all` | `PASS`: `enforced`; `PASS` + limitation: `reported_only`/`unsupported` | no `FAIL` from this predicate | `fer.trust.egress-not-enforced` on the two non-enforced values | not applicable under `deny_all`/`allowlist` → result omitted | same |
| `CA-09` | always | n/a | `FAIL`: `technical.ttl.value === 'unsupported'` | none (do not invent one) | `provider_enforced`/`fer_enforced`/`both` → `DEFERRED` (`INCOMPLETE`); deadline enforcement is C (D4) | same |
| `CL-04` | always | `PASS`: full `destructionObservations` array has unique `observationId` values | `FAIL`: any duplicate, independent of whether the observation is cited | `fer.integrity.destruction-observation-invalid` | none | independent cleanup `FAIL`; M0 adds `fer.integrity.cleanup-failed` |
| `CL-06` | receipt cleanup evidence is a confirmed absence kind: `provider_confirmed_absent`, `documented_synchronous_deletion`, `documented_absent`, `observed_absent_after_termination` | condition applies → `providerResponsesOnly = true`, `evidence = 'unknown'`, independent limitation added (see below) | n/a (evidence-level condition, not a `CheckOutcome`) | `fer.trust.provider-response-unauthenticated` | destruction evidence, `UnknownEvidence` and `FailedEvidence` → result omitted; no flag, no limitation | does not by itself change the independent outcome; can be prefixed by other deferred B3/C predicates |

`CL-06` detail: [FACT] D6 says `providerResponses` alone cannot establish provenance and, absent an independently authenticated evidence source, absence-kind confirmation stays unknown/INCOMPLETE. [DESIGN RESOLUTION] B2 has no admitted context, so it cannot observe an independently authenticated source. B2 therefore applies the conservative rule to every confirmed absence-kind evidence, records the limitation in `independentLimitations` (so the `ADMITTED` non-PASS path retains it), and sets `providerResponsesOnly: true` (so the `ADMISSION_INCOMPLETE` path can add it even when M0-G1 drops independent limitations). It does not match response entries and never treats digest matching as provenance. `provider_confirmed_destruction` is excluded: contract §8.1's evidence inventory marks the R7-05 override "not applicable" for destruction, which needs trusted destruction observations instead. B2's statement is about unauthenticated bytes, not a claim that a C stage could never authenticate the same evidence; any C override is a C/M0 interface question (§10).

### 5.3 `capabilities/1` aggregation and M0 projection

Independent outcome: `FAIL` if any of `CA-02`–`CA-05`, `CA-07`–`CA-09` is `FAIL`; otherwise `INCOMPLETE`, because `CA-06` (B3) and `CA-10`–`CA-12` (C) remain deferred and `CA-09` may be deferred. `CA-07`'s `INCOMPLETE` and `CA-08`'s `PASS` limitations accumulate in the E1c result.

M0 projection (D7, unchanged from current code): cleanup `confirmed` → context `required-unavailable`; cleanup not confirmed → the projection is rejected with `capability-context-applicability-undetermined`. The descriptor's presence does **not** change this, and `required-unavailable` is never substituted for undetermined applicability.

| Admission | B2 independent | Projection context | M0 check outcome | Limitations |
| --- | --- | --- | --- | --- |
| `ADMITTED` | `FAIL` | `required-unavailable` | `FAIL` | B2 independent limitations |
| `ADMITTED` | `INCOMPLETE` | `required-unavailable` | `INCOMPLETE` | B2 independent limitations (e.g. `egress-not-enforced`) |
| `ADMITTED` | any | projection rejected (cleanup unconfirmed) | no M0 call | `capability-context-applicability-undetermined` |
| `ADMISSION_INCOMPLETE` | `FAIL` | any | `FAIL` | B2 independent limitations + admission |
| `ADMISSION_INCOMPLETE` | `INCOMPLETE` | any | `INCOMPLETE` | admission only (M0-G1 drops B2 limitations; accepted by D8) |
| `ADMISSION_FAIL` | any | any | `FAIL` | B2 independent limitations + context limitations + admission |

[ANALYSIS] D9 consequence: `capabilities/1` never reaches `PASS` in B2: unresolved capability predicates always remain.

### 5.4 `cleanup/1` aggregation

Independent outcome: `FAIL` if `CL-04` fails; otherwise `INCOMPLETE` while `CL-05`/`CL-08` (B3) or `CL-07`/`CL-11` (C) remain deferred; `PASS` only if no predicate/deferred row remains (not reachable for confirmed evidence in B2).

Evidence: never `confirmed`. `unknown` for `UnknownEvidence` and for `CL-06`; `failed` for `FailedEvidence`. `providerResponsesOnly` is `true` exactly when `CL-06` applies.

| Admission | B2 state | M0 cleanup outcome | Limitations |
| --- | --- | --- | --- |
| `ADMITTED` | `CL-04` `FAIL` | `FAIL` / `failed` | `destruction-observation-invalid` + `cleanup-failed` |
| `ADMITTED` | `CL-06` applied, independent `INCOMPLETE` | `INCOMPLETE` / `unknown` | `provider-response-unauthenticated` + `cleanup-unconfirmed` |
| `ADMITTED` | no B2 failure, independent `INCOMPLETE` | `INCOMPLETE` / `unknown` | `cleanup-unconfirmed` |
| `ADMISSION_INCOMPLETE` | `CL-04` `FAIL` | `FAIL` / `failed` | B2 limitation + admission + `cleanup-failed` |
| `ADMISSION_INCOMPLETE` | no independent `FAIL` | `INCOMPLETE` / `unknown` | admission + `cleanup-unconfirmed` (+ `provider-response-unauthenticated` via the flag) |
| `ADMISSION_FAIL` | any | `FAIL` / `failed` | admission + `cleanup-failed`; B2 independent limitations only when independent is `FAIL`; `provider-response-unauthenticated` is dropped otherwise (M0-G3, accepted by D8) |

[ANALYSIS] D9 consequence: `cleanup/1` never reports confirmed cleanup in B2, because the confirmation predicates remain deferred and B2 never produces confirmed evidence.

### 5.5 Accepted M0 gaps (D8)

- **M0-G1:** under `ADMISSION_INCOMPLETE`, a mixed check with a non-FAIL independent outcome becomes `INCOMPLETE` with admission limitations only. B2 `CA-07`/`CA-08` limitations can be lost there.
- **M0-G3:** under `ADMISSION_FAIL`, `providerResponsesOnly`'s `fer.trust.provider-response-unauthenticated` is not carried for a non-FAIL independent cleanup outcome. B2 `CL-06` can lose it there.

No M0 change is proposed or authorized. B2 must not claim full §11.0 limitation preservation.

---

## 6. U5, U6 and U8

| ID | Question | Resolution | Basis | Owner input |
| --- | --- | --- | --- | --- |
| U5 | When a descriptor `configurationDigest` is absent, is `CA-05` `PASS`, omitted, or something else? | `CA-05` is **omitted**; no `PASS` and no `NOT_APPLICABLE` result is emitted. | [FACT] §11.1 states the rule only "when present"; M0 forbids `NOT_APPLICABLE` for `capabilities/1`; a `PASS` would assert a comparison that did not occur. [DESIGN RESOLUTION] | None |
| U6 | When the `CL-06` condition is absent, is the predicate `PASS` or `NOT_APPLICABLE`? | Neither: **no result is emitted**, `providerResponsesOnly` is left undefined (false), and no limitation is added. | [FACT] M0's optional flag is false when absent; `NOT_APPLICABLE` is forbidden for `cleanup/1`. [DESIGN RESOLUTION] | None |
| U8 | Must `providerApiVersion` be non-empty for `CA-04`? | **No.** `CA-04` is exact string equality; two empty strings compare equal and produce `PASS`. | [FACT] §11.1 states equality only and no non-emptiness rule; the analogous receipt-side question (design Q8) was left unimplemented rather than invented. [ANALYSIS] | None required. Adding a non-emptiness rule would be a new owner rule, not a reading of the current contract. |

No new owner question is opened by these resolutions.

---

## 7. R8 predicate-to-test matrix

Implemented test matrix: the identities below are implemented in `tests/experimental/predicates-b2.spec.ts` (**39 tests**), with hand-authored fixtures. R8-post was **ACCEPTED (CLOSED)** by owner decision dated 2026-12-24 after review of the merged evidence (`docs/experimental/b2-r8-post-evidence-reconciliation.md` §1–§2).

### 7.1 Predicate coverage (positive and negative for every predicate)

| ID | Predicate | Fixture delta | Expected predicate result | Expected check / cleanup | Limitations asserted |
| --- | --- | --- | --- | --- | --- |
| B2-T01 | `CA-02` | descriptor provider equals actual | `PASS` | capabilities `INCOMPLETE` (B3/C deferred) | none |
| B2-T02 | `CA-02` | provider differs | `FAIL` | capabilities `FAIL` | none |
| B2-T03 | `CA-03` | slug equal | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T04 | `CA-03` | slug differs | `FAIL` | capabilities `FAIL` | none |
| B2-T05 | `CA-04` | API version equal, non-empty | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T06 | `CA-04` | API version differs | `FAIL` | capabilities `FAIL` | none |
| B2-T07 | `CA-04` | both API versions empty (U8) | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T08 | `CA-05` | descriptor digest present and equal | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T09 | `CA-05` | descriptor digest present, actual absent | `FAIL` | capabilities `FAIL` | none |
| B2-T10 | `CA-05` | descriptor digest absent (U5) | omitted (`CA-05` not in results) | capabilities `INCOMPLETE` | none |
| B2-T11 | `CA-07` | `deny_all`, egress enforced | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T12 | `CA-07` | `deny_all`, egress reported_only | `INCOMPLETE` | capabilities `INCOMPLETE` | `fer.trust.egress-not-enforced` |
| B2-T13 | `CA-07` | `deny_all`, egress unsupported | `FAIL` | capabilities `FAIL` | none |
| B2-T14 | `CA-07` | `allowlist`, egress reported_only | `INCOMPLETE` | capabilities `INCOMPLETE` | `fer.trust.egress-not-enforced` |
| B2-T15 | `CA-08` | `allow_all`, egress enforced | `PASS` | capabilities `INCOMPLETE` | none |
| B2-T16 | `CA-08` | `allow_all`, egress reported_only | `PASS` | capabilities `INCOMPLETE` | `fer.trust.egress-not-enforced` |
| B2-T17 | `CA-08` | `allow_all`, egress unsupported | `PASS` | capabilities `INCOMPLETE` | `fer.trust.egress-not-enforced` |
| B2-T18 | `CA-09` | `ttl: 'unsupported'` | `FAIL` | capabilities `FAIL` | none (not invented) |
| B2-T19 | `CA-09` | `ttl: 'provider_enforced'` | `DEFERRED` | capabilities `INCOMPLETE` | none |
| B2-T20 | `CA-09` | `ttl: 'fer_enforced'` and `'both'` (parameterized) | `DEFERRED` | capabilities `INCOMPLETE` | none |
| B2-T21 | `CL-04` | confirmed destruction receipt, unique observation IDs | `PASS` | cleanup independent `INCOMPLETE` (B3/C deferred) | none |
| B2-T22 | `CL-04` | duplicate ID, observation cited by evidence | `FAIL` | cleanup `FAIL` / `failed` | `destruction-observation-invalid` + `cleanup-failed` |
| B2-T23 | `CL-04` | duplicate ID, observation not cited (D5 full array) | `FAIL` | cleanup `FAIL` / `failed` | same |
| B2-T24 | `CL-06` | confirmed absence kind (four kinds, parameterized), independent source unavailable | no independent predicate; flag `true`; evidence `unknown` | cleanup `INCOMPLETE` / `unknown` | `fer.trust.provider-response-unauthenticated` + `fer.integrity.cleanup-unconfirmed` |
| B2-T25 | `CL-06` | confirmed destruction | omitted | cleanup `INCOMPLETE` | none (R7-05 not applicable) |
| B2-T26 | `CL-06` | `UnknownEvidence` | omitted | cleanup `INCOMPLETE` | `cleanup-unconfirmed` |
| B2-T27 | `CL-06` | `FailedEvidence.teardown_failed` | omitted | cleanup `FAIL` | `cleanup-failed` |

### 7.2 Boundary and integration locks

| ID | Area | Case | Expected |
| --- | --- | --- | --- |
| B2-B01 | A boundary | descriptor unknown field | A rejection, `b2-descriptor-shape-invalid`; no B2 result; no report |
| B2-B02 | A boundary | descriptor missing required field / `null` optional / wrong JSON type | A rejection |
| B2-B03 | A boundary | descriptor wrong literal/enum (`descriptorVersion`, claim value, assurance, `policyResult`, `egressMode`) | A rejection, `b2-descriptor-value-invalid` |
| B2-B04 | A boundary | malformed `Digest` syntax (`configurationDigest`, provenance digests) | A rejection |
| B2-B05 | A/C boundary | attestation scope with an unknown/duplicate token | **Not** rejected at A; no B2 predicate reads it; C marks the attestation invalid and downgrades with `fer.integrity.attestation-not-verified` |
| B2-B06 | A/B boundary | duplicate `observationId` | **Not** rejected at A; `CL-04` `FAIL` |
| B2-B07 | A boundary | malformed provider response entry | A rejection; duplicate response entries are not rejected (no rule) |
| B2-B08 | Normalization / B2-R8-pre clarification | permuted `providerResponses` / `destructionObservations`; equal primary keys with distinct remaining fields where constructible | Identical B2 results **and** actual canonical ordering per §3.1.1 for both arrays. `providerResponses` primary tuple (`operation`, `providerApiVersion`, numeric `status`, `bodyBase64`) contains every field, so equal primary keys imply identical elements; duplicates are preserved and canonicalization is permutation-invariant. For `destructionObservations`, equal primary keys with distinct remaining fields are tie-broken by the UTF-8 byte order of each element's JCS serialization. Ordering only, no digest; a boundary-compliant pure JCS helper is used, and equivalence with `canonicalJson` is demonstrated for the restricted B2 element domain |
| B2-B09 | M0 projection | capabilities, cleanup unconfirmed | Rejection `capability-context-applicability-undetermined` unchanged |
| B2-B10 | M0 projection | capabilities, cleanup confirmed | Context `required-unavailable`; never `not-applicable` as a placeholder |
| B2-B11 | M0 / M0-G1 | `CA-07` `INCOMPLETE` under `ADMITTED` | `egress-not-enforced` preserved |
| B2-B12 | M0 / M0-G1 | `CA-07` `INCOMPLETE` under `ADMISSION_INCOMPLETE` | Limitation dropped (documented gap, D8) |
| B2-B13 | M0 | `CA-08` `PASS` + limitation under `ADMISSION_FAIL` | Check `FAIL`; B2 independent limitation preserved |
| B2-B14 | M0 | `CL-06` under `ADMITTED` | `provider-response-unauthenticated` preserved |
| B2-B15 | M0 | `CL-06` under `ADMISSION_INCOMPLETE` | Limitation preserved through `providerResponsesOnly` |
| B2-B16 | M0 / M0-G3 | `CL-06` under `ADMISSION_FAIL` | Limitation dropped (documented gap, D8) |
| B2-B17 | Check ceiling | any B2 fixture | `capabilities/1` is `FAIL` or `INCOMPLETE`, never `PASS` |
| B2-B18 | Check ceiling | any B2 fixture | `cleanup/1` is `FAIL` or `INCOMPLETE`, never `PASS`/confirmed |
| B2-B19 | Precedence | `CA-02` `FAIL` + `CA-07` `INCOMPLETE` | capabilities `FAIL` |
| B2-B20 | Scope | any B2 fixture | `CA-06`, `CA-10`–`CA-12`, `CL-05`, `CL-07`–`CL-11` are never evaluated by B2 |
| B2-B21 | Scope / IC-2 | v0.2.1-shaped payload labelled `'0.2'` | No asserted B2 outcome |
| B2-B22 | Scope / N-6 | `registryRef.entryType: 'policy_status'` | No B2 predicate reads it |
| B2-B23 | Determinism | repeated calls | Deeply equal results |
| B2-B24 | Mutation | input objects and artifact `data` | Unchanged after the call |
| B2-B25 | Import boundary | B2 module imports | No provider, registry, context, clock, network or filesystem import |
| B2-B26 | Regression | full existing suite on a clean tree at the baseline | Green at the recorded baseline (519 pass / 2 skips / 0 fail); the M2A-08 diff-scope test is expected to fail once a non-MVP documentation change is committed (see the audit §2 reconciliation) |
| B2-B27 | A/C boundary (regression) | attestation with `scope` absent | A accepts the descriptor (no rejection); no B2 predicate reads the attestation; C (later) treats it as an invalid attestation and downgrades with `fer.integrity.attestation-not-verified` |

---

## 8. R6–R9 constraint confirmation

| Criterion | Status | Evidence |
| --- | --- | --- |
| R6 M0 compatibility | **CONFIRMED** | No M0 change is proposed. `capability-context-applicability-undetermined` is preserved (§5.3). M0-G1/M0-G3 are accepted, not fixed (D8; §5.5). Q9-B is not implemented. |
| R7 Contract compatibility | **CONFIRMED** | Pinned contract unchanged and non-normative. No JCS-based digest computation and no new digest scope (the §3.1.1 JCS tie-break is ordering only, §4.8); no registry/trust/provenance/validator/`verificationTime` resolution, no IC-2/N-6/N-7 resolution (§4.6; §7.2). |
| R8 Test coverage | **SPLIT — R8-PRE ACCEPTED / R8-POST ACCEPTED (CLOSED)** | See §8.1. **R8-pre** is accepted (owner comment `8012696920`, including the B2-B08 canonical-ordering clarification). **R8-post** was accepted by the owner on 2026-12-24 based on merged PR #52 (`bff2818`) and PR #54 (`f7fcf40`) evidence (recorded in `b2-r8-post-evidence-reconciliation.md` §2). |
| R9 Explicit exclusions | **CONFIRMED** | B3 (`CA-06`, `CL-05`, `CL-08`, `RB-01`, `OD-13`), C (`CA-10`–`CA-12`, `CL-07`, `CL-11`, `OL-15`, `OD-05`–`OD-08`, `OD-15`–`OD-16`, `OD-21`–`OD-24`), unresolved (`LC-05`, `CL-09`, `CL-10`) and all A rows not assigned in §4 remain outside B2. |

### 8.1 R8 split — accepted owner decision `B2-R8`

**Authority:** [FACT] `B2-R8 — ACCEPT`, owner decision comment on PR #50 (`https://github.com/agent-federation/fer-poc/pull/50#issuecomment-8012391247`), accepting the sequencing amendment in `docs/experimental/b2-pre-go-gate-reconciliation.md` §2.3; `B2-R8-pre — ACCEPT WITH CLARIFICATION`, owner decision comment on PR #51 (`https://github.com/agent-federation/fer-poc/pull/51#issuecomment-8012696920`), approving §7 as the B2 implementation and acceptance test plan; `B2-R10 — GRANT B2 IMPLEMENTATION GO`, owner decision comment on PR #51 (`https://github.com/agent-federation/fer-poc/pull/51#issuecomment-8012697618`); **B2-R8-post — ACCEPTED (CLOSED), 2026-12-24**, owner acceptance recorded in `docs/experimental/b2-r8-post-evidence-reconciliation.md` §2 based on merged PR #52 (`bff2818`) and PR #54 (`f7fcf40`). The R8 decision changes sequencing only: it does not amend R1–R7, R9 or R10, does not authorize M0, contract or runtime changes, does not expand the nine-predicate inventory, and does not itself grant Implementation GO. The separate `B2-R10` GO authorizes implementation only. **Post-merge acceptance note:** PR #52 merged before formal R8-post acceptance was recorded; the 2026-12-24 owner acceptance is based on the merged implementation and PR #54 closing evidence and does not assert that review occurred before PR #52 was merged.

**B2-B08 canonical-ordering clarification (mandatory for implementation acceptance).** [FACT] Owner decision `B2-R8-pre` (`8012696920`): `B2-B08` must verify not only permutation-invariant B2 results but also the actual canonical ordering required by §3.1.1 for both `providerResponses` and `destructionObservations`. Tests must exercise equal primary sort keys with distinct remaining fields and verify the final tie-break by the UTF-8 byte order of each element's JCS serialization. The implementation must not treat the existing `canonicalJson` helper as a full RFC 8785 implementation without demonstrating equivalence for the restricted B2 input domain, or must implement a boundary-compliant pure helper. This is ordering only: no digest computation, new digest scopes or B3 work. **Schema clarification:** the `providerResponses` primary tuple (`operation`, `providerApiVersion`, numeric `status`, `bodyBase64`) contains every field in `AbsenceResponseEvidence`; therefore equal primary keys imply identical elements, and a distinct-element JCS tie-break case is not constructible under the current schema. `B2-B08` records this explicitly: `providerResponses` tests verify that identical duplicate entries are preserved and canonicalization is permutation-invariant; the equal-primary-keys-with-distinct-remaining-fields JCS UTF-8 tie-break test is exercised on `destructionObservations`.

**R8-pre — ACCEPTED (owner decision `B2-R8-pre`, comment `8012696920`)**

| Requirement | Evidence in this package |
| --- | --- |
| Explicit owner approval of the predicate-to-test matrix as the B2 implementation and acceptance test plan | **ACCEPTED** (PR #51 comment `8012696920`), with the mandatory B2-B08 canonical-ordering clarification recorded above |
| Baseline suite state recorded | 519 passed / 2 opt-in skipped / 0 failed on a clean tree at the documented baseline commit (`b2-design-audit.md` §2 reconciliation) |
| Pre-existing M2A-08 diff-scope limitation preserved | Recorded in §2 and `b2-design-audit.md` §2; must not be misrepresented as a B2 regression or as a green result on a modified branch |
| B2 scope, import-boundary and exclusion locks confirmed | §4, §5, §8 (`B2-B20`–`B2-B22`, `B2-B25`; R9), `b2-owner-decisions.md` D1–D9 |

**R8-post — ACCEPTED (CLOSED) (owner decision 2026-12-24)**

| Requirement | Evidence / status (accepted 2026-12-24) |
| --- | --- |
| Executed positive and negative B2 fixtures | **VERIFIED** — §7 matrix, `tests/experimental/predicates-b2.spec.ts` (39 tests); `b2-r8-post-evidence-reconciliation.md` §1 |
| M0 integration under all required admission states | **VERIFIED** — `ADMITTED`, `ADMISSION_INCOMPLETE` and `ADMISSION_FAIL` cases (`B2-B09`–`B2-B18`) in `predicates-b2.spec.ts`; reconciliation §1 |
| Regression suite | **VERIFIED** — post-PR #54 merge CI on `main`: merge commit `f7fcf40c5feb3a6a8d8a8a682c0343a8afff9955`, workflow run `51470702258`, `bun test`: **558 pass / 2 skip / 0 fail**. Historical baseline after PR #52 (`bff2818`) was 556 pass / 2 opt-in skipped / 0 fail. M2A-08 diff-scope guard limitation remains separate and is not a B2 regression; reconciliation §1 |
| Determinism and mutation checks | **VERIFIED** — `B2-B23` and `B2-B24`; full immutability test at `predicates-b2.spec.ts:731`; reconciliation §1 |
| Import-boundary checks | **VERIFIED** — `B2-B25`; `predicates-boundary.spec.ts:117`; reconciliation §1 |
| Historical pre-merge gate / post-merge Owner Acceptance | **Pre-merge gate NOT MET** — PR #52 merged before full R8-post evidence and owner acceptance; **post-merge Owner Acceptance ACCEPTED** on 2026-12-24 (recorded in `b2-r8-post-evidence-reconciliation.md` §2; PR #54 supplied the closing technical evidence) |

---

## 9. Readiness matrix R1–R10

| # | Criterion | Status | Evidence | Remaining blocker |
| --- | --- | --- | --- | --- |
| R1 | Closed, owner-approved inventory | **CLOSED** | `b2-design-audit.md` §3.2; nine IDs unchanged | none |
| R2 | Blocking decisions answered | **CLOSED** | `b2-owner-decisions.md` (D1–D9 verbatim) | none |
| R3 | A ingress defined | **CLOSED** | §4 | none |
| R4 | Descriptor state contract | **CLOSED** | D1=A: raw, structurally validated descriptor; no time-dependent normalization in B2 (§4.2) | none |
| R5 | Per-predicate semantics | **CLOSED** | §5 | none |
| R6 | M0 compatibility | **CONFIRMED** | §8; no M0 change | none (M0-G1/G3 accepted by D8) |
| R7 | Contract compatibility | **CONFIRMED** | §8; pinned contract unchanged | none |
| R8 | Regression and boundary coverage | **SPLIT — R8-PRE ACCEPTED; R8-POST ACCEPTED (CLOSED)** | §8.1; §7 matrix approved with B2-B08 clarification; 39 tests; baseline recorded; M2A-08 preserved; owner acceptance 2026-12-24 | none |
| R9 | Explicit exclusions | **CONFIRMED** | §8 | none |
| R10 | Owner GO | **GRANTED (implementation only)** | `B2-R10` (PR #51 comment `8012697618`); implementation merged in PR #52 (`bff2818`); R8-post accepted 2026-12-24 | none for B2; no B3/C, contract or M0 authorization |

[ANALYSIS] B2 Implementation GO was granted by the separate `B2-R10` decision and implementation merged in PR #52 (`bff2818`). R8-pre is accepted; R8-post is **ACCEPTED (CLOSED)** by the owner on 2026-12-24 based on the merged implementation and PR #54 evidence. That acceptance was recorded after PR #52 merged and does not claim a pre-merge review.

---

## 10. Unresolved owner questions

- **R8-pre and R10:** resolved — `B2-R8-pre` accepted (PR #51 comment `8012696920`, with the B2-B08 clarification) and `B2-R10` Implementation GO granted (PR #51 comment `8012697618`). No owner decision is currently required to complete implementation.
- **R8-post:** **ACCEPTED (CLOSED)** by owner decision dated 2026-12-24 (recorded in `docs/experimental/b2-r8-post-evidence-reconciliation.md` §2), based on merged implementation PR #52 (`bff2818`) and PR #54 evidence (`f7fcf40`). Acceptance was recorded after the merge; no pre-merge review is asserted.
- **Optional, not required:** whether to add a non-emptiness rule for `CA-04`/`providerApiVersion` (U8) or an `egressMode` consistency predicate. Both would be new rules beyond the pinned contract and the nine-predicate inventory; this package does not propose them.
- **Recorded C/M0 interface question, not a B2 blocker:** if a later C stage establishes independently authenticated evidence for an absence confirmation, how it overrides B2's conservative `providerResponsesOnly`/`unknown` record is a C/M0 decision (D6's caveat). B2 does not assume authentication is impossible; it only declines to assume it is established.

No other owner input is required by U5, U6 or U8.

---

## 11. Non-goals

- No implementation implied by this package alone; B2 implementation was authorized by `B2-R10`, merged in PR #52 (`bff2818`), and R8-post is ACCEPTED (CLOSED) by owner decision 2026-12-24.
- No contract, schema, M0 or runtime change.
- No B3 or C implementation.
- No IC-2, N-6 or N-7 resolution.
- No new predicates or scope expansion.
- No claim that M0 fully preserves §11.0 limitations under every admission.
- No normative claim about the pinned draft contract.
