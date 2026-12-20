# FER v0.2.3.2 review package

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.
**Baseline:** v0.2.3.1 `097d1a6`; v0.2.3.1 documents are unchanged.
**Implementation authorization:** NONE.

This package records the evidence-provenance closure for F-01–F-04 on top of v0.2.3.1
(N-01–N-24, X-01–X-20). It does not close the audit, implement, test in runtime, validate providers
or authorize deployment.

## 1. Files changed

- `docs/fer-execution-contract-v0.2.3.2.md` — evidence-provenance patch.
- `docs/fer-v0.2.3.2-review-package.md` — this package.

No v0.2.3.1, v0.2.3 or v0.2.2 document, runtime code, adapter, test, package file, RFC #46,
DSH #35 or architecture-gate change.

## 2. Normative change summary

- Absence policies are immutable, versioned verifier inputs with policy digests, response digest
  inputs, validity/revocation, provider/API/operation/subject binding and observation-window
  predicates.
- Recovery persists `providerExecutionId`/binding before terminate; idempotency key lifetime,
  unexpected-resource and multiple-result behavior are defined.
- Output accounting reconciles `artifactBytes` with `receipt.outputs`, per-artifact bytes/data,
  provider-reported totals and stream completeness; `INCOMPLETE` is a check outcome.
- Known-ID cleanup requires a validated `ProviderResourceBinding`; intent corruption may permit
  cleanup only when ownership binding validates.
- Descriptor configuration, attestation subject/validity and report `executionId` are bound.
- Lifecycle deadlines are split; updates use record version/CAS/merge semantics.
- Limitation registry is open but stable; truncation/ownership/binding codes are registered.
- Check-set conditional presence, duplicate artifacts, schema-only outputs, inspect mapping,
  multiple lookup results and timeout eventual completion are deterministic.

## 2.1 F-01–F-04 targeted dispositions

| F | Sev | Problem | Normative change | Section | Test | Status | Residual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | High | Digest over self-generated stream evidence was not provenance | Unified `EvidenceProvenance`/`VerificationTrust`; provider stream evidence requires trusted-registry/external provenance; unverified cannot establish complete | §2.1, §9, §11 | T-54, T-58 | CLOSED at contract level | Provider provenance artifact availability |
| F-02 | High | Policy/schema/conformance/status provenance was metadata-only | Schema/conformance/status artifacts with provenance, registry digest/anchor, trusted vs untrusted modes, historical policy/status checks | §2.1, §8, §11 | T-55, T-60 | CLOSED at contract level | Trusted registry/external policy evidence |
| F-03 | High | Destruction observation digest was self-generated provenance | Destruction observation carries `EvidenceProvenance`; verified provenance required; self-generated digest is unknown/INCOMPLETE | §2.1, §7, §8, §11 | T-56, T-59 | CLOSED at contract level | Provider response/provenance availability |
| F-04 | Medium | Binding did not bind resource generation/tag | `resourceGeneration`/`executionIdTag` in binding, `resourceIdReuse` capability, revalidation before destructive operation | §7, §12 | T-57 | CLOSED at contract level | Provider ID reuse/reuse guarantee |

These are contract-level dispositions, not implementation or independent approval.

## 3. High findings

Status is contract-level; no implementation is claimed.

### N-01 — Absence policy verification

- **Wrong:** `policyRef` was a string; `AbsencePolicy` was not a verifier input; `responseDigest`
  had undefined bytes.
- **Changed:** §8 `AbsencePolicyRegistry` verifier input, immutable `policyDigest`, `responseDigest`
  over exact `{operation, providerApiVersion, status, bodyBase64}`, validity/revocation, operation/
  subject/provider/API/conformance/assurance binding; `cleanup/1` resolves and validates it.
- **Counterexample rejected:** arbitrary `policyRef`/digest cannot pass without a matching registered
  policy and recomputed response digest; missing/expired/revoked policy → unknown/INCOMPLETE.
- **Test:** T-32, T-50.
- **Provider guarantee:** policy values/shapes/visibility remain provider-specific and require
  conformance evidence.

### N-02 — Observed absence probes

- **Wrong:** one probe and zero window could confirm.
- **Changed:** `observed_absent_after_termination` uses ordered observations; policy
  `visibility.minProbes >= 2`, `consistencyWindowMs > 0`; first/last difference and all accepted
  responses must match; conflict → unknown.
- **Counterexample rejected:** one probe/zero window fails `cleanup/1`.
- **Test:** T-33.
- **Provider guarantee:** probe count/window policy remains provider-specific.

### N-03 — Lookup absence under eventual consistency

- **Wrong:** lookup absence could confirm cleanup without a consistency/visibility policy.
- **Changed:** lookup absence is a `RecoveryOutcome.absent` subject `execution_lookup`; it means "not
  associated", not destruction. Confirmation requires a lookup policy with visibility observations;
  otherwise cleanup unknown.
- **Counterexample rejected:** single eventual-consistency 404 cannot confirm.
- **Test:** T-34.
- **Provider guarantee:** lookup visibility model and duplicate behavior.

### N-04/N-05 — Found-ID persistence and idempotency

- **Wrong:** found provider ID was not required to be persisted before terminate; key lifetime and
  resource identity were undefined.
- **Changed:** `ProviderResourceBinding` persisted on `found` before inspect/terminate; persistence
  failure blocks terminate; `IdempotencyKeyBinding` lifetime/scope; expected/different/multiple/
  absent/ambiguous key results; crash-boundary table; no second creating request.
- **Counterexample rejected:** crash after found cannot re-create without safe gates; a key resolving
  to a different resource is ambiguous and not terminated.
- **Tests:** T-35, T-36.
- **Provider guarantee:** key lifetime/reassignment and resource identity/generation.

### N-06 — Output accounting

- **Wrong:** `artifactBytes` was not reconciled with `receipt.outputs`; provider `complete` could
  contradict `providerTotalBytes`.
- **Changed:** `artifactBytes === sum(unique outputs[].bytes)`; duplicate output IDs/paths fail;
  per-artifact bytes non-negative integer and equal data length; provider complete requires total
  equality; truncation code registered; `INCOMPLETE` is a check outcome.
- **Counterexample rejected:** understated `artifactBytes` and contradictory provider complete fail.
- **Tests:** T-37, T-38, T-52.
- **Provider guarantee:** provider total/truncation reporting.

### N-14 — Known-ID ownership binding

- **Wrong:** a substituted provider ID could be terminated after intent integrity failure.
- **Changed:** immutable `ProviderResourceBinding` (executionId/provider/slug/API/version/ID/
  firstSeen/evidence/digest); known-ID operation requires binding validation; missing/mismatch →
  no terminate, cleanup unknown, `ownership-unverified`. Valid binding + corrupted intent still
  allows cleanup.
- **Counterexample rejected:** non-empty/substituted ID alone cannot authorize termination.
- **Test:** T-45.
- **Trust:** local consistency, not cryptographic ownership; filesystem permissions/external anchor.

## 4. N-01–N-24 disposition

`CLOSED` = normative/testable at contract level, not implemented/independently approved.

| N | Sev | Disposition | Sections | Tests | Residual |
| --- | --- | --- | --- | --- | --- |
| N-01 | High | CLOSED | §8, §9, §11 | T-32, T-50 | Provider policy values |
| N-02 | High | CLOSED | §8, §11 | T-33 | Provider probe policy |
| N-03 | High | CLOSED | §7, §8 | T-34 | Provider visibility model |
| N-04 | High | CLOSED | §7, §12 | T-35 | Key lifetime/provider guarantee |
| N-05 | High | CLOSED | §7, §12 | T-36 | Resource identity/generation |
| N-06 | High | CLOSED | §9, §11 | T-37, T-38, T-52 | Provider totals |
| N-07 | Medium | CLOSED | §7, §11 | T-39 | Descriptor normalization |
| N-08 | Medium | CLOSED | §7, §11 | T-40 | External issuer policy |
| N-09 | Medium | CLOSED | §11 | T-41 | Provider/check producer |
| N-10 | Medium | CLOSED | §9, §11 | T-42 | External schema validators |
| N-11 | Medium | CLOSED | §9, §11 | T-43 | None |
| N-12 | Medium | CLOSED | §7, §8 | T-44 | Provider response shape |
| N-13 | Medium | CLOSED | §7, §8 | T-44 | Provider destroyed evidence |
| N-14 | High | CLOSED | §7, §12 | T-45 | Local binding trust |
| N-15 | Medium | CLOSED | §7 | T-46 | Provider multiple-result behavior |
| N-16 | Medium | CLOSED | §7.1, §12 | T-47 | None |
| N-17 | Low | CLOSED | §4 | T-52 | Provider case sensitivity |
| N-18 | Low | CLOSED | §4 | T-52 | Provider filesystem normalization |
| N-19 | Medium | CLOSED | §10 | T-49 | None |
| N-20 | Low | ACCEPTED_RESIDUAL | §12, §13 | T-17 | Consistent local tamper |
| N-21 | Medium | CLOSED | §12 | T-48 | Single-process only |
| N-22 | Low | CLOSED | §8 | T-51 | Provider eventual completion |
| N-23 | Medium | CLOSED | §8 | T-50 | Historical policy availability |
| N-24 | Medium | CLOSED | §7, §8, §9 | T-50 | Provider/API version values |

No High is `OPEN` or `PARTIALLY_RESOLVED` at contract level. Implementation remains unverified.

## 5. X-01–X-20 contradiction register

| X | Disposition | Resolution | Tests |
| --- | --- | --- | --- |
| X-01 | CLOSED | `NoResourceCleanup`/`UnknownCleanup` reuse `TerminationResult`; no `state` shape | T-01, T-31 |
| X-02 | CLOSED | `INCOMPLETE` added to check outcome; verdict mapping | T-40 |
| X-03 | CLOSED | `expectedOutput.schema` included in applicability | T-42 |
| X-04 | CLOSED | `inspect` added to ambiguous/absence operation | T-44 |
| X-05 | CLOSED | `fer.integrity.intent-integrity-failure` one code | T-50 |
| X-06 | CLOSED | `fer.integrity.stream-truncated` registered | T-37 |
| X-07 | CLOSED | Scalar null vs canonical placement/expected objects specified | T-28 |
| X-08 | CLOSED | `LimitationCode` open string; known registry; unknown surfaced | T-24 |
| X-09 | CLOSED | `TerminateResult` excludes `not_attempted` | T-30 |
| X-10 | CLOSED | Typed exit/egress claims; exact pair | T-18 |
| X-11 | CLOSED | `AmbiguousOutcome.executionState` | T-01 |
| X-12 | CLOSED | `attemptConsumed` defaults true unless known not sent/claimed | T-01 |
| X-13 | CLOSED | `RecoverResult` includes ambiguous/multiple; operation prose aligned | T-46 |
| X-14 | CLOSED | `provider_confirmed_destruction` no absence policy; binding/response digest | T-45 |
| X-15 | CLOSED | `INCOMPLETE` check outcome; cleanup scope | T-40 |
| X-16 | CLOSED | v0.2 semver; legacy free string exempt | T-20 |
| X-17 | CLOSED | `executionDeadlineAt` vs `reconciliationDeadlineAt` | T-47 |
| X-18 | CLOSED | Recovery subject equals cleanup evidence subject | T-46 |
| X-19 | CLOSED | Egress claim checked against request; exit claim consistency-only limitation | T-53 |
| X-20 | CLOSED | Attestation normalized before capabilityDigest; subject/time validated | T-40 |

## 6. RV/G/T traceability

### 6.1 RV-01–RV-20

| RV | Status | v0.2.3.2 location | Tests |
| --- | --- | --- | --- |
| RV-01 | CLOSED | §3, §3.1, §3.2 | T-01, T-31 |
| RV-02 | CLOSED | §10, §11 | T-02 |
| RV-03 | CLOSED | §11 | T-41 |
| RV-04 | CLOSED | §10 | T-05, T-49 |
| RV-05 | CLOSED | §5, §5.1 | T-06, T-28 |
| RV-06 | CLOSED | §9, §11 | T-37, T-38 |
| RV-07 | CLOSED | §9, §11 | T-33, T-38 |
| RV-08 | CLOSED | §8, §11 | T-32, T-33, T-34 |
| RV-09 | CLOSED | §11 | T-40, T-41, T-43 |
| RV-10 | CLOSED | §9, §11 | T-43 |
| RV-11 | CLOSED | §7, §12 | T-35, T-36, T-44 |
| RV-12 | CLOSED | §7 | T-40 |
| RV-13 | CLOSED | §2, §15 | T-20 |
| RV-14 | CLOSED | §7.1, §8 | T-15, T-51 |
| RV-15 | CLOSED | §4 | T-16, T-52 |
| RV-16 | CLOSED | §12 | T-17, T-45 |
| RV-17 | CLOSED | §7, §11 | T-39 |
| RV-18 | PARTIALLY_RESOLVED | §16 / review package | T-22 (meta; fixtures pending) |
| RV-19 | CLOSED | §14 | T-24, T-37 |
| RV-20 | CLOSED | §13 | T-25 |

### 6.2 T-01–T-22

| T | Expected in v0.2.3.2 |
| --- | --- |
| T-01 | Lost create → ambiguous, no receipt/fabricated ID |
| T-02 | Execution PASS + cleanup unknown, separate cleanupVerdict/limitation |
| T-03 | Empty check set → FAIL |
| T-04 | Required check not applicable/missing → FAIL |
| T-05 | Report/receipt mismatch → reject |
| T-06 | Reordered/absent arrays → identical digest; duplicate env rejected |
| T-07 | Unsupported output enforcement → FAIL |
| T-08 | Evidence maxima above request → FAIL |
| T-09 | Short stream no evidence → unknown/incomplete/limitation |
| T-10 | None/partial/duplicate/extra/full artifacts → INCOMPLETE/INCOMPLETE/FAIL/FAIL/PASS |
| T-11 | DELETE 404 → ambiguous/unknown unless policy |
| T-12 | Documented absence with/without registered policy → confirmed/unknown |
| T-13 | Expired/foreign attestation → downgrade, not attested |
| T-14 | Declared idempotency/lookup no key → no creating call |
| T-15 | Near-deadline hanging terminate → independent 30 s cleanup |
| T-16 | Traversal/duplicate/null optional → rejected pre-provider |
| T-17 | Tamper request only vs request+digest → reject/consistency-only |
| T-18 | Duplicate/missing producer claims → FAIL |
| T-19 | Allowlist order permutations → set equality |
| T-20 | Legacy ferVersion absent/`0.1.3` → explicit handling |
| T-21 | Crash after lease claim → bounded/no duplicate in-process |
| T-22 | Two implementations shared fixtures → identical results (meta; fixtures pending) |


RV-01–RV-17, RV-19, RV-20: CLOSED at contract level. RV-18: `PARTIALLY_RESOLVED` — inventory
exists, but no shared fixtures/executed two-implementation matrix; T-22 is a meta-test. N-20 remains
`ACCEPTED_RESIDUAL`.

| G | Doc | Norm | Mech | Test |
| --- | --- | --- | --- | --- |
| G-01 | yes | §3.1, §11 | typed claims + check | T-18 |
| G-02 | yes | §7 | gates + binding | T-35, T-36 |
| G-03 | yes | §1, §4, §5 | strict schema | T-06, T-16 |
| G-04 | yes | §7.1 | split deadlines | T-47 |
| G-05 | yes | §9 | artifact accounting | T-37, T-38 |
| G-06 | yes | §8 | policy registry | T-32 |
| G-07 | yes | §11 | check set/presence | T-41 |
| G-08 | yes | §8 | pending selection | T-02 |
| G-09 | yes | §2, §15 | version rules | T-20 |
| G-10 | yes | §13 | ledger digests | T-25 |
| G-11 | yes | §3, §12, §14 | duplicate error | T-01, T-16 |
| G-12 | yes | §3.1–§13 | schemas | T-22 partial (meta) |

T-01–T-31 are retained with corrections: T-12/T-27 require policy registry input; T-13 is corrected
to expired/foreign attestation; T-29 is withdrawn as a duplicate of T-09; T-22 remains a meta-test
needing fixtures. New T-32–T-61 cover the N/X and F corrections:

| T | Scenario | Expected | Covers |
| --- | --- | --- | --- |
| T-32 | Arbitrary policyRef/responseDigest | FAIL/unknown unless registered policy and digest match | N-01 |
| T-33 | One probe/zero window observed absence | FAIL/unknown | N-02 |
| T-34 | Lookup 404 under eventual consistency without visibility | Unknown/not associated; no confirmed cleanup | N-03 |
| T-35 | Crash after found before binding persistence | No terminate/create; unknown | N-04 |
| T-36 | Key expired/reused returns different/multiple resource | Ambiguous; no terminate of one | N-05 |
| T-37 | `artifactBytes` understates outputs | FAIL | N-06 |
| T-38 | Provider complete with `providerTotalBytes > observedBytes` | FAIL/unknown, not complete | N-06 |
| T-39 | Descriptor provider/slug/version differs from actual | FAIL | N-07 |
| T-40 | Expired/foreign/subject-mismatched attestation | Downgrade/INCOMPLETE | N-08 |
| T-41 | Missing/duplicate `cleanup/1`; conditional check omitted | Report invalid/FAIL | N-09 |
| T-42 | Schema-only expected output | INCOMPLETE | N-10 |
| T-43 | Duplicate artifact IDs/paths | FAIL | N-11 |
| T-44 | Inspect not-found/destroyed mapping | deterministic evidence/confirmed destruction | N-12/N-13 |
| T-45 | Substituted provider ID / intent corrupted | no terminate unless binding valid | N-14 |
| T-46 | Lookup returns multiple resources | multiple/ambiguous, cleanup unknown | N-15 |
| T-47 | Execution vs reconciliation deadline confusion | distinct fields/behavior | N-16 |
| T-48 | Concurrent lifecycle updates / lost binding | version conflict/merge preserves fields | N-21 |
| T-49 | Report executionId swapped | reject | N-19 |
| T-50 | Policy changed/revoked/provider version mismatch | unknown/FAIL; historical exact digest | N-23/N-24 |
| T-51 | Teardown timeout then provider completes | no auto confirm; later policy evidence only | N-22 |
| T-52 | Case/Unicode provider filesystem collision | adapter reject/conformance; no silent merge | N-17/N-18 |
| T-53 | Exit claim differs from receipt; egress claim vs request | consistency limitation/fail | X-19 |
| T-54 | Provider stream evidence missing/mismatched/arbitrary | INCOMPLETE/FAIL; no PASS complete | F-01 |
| T-55 | Absence policy shape/conformance/version/revocation mismatch | unknown/INCOMPLETE; no confirmed | F-02 |
| T-56 | Destruction observation missing/mismatch; sync deletion lacks response digest | no confirmed destruction | F-03 |
| T-57 | Binding generation/tag missing or mismatched under possible reuse | no terminate; cleanup unknown | F-04 |
| T-58 | Producer self-generates stream `complete` and recomputes every digest, untrusted provenance | INCOMPLETE; no complete/PASS | F-01 |
| T-59 | Producer self-generates destruction observation/response and recomputes digests, untrusted provenance | cleanup unknown; no confirmed destruction | F-03 |
| T-60 | Producer self-generates conformance/policy-active artifacts or untrusted registry | unknown/INCOMPLETE; no confirmed absence | F-02 |
| T-61 | Trusted control-plane registry/external provenance matches anchor | eligible for confirmed/PASS under all other checks | F-01/F-02/F-03 |

T-01–T-61 are required contract tests; **none executed against v0.2.3.2**. T-22 needs shared fixtures
and a per-check expected matrix; RV-18 remains partial.

## 7. Compatibility and migration

- v0.2.3.2 remains `contractVersion:'0.2'`; it is a new required-field schema revision. v0.2.2,
  v0.2.3 and v0.2.3.1 receipts/reports lack the v0.2.3.2 provenance fields and are **not
  v0.2.3.2-conformant**.
- Old records MUST be treated as v0.2.2/v0.2.3 legacy/incomplete; no synthesis of policy, binding, response
  bytes, artifact bytes or attestation. Re-execution/reissue is required for v0.2.3.2 conformance.
- v0.1 remains `LegacyVerificationReport`, never v0.2.3 PASS.
- Unsupported migration: no fabricated absent/destroyed evidence, provider binding, policy
  registration, response digest or shared fixtures.

## 8. Provider-specific assumptions

- Absence policy values, response shapes, probe count/window and lookup visibility.
- Idempotency-key lifetime/reassignment and resource identity/generation.
- Provider ID reuse policy.
- Case-insensitive environment/filesystem normalization behavior.
- Attestation issuer/policy authority; FER consumes only an external policy result.
- Provider/API version and multiple lookup-result behavior.

## 9. Residual risk register

**Accepted bounded:** single-process lease/ledger; local consistency-only store; provider TTL as
backstop; provider isolation/egress claims; external secret/configuration authorities; no runtime
implementation or executed tests.

**Unresolved/partial:** RV-18 conformance fixtures/two-implementation execution; provider-specific
policy values; consistent local tamper detection; cross-process CAS/fencing (out of scope).

### Unresolved issues

- RV-18: no shared executable fixtures or completed two-implementation matrix; T-22 remains a
  meta-test.
- Provider-specific absence policies, lookup visibility, idempotency lifetime/resource identity,
  provider/API versions and case/Unicode filesystem behavior require provider conformance evidence.
- External attestation issuer policy and local-storage tamper anchor remain outside FER.
- No v0.2.3.2 implementation or runtime/provider validation exists.

## 10. Implementation-readiness self-assessment

**NOT_READY for implementation authorization.**

All High findings have normative dispositions, but there is no implementation, no executed
v0.2.3.2 conformance suite, no shared interop fixtures and no independent approval. The contract is
review-ready; deployment/implementation claims are not made.

## 11. Change summary vs v0.2.3.2

New v0.2.3.2 docs only. Normative changes: absence policy registry/digests/probes; binding and
idempotency; output accounting/completeness/`INCOMPLETE`; known-ID ownership; descriptor/attestation
binding; check-set presence; report executionId; lifecycle deadlines/versioned updates; limitation
registry; multiple lookup/inspect mappings. v0.2.3 documents remain unchanged.

## 12. Adversarial self-review (new scenarios)

- S-01: policyRef points to a different policy content → digest mismatch, unknown.
- S-02: policy revoked after historical observation → exact historical digest required; otherwise unknown.
- S-03: probe timestamps out of order/one probe → INCOMPLETE.
- S-04: lookup returns two resources → multiple/ambiguous, no terminate.
- S-05: found ID persisted but binding digest changed → no terminate.
- S-06: artifactBytes 0 with 2 MiB outputs → FAIL.
- S-07: provider complete with larger total → FAIL.
- S-08: receipt has duplicate output IDs → FAIL.
- S-09: report omits cleanup check → invalid/FAIL.
- S-10: report executionId swapped → reject.
- S-11: descriptor A attached to actual placement B → FAIL.
- S-12: expired attestation with accepted policy result → downgrade.
- S-13: key reused after expiry returns a different resource → ambiguous, no terminate.
- S-14: lifecycle update drops providerBinding → version/merge rule rejects.
- S-15: exit claim disagrees with receipt → consistency limitation/fail.
- S-16: provider filesystem normalizes paths → adapter conformance/reject.
- S-17: producer fakes `complete`, recomputes stream evidence/digests, untrusted provenance → INCOMPLETE.
- S-18: producer fakes `destroyed`/response, recomputes observation digest, untrusted provenance → cleanup unknown.
- S-19: producer fakes conformance `passed`/policy `active`, recomputes artifacts/digests, untrusted registry → unknown.
- S-20: trusted registry digest/anchor mismatch or external provenance rejected → no confirmation.

Remaining counterexamples: consistent local tamper (accepted residual), provider-specific policies,
untrusted provenance availability and no executed implementation/tests.

## 13. Publication status

- Branch: `docs/fer-v0.2.3.2`
- Files: `docs/fer-execution-contract-v0.2.3.2.md`, `docs/fer-v0.2.3.2-review-package.md`
- v0.2.3.1 documents unchanged.
- Issue #9 remains open; no merge, no implementation authorization.
- Implementation authorization: **NONE**.