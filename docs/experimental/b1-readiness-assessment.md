# B1 Readiness Assessment

**Status:** ASSESSMENT ONLY · **no B1 Implementation GO** · no code, contract, M0 or runtime change.
**Repository state:** `agent-federation/fer-poc` `main` @ `e6fc913` (PR #45 merged), working tree clean.
**Pinned contract:** FER execution contract `v0.2.3.3.11`, commit `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE` (unchanged).

**Canonical inputs:**
- `docs/experimental/e1c-independent-predicate-design.md` (E1c design audit, PR #43).
- `docs/experimental/e1c-owner-decisions-q1-q2-q9.md` (owner decisions, PR #44/#45).
- `src/experimental/fer-evaluator.ts`, `src/experimental/fer-types.ts` (M0, unchanged).
- `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md` (pinned contract copy, sha256 `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`).

Evidence tags: **[FACT]** verified in the repository; **[ANALYSIS]** the author's reading; **[RECOMMENDATION]** proposal only.

---

## 1. Executive verdict

**[RECOMMENDATION] READY WITH CONDITIONS.**

B1 is specified well enough to be implemented as a bounded, experimental, non-normative slice, but not unconditionally.

| # | Condition |
| --- | --- |
| C1 | **B1 Implementation GO is still an owner decision.** This assessment does not grant it. |
| C2 | `capabilities/1` M0 projection keeps the existing `capability-context-applicability-undetermined` rejection. The Q9-B `applicability-undetermined` variant is **not** introduced. |
| C3 | No M0 schema, evaluator, aggregation, admission or reporting change. M0-G1, M0-G2 and M0-G3 remain documented gaps, so B1 must not claim full §11.0 limitation preservation. |
| C4 | Q3–Q8 remain unaccepted design-local readings; the implementation must use the recorded conservative behaviour and label it. |
| C5 | Scope is exactly the 55 B1 predicates; B2, B3 and C are excluded. |

No canonical B1 source is missing. One merged document is stale (§3.4).

---

## 2. B1 predicate inventory

**B1 total: 55 predicates [FACT]** (`e1c-independent-predicate-design.md` §8.1).

| Check | B1 predicates | Count | Status after Q1/Q2 | Remaining dependency |
| --- | --- | ---: | --- | --- |
| `contract/1` | CT-02–CT-04 | 3 | Ready | CT-05 descriptor is A/B2 → check stays `INCOMPLETE` |
| `request-binding/1` | RB-02 | 1 | Ready | RB-01 digest is B3 → `INCOMPLETE` otherwise |
| `task-binding/1` | TB-01–TB-03, TB-05, TB-06 | 5 | Ready | None (TB-04 is A-shadowed by B-1) |
| `placement/1` | PL-01–PL-04 | 4 | Ready | None |
| `input-digest/1` | ID-01, ID-02 | 2 | Ready | None |
| `output-digest/1` | OD-01–OD-04, OD-09–OD-12, OD-14, OD-17–OD-20 | 13 | Ready | Q1-A/Q2-A accepted; O-09 is B3; O-13 schema refs are C |
| `output-limit/1` | OL-01–OL-14 | 14 | Ready | Provider-reported completeness is C |
| `egress-policy/1` | EP-01, EP-02 | 2 | Ready | None |
| `lifecycle/1` | LC-01–LC-04 | 4 | Ready | LC-05 has no normative rule → not implemented |
| `producer-claims/1` | PC-01–PC-04 | 4 | Ready | None |
| `capabilities/1` | none | 0 | `INCOMPLETE` + `fer.integrity.capability-descriptor-unbound` | B2 descriptor ingress; Q9 M0 representation |
| `cleanup/1` | CL-01–CL-03 | 3 | Ready | CL-04/06 B2; CL-05/08 B3; CL-07/11 C; CL-09/10 unresolved |

**Not B1 [FACT]:** 9 B2, 5 B3 and 16 C rows, plus 4 A-shadowed, 2 A-unimplemented and 3 unresolved rows (`e1c-independent-predicate-design.md` §3 counts).

---

## 3. Q1/Q2 impact

### 3.1 What is now unblocked [FACT from the accepted decision record]

- **Q1-A:** a cross-matched artifact (`id` → X, `path` → Y, X ≠ Y) is ambiguous. `output-digest/1` is `FAIL` with `fer.integrity.artifact-metadata-mismatch`. Neither X nor Y is selected; no ID-first/path-first fallback.
- **Q2-A:** O-12 uses bijective `(id, path)` correspondence; each artifact maps to exactly one output, each output to at most one artifact; the correspondence set must be a strict subset of unique outputs. Independent union membership is rejected.
- The audit's Q1/Q2 gates and acceptance criterion 15 are satisfied for those two questions.

### 3.2 What is *not* unblocked [ANALYSIS]

- **B1 Implementation GO** itself; the decision record states it remains separate and ungranted.
- **B3 O-09 target selection.** Q1-A explicitly defines no target, so a later digest slice must define one.
- **C schema target selection.** §11.4 targets receipt outputs by path; Q1-A does not define cross-match behaviour there.
- **Q9 M0 projection.** Q9-B is a design direction only; the projection rejection remains.

### 3.3 Precise effect on B1

**[ANALYSIS]** Q1 does not change B1's O-08 winning outcome: under Q1-A/B/C it is `FAIL` when outputs are unique (`e1c-owner-decisions-q1-q2-q9.md` §1.5). What Q1-A fixes is the correspondence model and the policy that no target is selected. Q2-A fixes when O-12 matches (`INCOMPLETE`). Q1/Q2 therefore unblock the *model*, not the *GO*.

### 3.4 Stale canonical text [FACT, reported not resolved]

`docs/experimental/e1c-independent-predicate-design.md` §15 still says: "NO IMPLEMENTATION GO YET. B1 is bounded and ready for owner review, but Q1/Q2 (§12.2) must be accepted or answered first." Q1/Q2 are now accepted in the later record (`e1c-owner-decisions-q1-q2-q9.md`, merged in #45 at `e6fc913`). The documents do not contradict each other on the absence of GO, but the audit's stated reason is stale. It was not edited; the owner decision record is the later, more specific record.

---

## 4. M0 compatibility

**[FACT]** Current M0 interfaces:
- `PredicateEvaluation`, `ExecutionCheckInput`, `CleanupEvaluationInput`: `src/experimental/fer-evaluator.ts:104`, `:114`, `:129`.
- Aggregation: `aggregateExecutionCheck` `:353`; `aggregateCleanup` `:443`; `evaluate` `:611`.

**[ANALYSIS] Compatible with current M0, with conditions.** B1 only fills `independent`, `independentLimitations` and cleanup fields. It needs no change to M0 schemas, aggregation, admission or reporting.

| Requirement | Assessment |
| --- | --- |
| Keep `capability-context-applicability-undetermined` rejection | **Yes.** With descriptor ingress absent and cleanup unconfirmed, B1 cannot determine attestation applicability, so the projection rejects. Confirmed cleanup → `required-unavailable` is derivable from the receipt. |
| Do not introduce the Q9-B representation | **Yes.** No `applicability-undetermined` variant is proposed or implemented. |
| Do not modify M0 | **Yes.** `to-m0.ts` contains runtime mapping functions, but its M0 imports are type-only; no runtime import of `fer-evaluator.ts` is permitted. |
| Preserve M0 behavior | **Yes**, but M0-G1 (mixed-check non-FAIL limitations dropped under `ADMISSION_INCOMPLETE`), M0-G2 (§11.3 row precedence across B/C not representable) and M0-G3 (see below) remain. B1 must not claim they are fixed. |

**M0-G3 [FACT]:** `aggregateCleanup` under `ADMISSION_FAIL` does not carry `fer.trust.provider-response-unauthenticated` for `providerResponsesOnly` input. Verified against the current evaluator: `ADMITTED` and `ADMISSION_INCOMPLETE` include the limitation; `ADMISSION_FAIL` returns only the admission limitation plus `fer.integrity.cleanup-failed`. This concerns `providerResponsesOnly`, which is a **B2** predicate, so it is outside B1 implementation scope. Existing coverage: `tests/experimental/fer-report.spec.ts:240` exercises the `ADMITTED` path only; no existing test asserts the `ADMISSION_FAIL` branch, so regression coverage for M0-G3 requires a separate test if the owner wants it tracked.

**Why Q9 does not block B1 predicate code [ANALYSIS]:** Q9 concerns the M0 `context` field, not the 55 independent predicates. B1's own result is complete for them; only the `capabilities/1` projection is limited. If the owner requires full M0 integration of `capabilities/1`, the Q9-B M0 design is a prerequisite.

---

## 5. Proposed implementation scope

**[RECOMMENDATION]** Implement exactly the B1 slice described in `e1c-independent-predicate-design.md` §8.1 and §9.

**In scope (files/components):**
- `src/experimental/predicates/types.ts`
- `src/experimental/predicates/combine.ts`
- `src/experimental/predicates/envelope.ts` (CT, RB-02, TB, PL, ID, EP, LC, PC)
- `src/experimental/predicates/output-limit.ts` (OL-01–OL-14)
- `src/experimental/predicates/output-digest.ts` (OD independent rows and §11.3 independent-row precedence)
- `src/experimental/predicates/cleanup.ts` (CL-01–CL-03)
- `src/experimental/predicates/to-m0.ts` (runtime mapping functions with type-only M0 imports)
- `src/experimental/predicates/index.ts`

**Required behaviour:**
- Q1-A and Q2-A exactly as accepted.
- Checked accumulation for `artifactBytes`: `next > Number.MAX_SAFE_INTEGER - sum → FAIL`; non-safe `artifactBytes` or intermediate sum → `output-limit/1 FAIL`.
- `capabilities/1` `INCOMPLETE` + `fer.integrity.capability-descriptor-unbound`.
- `cleanup/1`: CL-01/CL-02 → independent `FAIL`; CL-03 → evidence `unknown`; confirmed evidence → independent `INCOMPLETE`, never `confirmed`.
- Context derivation per `e1c-independent-predicate-design.md` §7.3; never `evaluated`; capabilities with unconfirmed cleanup rejects the projection.
- Q3: validate only `startedAt`/`endedAt`; Q4: no `endReason` predicate; Q5: both checks `FAIL` on duplicate outputs; Q6: depth-exceeded → `INCOMPLETE`; Q7: any non-`PASS` claim fails consistency; Q8: no invented placement rule.

**Explicit exclusions/invariants:**
- No `VerificationInput`/capability-descriptor ingress (B2).
- No digest/JCS (B3).
- No registry/trust/provenance/validator (C).
- No `VerificationReport` construction, verdict or `cleanupVerdict` from E1c.
- No provider/lifecycle/ledger imports; no clock, randomness, I/O, network.
- No contract change and no M0 change.
- No claim that IC-2, N-6 or N-7 is resolved.

---

## 6. Tests and verification

**Current [FACT]:**
- Clean `main` @ `e6fc913`: `bun run check` → **442 pass, 2 opt-in skips, 0 fail** (444 tests, 29 files).
- `bun test tests/experimental` → **162 pass, 0 fail** (5 files).

**Required new coverage [RECOMMENDATION]** (`e1c-independent-predicate-design.md` §10):
- Positive fixtures E1C-P01–P22.
- Negative fixtures E1C-N-* including the safe-arithmetic overflow case E1C-N-OL11 (`MAX_SAFE_INTEGER - 1` + `2`).
- Boundary locks E1C-B01–B12 (A/B classification, IC-2, N-6).
- M0 integration E1C-M02–M20, including M20 (`capability-context-applicability-undetermined` rejection) and M18/M19 (descriptor-unbound preservation/drop).
- Determinism/import boundary E1C-D01–D06.

**Commands:** `bun run typecheck`, `bun test tests/experimental`, `bun run check`; CI `check` plus SonarCloud.

**Known pre-existing failure to interpret, not fix [FACT]:** locally, `M2A-08 scope and invariants hold for the M2a branch` fails whenever the working tree contains changes outside `src/mvp|tests/mvp|scripts/mvp|docs/mvp` relative to local `main`; it passes with such changes stashed and skips in a shallow CI checkout because no base ref exists. It is unrelated to B1 but will appear during B1 development.

**Regression risks [ANALYSIS]:** §11.3 row precedence, cross-matched artifacts, O-12 coverage reading, non-FAIL limitation loss (M0-G1), capabilities context derivation, checked arithmetic, duplicate outputs owned by two checks.

---

## 7. Open owner decisions

**[ANALYSIS] Genuinely required before B1 implementation:**
- **B1 Implementation GO** (the only hard decision).

**Not required for B1 predicate code, but relevant to wider claims:**
- **Q9-B M0 design**: required only if `capabilities/1` M0 integration is wanted; the current rejection is preserved otherwise.
- **M0-G1/M0-G2/M0-G3 fix**: an M0 scope change, separately authorized, required only for full §11.0 limitation preservation (M0-G3 is B2-related).
- **Q3–Q8**: recorded as non-blocking design-local readings; the implementation should restate the conservative readings it uses.
- **IC-2, N-6, N-7**: outside B1.
- **Q1, Q2**: resolved by Q1-A/Q2-A.

---

## 8. Recommendation

**[RECOMMENDATION]** A separate, bounded **B1 Implementation GO** can now be considered. It should be conditioned on C1–C5 in §1: exactly 55 predicates, Q1-A/Q2-A, no Q9-B variant, unchanged capabilities projection rejection, no M0 change, no full §11.0 limitation-preservation claim, and the documented conservative readings for Q3–Q8.

This assessment does not grant that GO.
