# FER v0.2.2 review package

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.

This package accompanies `docs/fer-execution-contract-v0.2.2.md`. It contains the RV disposition
matrix, G traceability, conformance inventory, compatibility notes, residual risks, change summary
and adversarial self-review. It does not claim implementation, test execution or audit closure.

## 1. Files changed

- `docs/fer-execution-contract-v0.2.2.md` — normative v0.2.2 contract draft.
- `docs/fer-v0.2.2-review-package.md` — this package (matrices, conformance, residuals).

No runtime code, adapters, tests, package configuration, RFC #46, DSH #35 or architecture-gate
status was changed.

## 2. RV-01–RV-20 disposition matrix

Status `CLOSED` means the required normative behavior is specified and testable at the contract
level. It does not mean implemented, executed, or independently validated.

| ID | Sev | Original problem | Normative change | Schema/predicate/section | Tests | Status | Remaining risk |
| --- | --- | --- | --- | --- | --- | --- | --- |
| RV-01 | High | No typed unknown/no-provider-ID outcome; receipt fabricates facts | `RunOutcome` union: receipt/not_created/ambiguous/preflight_failed; receipt only with provider facts | §3, §3.1, §3.2 | T-01, T-11 | CLOSED | No implementation; no cross-implementation run |
| RV-02 | High | PASS can coexist with unknown/failed cleanup | Separate `verdict` and `cleanupVerdict`; cleanup check has cleanup scope; mandatory limitations; PASS never implies confirmed cleanup | §10, §11 | T-02 | CLOSED | Consumer must check both verdicts |
| RV-03 | High | Empty/duplicate/self-declared checks can PASS | Exact check registry, derived applicability, exactly-one, duplicate/unknown/missing fail; `NOT_APPLICABLE` only output-digest no-obligation | §11 | T-03, T-04, T-18 | CLOSED | Implementations must share registry |
| RV-04 | High | Report not bound to request/receipt | `requestDigest` + `receiptDigest`; consumer recomputation/rejection | §10 | T-05 | CLOSED | Legacy request binding absent by design |
| RV-05 | High | Prose-only intent; non-reproducible digest | Complete `ExecutionIntent`, normalization, JCS, two vectors | §5, §5.1 | T-06 | CLOSED | RFC 8785 implementation must be exact |
| RV-06 | High | Output-limit PASS with unsupported enforcement/self-declared limits | Evidence maxima equal request; unsupported enforcement FAIL; observed constraints | §9, §11 | T-07, T-08 | CLOSED | Provider limits may be unobservable; then FAIL/unknown |
| RV-07 | High | Short stream treated as complete | Typed completeness evidence; complete requires provider evidence; unknown makes output-limit INCOMPLETE | §9 | T-09, T-29 | CLOSED | Provider completeness reporting external |
| RV-08 | High | Generic 404 can become confirmed absence | 404 default ambiguous; registered provider absence policy for confirmed; delete/lookup separated | §8 | T-11, T-12 | CLOSED | Provider policy values remain external |
| RV-09 | High | Check predicates underspecified | Full check inventory with inputs/applicability/predicates/results | §11 | T-03, T-04, T-10, T-18, T-19 | CLOSED | Per-check fixtures required |
| RV-10 | Medium | Artifact byte source/provenance undefined | `VerificationInput`, `VerificationArtifacts`, caller-supplied consistency-only provenance | §9, §11 | T-10 | CLOSED | Bytes are not provider-authenticated |
| RV-11 | High | Recovery gates/lookup key/operation undefined | Named assurance gates, `lookupByExecutionId(executionId)`, deterministic selection | §7 | T-14 | CLOSED | Provider lookup support remains provider-specific |
| RV-12 | Medium | Assurance order undefined; unsupported in two domains | Total order/truth table; unsupported only capability value; external attestation policy result | §7 | T-13 | CLOSED | Issuer trust remains external |
| RV-13 | Medium | Version taxonomy conflated | `contractVersion` `'0.1'|'0.2'`; `ferVersion` semver implementation; document revision not wire | §2, §15 | T-20 | CLOSED | v0.2.1 receipts need reissue/re-execution |
| RV-14 | Medium | Teardown starved by execution deadline | Independent 30 s teardown budget; execution deadline excludes terminate | §7.1, §8 | T-15 | CLOSED | Provider may ignore cancellation |
| RV-15 | Medium | Path/input invariants dropped | Absolute normalized paths, traversal/duplicate/size/command limits, validation order | §4 | T-16 | CLOSED | Path normalization must match provider |
| RV-16 | Medium | Lifecycle/tamper boundary unclear | Versioned `LifecycleRecord`; consistency-only digest; explicit non-tamper guarantee | §12 | T-17 | CLOSED | Consistency-only by design; consistent local tamper is undetectable |
| RV-17 | Medium | Descriptor not consumed; reported_only egress passes | `capabilityDigest` + `capabilities/1`; egress/TTL/termination truth rules | §7, §11 | T-13, T-23 | CLOSED | Provider claims are still claims |
| RV-18 | Medium | Conformance plan is a slogan | Full T inventory, expected outcomes, two-implementation requirement | §16, §3 | T-01–T-22, T-23–T-31 | CLOSED | Tests not executed; no claim of passing |
| RV-19 | Low | Two limitation representations/code registry absent | Single `Limitation{code,detail?}`; stable registry; receipt/report rules | §14 | T-24 | CLOSED | New codes need registry revision |
| RV-20 | Low | Ledger digest/scope undefined | JCS SHA-256 record digest, identical/conflict rules, single-process scope | §13 | T-25 | CLOSED | No cross-process or tamper guarantee |

No finding is marked implemented. T-01–T-31 are required contract tests, not executed results.

## 2.1 F-01–F-05 disposition

Status `ADDRESSED` means normative contract text/schema/predicate is present; it is **not** an
independent closure. The observations require re-review.

| F | Sev | Observation | Normative change | Section | Tests | Status | Residual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | High | Lookup absence requires fabricated provider ID | `CleanupSubject` provider_resource/execution_lookup; `RecoveryOutcome.absent`; evidence subject | §7, §8 | T-11, T-12, T-27 | ADDRESSED | Lookup policy/provider support external |
| F-02 | Medium | Array normalization not deterministic | Code-point comparator, no Unicode normalization, path/duplicate rules, sort table | §5 | T-06, T-28 | ADDRESSED | Vectors unchanged; ASCII only |
| F-03 | High | Completeness evidence insufficient | Typed provider/adapter/unknown evidence; complete requires provider evidence; unknown INCOMPLETE | §9, §11 | T-09, T-29 | ADDRESSED | Provider completeness reporting external |
| F-04 | High | Known-ID recovery assurance/operations underspecified | `inspect`/`terminate`/`lookupByExecutionId` contracts, assurance gates, errors/timeouts | §7, §12 | T-14, T-15, T-30 | ADDRESSED | Provider operation support external |
| F-05 | Medium | Cleanup state mismatch across receipt/report/legacy | `ReceiptCleanupResult`, `V02CleanupVerdict`, legacy-only not_attempted, cleanup/1 rules | §3.1, §8, §10, §11 | T-02, T-31 | ADDRESSED | Legacy source must explicitly record state |

## 3. G-01–G-12 traceability

| G | Decision | Normative location | Conformance |
| --- | --- | --- | --- |
| G-01 | Remove outputs claim; required claims exact; duplicates fail | §3.1, §11 | T-18 |
| G-02 | Independent recovery capabilities; deterministic selection | §7 | T-14 |
| G-03 | `requestDigest` not a wire field; strict ingress | §4, §5 | T-06, T-16 |
| G-04 | `executionDeadlineMs`; separate lifecycle/cleanup budgets | §7.1 | T-15 |
| G-05 | Typed output limits/stream evidence | §9 | T-07, T-08, T-09 |
| G-06 | Docs + conformance sufficient; attestation optional | §8 | T-12 |
| G-07 | Required check set and verdicts | §11 | T-03, T-04, T-10 |
| G-08 | `cleanup_pending` initial; pending selection | §8 | T-02 |
| G-09 | `contractVersion`/`ferVersion` taxonomy | §2, §15 | T-20 |
| G-10 | Ledger conflict semantics | §13 | T-25 |
| G-11 | Preflight before begin; duplicate ID error | §3, §12 | T-01, T-16 |
| G-12 | Complete normative schemas | §3.1, §4, §7, §9, §10, §12, §13 | T-22 |

## 4. Conformance inventory (T-01–T-31)

All cases are required. “Expected” is the contract expectation, not an executed result. “Type” is
positive (P), negative (N), ambiguity (A) or interop (I).

| ID | Setup | Fault/action | Expected result | Invariant | Type |
| --- | --- | --- | --- | --- | --- |
| T-01 | Fake adapter, create POST lost | Run | `RunOutcome.kind='ambiguous'`; no receipt; no fabricated provider ID/placement; cleanup `unknown` | No fabricated provider facts | A |
| T-02 | Receipt with `ambiguous_404` | Verify | Execution `PASS`, `cleanupVerdict='unknown'`, mandatory `fer.integrity.cleanup-unconfirmed`; never PASS implying confirmed cleanup | PASS ≠ cleanup confirmed | A |
| T-03 | Report with empty `checks` | Attempt PASS | `FAIL` (missing required checks); no PASS | Required checks non-vacuous | N |
| T-04 | v0.2 report with request-binding marked not applicable | Verify | `FAIL`; request-binding is always required | Applicability contract-derived | N |
| T-05 | PASS report for receipt A | Pair with receipt B | Reject; `receiptDigest`/`requestDigest` mismatch | Verdict non-transferable | N |
| T-06 | Fixed request, reordered arrays/omitted optionals | Compute digest twice | Identical digest; duplicate env name rejected | Canonicalization deterministic | P/I |
| T-07 | Receipt `enforcement:'unsupported'` | Output-limit verify | `FAIL` | No PASS without enforcement | N |
| T-08 | Evidence maxima above request limits | Output-limit verify | `FAIL` | Evidence cannot set its budget | N |
| T-09 | Short stream, no length/completeness evidence | Collect/verify | `completeness.kind='unknown'`; `output-limit/1` INCOMPLETE + `fer.integrity.stream-completeness-unknown`; not complete | No silent truncation | A |
| T-10 | Artifact bytes none/partial/extra/full | Output-digest verify | `NOT_EVALUATED`→INCOMPLETE / INCOMPLETE / FAIL / PASS | Exact complete set required | P/N |
| T-11 | DELETE returns 404 | Build termination result | `ambiguous_404` → `cleanup_unknown` unless registered policy | 404 is not destruction | A |
| T-12 | Documented absence with/without policy | Build termination result | Confirmed only with registered policy + conformance evidence; otherwise unknown | Documentation basis required | P/N |
| T-13 | Descriptor `assurance:'unsupported'`, `value:'sync_destroyed'` | Evaluate sync deletion | Rejected; unsupported is not assurance | No enum-order satisfaction | N |
| T-14 | Idempotency `declared`; lookup without key | Reconcile | No creating recovery/provider call | Creating calls require satisfied gates | N |
| T-15 | Execution deadline nearly exhausted; terminate hangs | Run | Teardown gets independent 30 s; cleanup evidence recorded; no false confirmation | Cleanup budget independent | A |
| T-16 | `path:'../x'`; duplicate input IDs | Ingress | Rejected before adapter; 0 provider calls | Ingress validation | N |
| T-17 | Persisted record: tamper request only / request+digest | Reconcile | Request-only rejected; request+digest accepted only as consistency-only, not tamper evidence | No authenticity overclaim | A/N |
| T-18 | Duplicate/missing producer claims | Verify | `FAIL` | Exactly exit/egress claims, unique | N |
| T-19 | Allowlist `['a','b']` vs `['b','a']` | Egress verify | PASS (set equality) | One egress semantics | P |
| T-20 | Legacy receipt `ferVersion` absent / `'0.1.3'` | Build legacy report | `'0.1'` + limitation / `'0.1.3'` carried | One version meaning | P/N |
| T-21 | Crash after lease claim, restart | Reconcile | Lease expires; attempt consumed; no duplicate in-process claim | Bounded reconciliation | A |
| T-22 | Two implementations, same fixtures | Run matrix | Identical canonical digests, per-check outcomes and verdicts | Interoperability | I |
| T-23 | Provider `egress:'reported_only'`, request `deny_all` | Verify | `INCOMPLETE` + `fer.trust.egress-not-enforced`; `unsupported` → FAIL | Capability weakness visible | N |
| T-24 | Receipt/report with a limitation | Verify location/code | Single `Limitation[]` object; stable code; no string[] field | One representation | P/N |
| T-25 | Ledger same execution ID, reordered/identical vs different content | Record | Identical returns existing; different raises `LedgerConflictError`; original preserved; no lifecycle change | Content conflict, not serialization | P/N |
| T-26 | Lifecycle record malformed schema/version; known ID present | Reconcile | Reject creating recovery; known-ID terminate may proceed; limitation recorded | Integrity vs cleanup independence | A/N |
| T-27 | Lookup-based absence, no provider ID, with/without policy | Recover by `lookupByExecutionId` | Confirmed `RecoveryOutcome.absent` with `subject.kind='execution_lookup'`, no fabricated ID, only with registered lookup policy; otherwise `ambiguous`/unknown; no receipt | Absence subject binding | A/N |
| T-28 | Reordered arrays, Unicode/case variants, duplicate env names | Canonicalize | Defined code-point ordering and duplicate rejection; vectors unchanged for ASCII | Deterministic normalization | P/N |
| T-29 | Provider short stream, no length/statement | Output-limit verify | `completeness.kind='unknown'`; `output-limit/1` INCOMPLETE + limitation; no complete claim | Completeness provenance | A |
| T-30 | Known-ID inspect/terminate with declared vs documented assurance; invalid intent/secrets | Reconcile/terminate | Operation eligibility declared; confirmed claim only documented; known-ID proceeds without secrets/intent | Recovery operation contracts | P/N |
| T-31 | Receipt/report with `not_attempted`; legacy source with/without state | Validate | v0.2 receipt/report invalid; legacy not_attempted only if explicitly recorded, else unknown | Report/receipt state compatibility | N |

Additional cases may be added for new rules; T-01–T-31 are the minimum.

## 5. Compatibility and migration

### v0.2.1 → v0.2.2

Changes:

- Added `RunOutcome` and explicit non-created/ambiguous outcomes.
- Added `actualPlacement`, `requestDigest`, `receiptDigest`, `capabilityDigest` and complete schemas.
- Added execution/cleanup verdict separation and cleanup limitations.
- Added canonical intent and canonicalization vectors.
- Added typed output/stream/completeness evidence.
- Added provider absence policy requirements.
- Added required-check predicates and exact check set.
- Added lifecycle record schema and consistency-only integrity boundary.
- Added limitation registry and ledger digest/scope rules.

Old v0.2.1 receipts are **not v0.2.2-conformant**: they lack mandatory fields and may contain
prose-era shapes. A v0.2.2 verifier MUST reject them as `FAIL`/`INCOMPLETE`. Migration cannot
fabricate provider facts, output bytes, cleanup evidence or canonical intent. Re-execution/reissue
under v0.2.2 is required.

### v0.1 → v0.2.2

v0.1 receipts use `LegacyVerificationReport`, never v0.2 PASS. `requestDigest` is `null` when the
source has no binding and a mandatory legacy limitation is added. `receiptDigest` is computed over
the v0.1 receipt (`fer.receipt.v0.1` domain). Missing `ferVersion` becomes `'0.1'` plus a
limitation; present `'0.1.3'` is carried verbatim.

### Unsupported migration

- No synthesis of request binding, actual placement, output evidence, cleanup evidence or
  capability descriptor.
- No promotion of v0.1/v0.2.1 reports to v0.2.2 PASS.
- No cross-process ledger/lifecycle migration guarantee.

## 6. Residual risk register

| Risk | Why outside v0.2.2 | Current mitigation/limitation | Blocks authorization? |
| --- | --- | --- | --- |
| Provider-specific observed-absence policy/window | Provider API semantics are external | Registered policy + conformance test required; default 404 ambiguous | No contract blocker; provider follow-up |
| Attestation/issuer trust | FER is not a trust authority | `attested` requires external policy result; otherwise downgraded/limitation | No contract blocker; external policy |
| Secret authority and `secret_ref` syntax | Identity/secret authority is external | Reference identity in intent; known-ID cleanup independent | No contract blocker |
| Canonical `configurationDigest` | Configuration identity authority is external | Optional; missing → limitation; requested mismatch fails | No contract blocker |
| Cross-process lease CAS/fencing | Explicitly out of scope | Single-process scope; one reconciler requirement | No contract blocker; deployment constraint |
| Provider isolation and independently attested egress | No attestation service in scope | Capability/limitation, `reported_only` INCOMPLETE, unsupported FAIL | No contract blocker; provider claim |
| Provider TTL as backstop | Provider enforcement external | FER deadline required; unsupported TTL FAIL | No contract blocker |
| Local lifecycle/ledger not cross-process safe or tamper-evident | No distributed coordination/key management | Consistency-only digest; explicit non-guarantee; file permissions/external anchor | No contract blocker |
| Lookup absence policy/provider support | Provider-specific | `CleanupSubject.execution_lookup`; registered policy + conformance; no provider ID fabricated | No contract blocker; provider follow-up |
| Known-ID operation assurance | Provider-specific | `declared` allows attempt; confirmed requires `documented`; evidence rules | No contract blocker |
| No v0.2.2 implementation / tests not executed | Documentation-only task | Conformance inventory is a requirement, not a result | **Yes for implementation authorization** |
| Baseline tests represent v0.1, not v0.2.2 | No v0.2.2 code | Do not treat 49/2 as v0.2.2 evidence | **Yes for authorization** |

## 7. Change summary

| File | Sections changed/created |
| --- | --- |
| `docs/fer-execution-contract-v0.2.2.md` | New v0.2.2 draft: status/versioning, RunOutcome, request/path invariants, canonical intent/vectors, receipt/schemas, recovery/capabilities/assurance, cleanup/absence/teardown, output/stream/artifact evidence, report binding/verdicts, required checks/predicates, lifecycle/integrity/lease, ledger, limitation registry, compatibility, conformance reference, residuals. |
| `docs/fer-v0.2.2-review-package.md` | RV disposition, G traceability, T-01–T-31 inventory, compatibility/migration, residual risks, change summary, self-review, publication status. |

Targeted F-01–F-05 changes: `CleanupSubject`/lookup absence, deterministic array comparator,
typed stream-completeness evidence, known-ID/lookup operation contracts, and receipt/report/legacy
cleanup-state separation. Exact sections: §3.1, §4, §5, §7, §8, §9, §10, §11, §12, §16.

No source, adapter, test, package, RFC #46, DSH #35 or architecture-gate changes.

## 8. Adversarial self-review

| Counterexample | Result under v0.2.2 | Residual? |
| --- | --- | --- |
| Lost create response | `ambiguous` outcome; no receipt/provider ID; cleanup unknown | No |
| Report replay with another receipt | `receiptDigest`/`requestDigest` mismatch → reject | No |
| Empty/duplicate/missing checks | `FAIL`; exact required check set | No |
| Required check marked not applicable | `FAIL` except output-digest no-obligation | No |
| PASS with unknown/failed cleanup | Execution PASS may coexist, but `cleanupVerdict` and mandatory limitation; consumer must check | No semantic bypass; policy choice |
| 404 claims absence | `ambiguous_404`/unknown unless registered policy | Provider policy external |
| Silent stream truncation | `completeness:'unknown'` + limitation; not complete | Provider behavior |
| Unsupported enforcement | `FAIL` | No |
| Recovery without gate/key | No creating/lookup call; `cleanup_unknown` | Provider support external |
| Canonicalization disagreement | Normative schema/JCS/vectors; reordering/defaults defined | RFC 8785 implementation exactness |
| Malformed lifecycle record | Schema/version failure; no creating recovery; known-ID cleanup allowed | No |
| Tamper request + digest consistently | Undetectable by unkeyed local digest; documented consistency-only residual | Yes, accepted residual |
| Unknown output schema | `NOT_EVALUATED`/INCOMPLETE, not PASS | External schema authority |
| `reported_only` egress | `INCOMPLETE` + limitation; unsupported FAIL | Provider claim |
| Ledger same content reordered | JCS digest identical; no conflict | No |
| Cross-process duplicate recovery | Not safe; single-process scope documented | Yes, out of scope |
| Lookup absence without provider ID | `RecoveryOutcome.absent` uses `execution_lookup` subject; no receipt; policy required | No provider-ID fabrication; provider policy external |
| Reordered Unicode/case variants | Code-point comparator, no normalization/case folding; duplicates rejected | No |
| Short stream with no provider statement | Typed `unknown` completeness; output-limit INCOMPLETE + limitation | Provider reporting external |
| Known-ID with declared-only assurance | Attempt allowed; confirmed evidence requires documented; cleanup may be unknown | No overclaim |
| Receipt/report `not_attempted` | v0.2 receipt/report invalid; legacy only if explicit | No state mismatch |

## 9. Open questions

1. Exact `secret_ref` syntax and resolution authority (adapter/control plane vs UIA).
2. Canonical `configurationDigest` format and authority; optional in v0.2.2.
3. Provider-specific absence policy values, probe count/window, and registration authority.
4. External attestation policy/issuer-trust model; FER only consumes the policy result.
5. Cross-process CAS/fencing and durable lease design; explicitly deferred.
6. Federation-wide publication location; RFC remains in `fer-poc`.
7. Provider-specific lookup absence policies and the evidence threshold for known-ID operation
   assurance.

## 10. Publication status and authorization

- Branch: `docs/fer-v0.2.2`.
- Document: `docs/fer-execution-contract-v0.2.2.md`.
- Package: `docs/fer-v0.2.2-review-package.md`.
- Issue #9 body remains the v0.2.1 history; a v0.2.2 comment is published separately.
- No implementation code, no provider replacement, no DSH integration, no architecture-gate
  closure, no audit-finding closure.
- Implementation authorization: **NONE**. A separate independent review and authorization
  decision are required.