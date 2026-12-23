# Experimental FER v0.2 evaluator

**Status: EXPERIMENTAL / NON-NORMATIVE.** This is a reference prototype for the
FER execution-check aggregation and report-validation boundary. It is not a
normative FER implementation, not a conformance claim, and not production
software.

- Baseline: FER execution contract `v0.2.3.3.11`, commit `c10f0fec`, pinned copy at
  [`audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md`](../../audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md).
- Authorization: Issue #37, owner comment `APPROVE — EXPERIMENTAL IMPLEMENTATION GO`.
- Reference evidence: [`docs/g7-audit-report.md`](../g7-audit-report.md),
  [`docs/g7-traceability.md`](../g7-traceability.md),
  [`audits/g7/witnesses/G7-WITNESS-MATRIX.json`](../../audits/g7/witnesses/G7-WITNESS-MATRIX.json).
- Pinned contract status: `DRAFT / NOT NORMATIVE`. Nothing here changes that.

## 1. Purpose and scope

The prototype implements the §10.1 aggregation and report-consistency slice:

1. the exact §11 inventory: 11 execution checks plus the separate `cleanup/1`;
2. admission classification (`ADMITTED`, `ADMISSION_INCOMPLETE`, `ADMISSION_FAIL`)
   from §2.1 SA-08 context conditions;
3. per-check aggregation from predicate outcomes with FAIL dominance and
   independent-predicate preservation (§11.0);
4. the D7-A2 owner-semantics overlay for `output-digest/1 = NOT_APPLICABLE`,
   explicitly labeled and never applied to a check outcome;
5. separate `cleanup/1` evaluation and `cleanupVerdict` mapping
   (`PASS → confirmed`, `INCOMPLETE → unknown`, `FAIL → failed`) with the
   §10.1 step-6 receipt-claim consistency table;
6. mid-verification context-mutation abort;
7. report validation for the implemented subset (§10.1 step 8), canonical
   array ordering (§3.1.1) and an experimental envelope that keeps the baseline
   and the applied aggregation semantics attached to every serialized report.

The evaluator consumes **predicate outcomes**, not wire bytes. Computing the
individual check predicates from a v0.2 `ExecutionRequest`, `ExecutionReceipt`
and `VerificationInput` is outside this slice (see §7).

## 2. Independence from PAP

The FER evaluator is an independent execution-contract evaluator. It does not:

- import or depend on `pap-verifier`;
- parse PAP packages, apply PAP trust policy, verify signatures, or aggregate PAP
  verdicts;
- reuse PAP check IDs, report types or verdict semantics as FER definitions;
- claim that a FER `PASS` establishes PAP validity, or the reverse.

FER owns the execution inventory, admission, execution aggregation, cleanup
evaluation and FER report consistency. PAP remains the independent
assurance-package verification layer. Feeding FER reports into a PAP package is
out of scope.

## 3. Relationship to the existing v0.1 verifier

`src/verifier.ts` implements the repository's v0.1 contract (`src/contract.ts`,
`ferVersion: '0.1'`). It is left untouched. The experimental evaluator does not
migrate, wrap or reinterpret it.

| Aspect | Existing v0.1 verifier | Pinned v0.2.3.3.11 contract |
| --- | --- | --- |
| Version fields | `ferVersion: '0.1'` on request and receipt | `contractVersion: '0.2'` on the wire plus a semver `ferVersion` on receipts/reports; the request MUST NOT carry `ferVersion` or `requestDigest` |
| Check inventory | 7 checks: `task-binding/1`, `input-digest/1`, `output-digest/1`, `egress-policy/1`, `lifecycle/1`, `output-bounds/1`, `producer-claims/1` | 11 execution checks (`contract/1`, `request-binding/1`, `task-binding/1`, `placement/1`, `input-digest/1`, `output-digest/1`, `output-limit/1`, `egress-policy/1`, `lifecycle/1`, `producer-claims/1`, `capabilities/1`) plus separate `cleanup/1` |
| Check metadata | none | every check carries `scope: 'execution' \| 'cleanup'` |
| Report | single `verdict`; no `contractVersion`, digests or cleanup dimension | `verdict` from execution checks only plus independent `cleanupVerdict`; `requestDigest`/`receiptDigest` binding |
| Output check | structural + recomputation, no N/A | authoritative §11.3 O-01–O-16 decision table; `NOT_APPLICABLE` only for O-01 |
| Admission | not modeled | SA-08 `VerifierContext` admission matrix; independent predicate preservation (SA-09) |
| Cleanup | receipt field only, no verdict | evaluated `cleanup/1` plus claim-consistency table; never enters execution `verdict` |
| No-branch state | not reachable | literal step 7 has no branch for W1-O01 (N/A present, no FAIL/INCOMPLETE) |

The v0.1 limitation codes (for example `fer.integrity.outputs-not-recomputed`)
are not v0.2 codes and are not reused. v0.1 receipts MUST NOT become v0.2 PASS
reports.

## 4. Module map

| File | Contents |
| --- | --- |
| `src/experimental/fer-types.ts` | check inventory, scopes, outcome/verdict/admission vocabularies, report subset |
| `src/experimental/fer-evaluator.ts` | admission classification, §11.0 check aggregation, `cleanup/1` evaluation, step-7 computation, D7-A2 overlay, mutation abort, `evaluate()` |
| `src/experimental/fer-report.ts` | report validation (step-8 subset), §3.1.1 canonical ordering, deterministic serialization subset, experimental envelope |
| `src/experimental/index.ts` | experimental surface |
| `tests/experimental/cp-scenarios.spec.ts` | CP-01–CP-10 |
| `tests/experimental/fer-report.spec.ts` | inventory, admission, aggregation, cleanup, mutation, validation, serialization |
| `tests/experimental/fixtures.ts` | predicate-level fixtures |

No provider, network, credential or deployment code is involved.

## 5. Source-to-code traceability

| Rule | Pinned source | Code | Test |
| --- | --- | --- | --- |
| 12-row inventory, exact IDs | §11 `CheckId` + inventory table | `fer-types.ts` `EXECUTION_CHECK_IDS`, `CHECK_IDS` | `fer-report.spec.ts` "is exactly 11 unique..." |
| One check per row, no missing/duplicate/unknown | §11 intro; §10.1 step 8 | `fer-evaluator.ts` `validateEvaluationInput`; `fer-report.ts` `validateReport` | "rejects missing, duplicate and unknown check IDs"; "rejects missing, duplicate, unknown and scope-mismatched checks" |
| Scope metadata | §11 `VerificationCheck.scope` | `CHECK_SCOPES`, `validateReport` | scope case in the same test |
| N/A only for `output-digest/1` under O-01 | §11; §11.3 definitions | `validateEvaluationInput`, `validateReport` | "rejects a NOT_APPLICABLE outcome outside output-digest/1"; "rejects a check-level NOT_APPLICABLE rewritten to PASS" |
| Admission statuses and FAIL dominance over INCOMPLETE | §2.1 SA-08 matrix | `classifyAdmission` | "FAIL admission conditions dominate INCOMPLETE conditions" |
| Missing context is INCOMPLETE admission | §2.1 SA-08 | `ADMISSION_RULES['context-missing']` | CP-03 |
| Invalid context/anchor/registry integrity is FAIL admission | §2.1 SA-08 | `ADMISSION_RULES` | CP-04, CP-07; "ADMISSION_FAIL cannot produce a report PASS" |
| Independent predicates always evaluated | §10.1 step 3; §11.0 | `aggregateExecutionCheck`, non-admitted branches | CP-02, CP-08 |
| Independent FAIL dominates admission INCOMPLETE | §11.0 aggregation bullets | `aggregateExecutionCheck` `ADMISSION_INCOMPLETE` branch | CP-08; "FAIL dominates INCOMPLETE" |
| Context-dependent checks cannot PASS under non-admitted context | §10.1 step 4; §11.0 | `aggregateExecutionCheck` | CP-03, CP-05, CP-06 |
| `ADMISSION_FAIL` forces context-dependent checks FAIL | §11.0 | `aggregateExecutionCheck` `ADMISSION_FAIL` branch | CP-04 |
| Narrow `output-digest/1` retention when no context predicate applies (D8-B2) | §11.0 output-digest row; §11.3 | `aggregateExecutionCheck` output-digest exception | CP-07 |
| `cleanup/1` is cleanup-scope only | §10 report rules; §11 verdict rules | `aggregateCleanup`, `aggregateExecutionVerdict` filters execution checks | CP-09; "cleanup FAIL leaves an all-execution-PASS verdict at PASS" |
| Cleanup condition precedence | §10.1 step 5 table | `aggregateCleanup` | cleanup claim-consistency cases |
| Cleanup claim consistency | §10.1 step 6 table | `aggregateCleanup` admitted branch | nine evidence × claim cases |
| `cleanupVerdict` mapping | §10 report table | `cleanupResult`, `validateReport` | "maps cleanup/1 ..." |
| Provider-response-only confirmation is unauthenticated | §8.1 R7-05 | `aggregateCleanup` `providerResponsesOnly` | "provider-response-only confirmation cannot confirm cleanup" |
| Mid-verification mutation aborts fail-closed | §2.1; §10.1 step 4; §11.0 | `contextMutationReport`, `evaluate` | "aborts fail-closed..." |
| Step-7 verdict aggregation | §10.1 step 7 | `aggregateExecutionVerdict` | CP-01–CP-10 |
| Report consistency, no PASS/confirmed under non-admitted context | §10.1 step 8; §11 verdict rules | `validateReport` | "rejects PASS/confirmed under non-admitted context"; "rejects a report claiming PASS after a mutation" |
| Canonical array ordering | §3.1.1 | `canonicalizeReport` | "canonicalizes checks by id..."; "produces the same bytes for permuted report arrays" |
| Limitation codes | §14 | string literals in `fer-evaluator.ts`, `validateReport` code-shape check | CP/validation assertions |
| Runtime context-predicate union guard | §11.0 predicate classification (fail-closed input handling) | `isPredicateEvaluation` (discriminant plus `evaluated.outcome`/`limitations`), `validateEvaluationInput`, defensive normalization in `aggregateExecutionCheck` | "rejects an unknown context predicate discriminant at runtime"; "rejects malformed evaluated payloads, not just the discriminant" |
| Baseline and aggregation semantics travel with the report | prototype safety boundary (not a FER clause) | `ExperimentalEnvelope`, `createExperimentalEnvelope` (semantics derived from `step7`), `createExperimentalEnvelopeForReport` (rejects inconsistent combinations), `serializeExperimentalEnvelope` | "the experimental envelope carries the baseline and the D7-A2 semantics"; "rejects an inconsistent report/semantics combination" |

### Owner-selected overlay (not source)

| Overlay | Origin | Code | Test |
| --- | --- | --- | --- |
| D7-A2: `NOT_APPLICABLE` is neutral only in the all-applicable-checks-PASS condition | G6 #21 owner decision record, applied experimentally | `aggregateExecutionVerdict` `ownerD7A2` | CP-01; CP-10 guard |

D7-A2 is not normative contract text and is not promoted here. The evaluator
keeps `literal`, `section110` and `ownerD7A2` verdicts side by side in
`Step7Result`, and the applied semantics are recorded (`'literal'` or
`'owner-d7a2'`). The check outcome stays `NOT_APPLICABLE`; only the report
aggregate treats it as neutral.

## 6. Fail-closed behavior

`evaluate()` returns `{ kind: 'rejected', problems }` instead of a report when:

- the execution inventory is empty, missing a check, duplicated or unknown;
- a check declares an outcome or context shape it cannot have (for example
  `NOT_APPLICABLE` outside `output-digest/1`, an unknown context discriminant,
  or an `evaluated` context without a valid non-N/A outcome or with malformed
  limitations);
- receipt cleanup input is structurally invalid (`not_attempted` in a v0.2
  receipt, forbidden cleanup/evidence pair) — mirroring §10.1 step 1, no report;
- no report verdict is defined (`step7-no-branch`) under the selected
  semantics;
- aggregation would produce `PASS` without admitted context.

`validateReport()` independently rejects reports whose inventory, scopes,
applicability, verdict, `cleanupVerdict`, limitations or mutation shape disagree
with the pipeline. `createExperimentalEnvelopeForReport()` also rejects a
report/semantics pair whose verdict does not follow from that semantics.

## 7. Intentionally unimplemented

This slice does **not** implement, and makes no claim about:

- strict v0.2 schemas/parsers for `ExecutionReceipt`, `VerificationInput`,
  `VerifierContext`, registry snapshots or evidence payloads. (`ExecutionRequest`
  ingress is implemented separately by E1a in
  [`fer-wire-ingress.md`](fer-wire-ingress.md); it is not part of this evaluator
  slice and does not change its behavior.)
- digest computation (`requestDigest`, `receiptDigest`, `reportDigest`,
  `entryDigest`, `registryDigest`, `contextDigest`, `policyDigest`,
  `responseShapeDigest`, `artifactDigest`, `responseDigest`,
  `destructionObservationDigest`);
- trust-anchor validation, registry resolution, `trusted_registry` provenance
  construction, evidence-to-payload binding or absence-policy verification;
- JSON Schema Draft 2020-12 validation, validator execution/timeout isolation,
  strict UTF-8/JSON/duplicate-key parsing;
- concrete per-check predicates over wire bytes; the caller supplies predicate
  outcomes;
- provider-response authentication (deferred in the contract itself);
- full §10.1 step-8 conformance: the report subset omits `ferVersion`,
  `requestDigest`, `receiptDigest` and `reportDigest`; the envelope is an
  experimental wrapper, not a FER wire object;
- full RFC 8785 JCS: `canonicalJson` is a deterministic subset (sorted keys,
  canonical report arrays, no number canonicalization or Unicode
  normalization);
- v0.1 → v0.2 migration, PAP integration, providers, Sandcovery/E2B, DSH,
  federation scheduling, identity/trust authority or deployment.

## 8. Running it

```bash
bun test tests/experimental
bun run check
```

The suite is deterministic, offline and needs no credentials.
