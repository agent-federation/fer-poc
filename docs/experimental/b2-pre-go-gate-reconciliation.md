# B2 pre-GO gate reconciliation — R6 and R8

**Status:** RECONCILIATION MEMO ONLY · **no B2 Implementation GO** · no code, test, contract, M0 or runtime change.
**Repository:** `agent-federation/fer-poc`, `main` @ `8c04624`.
**Pinned contract:** FER execution contract `v0.2.3.3.11`, `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE` (unchanged).
**Inputs read:** `b2-design-audit.md` §6/§7.2; `b1-readiness-assessment.md` §1/§4/§6; `b2-readiness-package.md` §5/§8/§9; `e1c-independent-predicate-design.md` §7.2; `src/experimental/fer-types.ts`, `fer-evaluator.ts`, `predicates/to-m0.ts`.

---

## 1. R6 — is M0-G2 exercised or affected by B2?

### 1.1 Finding

**No. M0-G2 does not affect B2.** No owner decision and no new B2 regression coverage are required for G2.

This is a scope conclusion, not an inference from D8: D8 accepts M0-G1 and M0-G3 only, and says nothing about G2.

### 1.2 What M0-G2 is

[FACT] `M0-G2`: "M0 combines `independent` and `context` by outcome rank and concatenates both limitation lists; §11.3 requires the earliest matching table row to win." The recorded effect is "Cross-row precedence between a C `FAIL` (e.g., O-05a) and a B `FAIL` (e.g., O-06) is not representable. E1c only guarantees earliest-row selection **within** the independent rows." (`e1c-independent-predicate-design.md` §7.2; restated in `b1-readiness-assessment.md:96`.)

### 1.3 Concrete execution path and scope argument

1. **G2's precondition is the §11.3 ordered row table.** [FACT] §11.3 is titled "Authoritative output-digest/1 decision table" (contract `:2420`); no other check has an equivalent ordered alternative-row table. G2's harm is that two matching rows (one B, one C) can both contribute, while §11.3 says the earliest row wins.
2. **B2 contains no output-digest predicate.** [FACT] The nine B2 IDs are `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06` (`b2-design-audit.md` §3.2). None is an `OD-*` row, so B2 never feeds the only check G2 describes.
3. **`capabilities/1` is the only B2-touched mixed execution check.** [FACT] `MIXED_CHECK_IDS` is exactly `output-digest/1`, `output-limit/1`, `capabilities/1` (`src/experimental/fer-types.ts:88`–`:92`). `cleanup/1` is not in that set.
4. **`capabilities/1` has no §11.3 row table and no earliest-row rule.** [FACT] Contract §11.0 (`:2302`) requires independent-FAIL dominance and states "All applicable mandatory limitations accumulate". `aggregateExecutionCheck` implements exactly that: `combineOutcomes` takes the highest-ranked outcome (`fer-evaluator.ts:199`–`:206`, `:373`, `:377`) and both limitation lists are concatenated. There is no ordered set of alternative rows to truncate.
5. **The current capabilities context is never `evaluated`.** [FACT] `to-m0.ts` derives only `not-applicable` or `required-unavailable` for `capabilities/1` (and rejects the projection when cleanup is unconfirmed). A C `evaluated` row does not exist in B2; C is out of scope.
6. **`cleanup/1` uses a different aggregator.** [FACT] `cleanup/1` is aggregated by `aggregateCleanup` (`fer-evaluator.ts:443`), not `aggregateExecutionCheck`; G2 names the latter. Cleanup's own M0 constraints are G4/G5 (evidence ignored under non-admitted admission; `PASS` without evidence rejected under `ADMITTED`), not G2.

### 1.4 Required regression coverage and owner decision

- **Owner decision:** none.
- **Required B2 regression:** none for G2. The existing `capabilities/1` M0 tests already cover rank-based aggregation; the B2 matrix (`b2-readiness-package.md` §7.2) covers B2 limitations under each admission.
- **Optional guard, not required:** a unit assertion that a `capabilities/1` input with an independent `FAIL` and a context `evaluated` limitation retains **both** limitations (accumulation, not earliest-row truncation). It would be an M0-level test, outside B2 scope.

### 1.5 What would change the answer

If a later B2 re-slice added an `output-digest/1` predicate, or if C introduced an ordered alternative-row table for `capabilities/1` with an earliest-row rule, G2 would need re-evaluation. Neither is in scope.

---

## 2. R8 — sequencing

### 2.1 Finding

[FACT] The design audit's R8 row requires, among other things, "at least one positive and one negative fixture per B2 predicate" and M0 integration cases (`b2-design-audit.md:305`), and its preamble says a GO "should not be requested until all of the following evidence exists" (`:294`). [FACT] The readiness package records R8 as "DESIGN-COMPLETE; EXECUTION PENDING" because "B2 test execution cannot precede implementation" (`b2-readiness-package.md:16`, `:393`, `:409`).

[ANALYSIS] This is a genuine sequencing contradiction: executed B2 fixtures require B2 code, and B2 code requires GO. The readiness package's note is correct, but it does **not** amend the audit's criterion; under the audit's literal wording, R8 remains open and no GO may be requested. Amending it requires an explicit owner decision.

### 2.2 Proposed separation

| Stage | Evidence | Gate |
| --- | --- | --- |
| **R8-pre (pre-GO)** | Owner-approved predicate-to-test matrix (`b2-readiness-package.md` §7); clean-tree baseline record (519 pass / 2 opt-in skips / 0 fail) with the M2A-08 diff-scope limitation documented; scope, import and exclusion locks; no B2 code | Required before requesting B2 Implementation GO |
| **R8-post (implementation acceptance)** | Executed B2 positive/negative fixtures; M0 integration under `ADMITTED`/`ADMISSION_INCOMPLETE`/`ADMISSION_FAIL`; regression suite; determinism, mutation and import-boundary checks; full R8 evidence | Required before merging the B2 implementation PR |

**M2A-08 remains a pre-existing limitation.** [FACT] On a clean tree at the baseline commit the suite is green; once a non-MVP documentation or code change is committed on a branch, `M2A-08 scope and invariants hold for the M2a branch` fails by design because it diffs against `main` (`tests/mvp/m2a-acceptance.spec.ts:227`–`:259`), and shallow CI checkouts skip the diff-scope assertions. [ANALYSIS] Neither stage may treat M2A-08 as a B2 regression, and neither may claim the suite is green on such a branch. The pre-GO baseline must record both conditions; the post-GO acceptance must use the same documented interpretation.

### 2.3 Exact owner decision needed

> **B2-R8 sequencing amendment.** The R8 evidence for B2 is split. Pre-GO evidence is: (a) an owner-approved predicate-to-test matrix; (b) the recorded baseline suite state on a clean tree at the baseline commit (519 pass / 2 opt-in skips / 0 fail), including the documented M2A-08 diff-scope limitation; (c) confirmed scope, import and exclusion locks. Executed B2 fixtures, regression results, M0 integration results, determinism and import-boundary checks are post-GO implementation acceptance evidence, required before the B2 implementation PR is merged, not before B2 Implementation GO. This decision amends only the sequencing of R8; it does not amend R1–R7, R9 or R10, does not change M0 or the contract, and does not grant B2 Implementation GO.

### 2.4 Exact documentation correction (after the decision)

Proposed replacement for the R8 status in `b2-readiness-package.md` §9 (and the matching §8 row):

> **R8 – SPLIT (owner decision `B2-R8`).** **R8-pre:** matrix approved, baseline recorded with the M2A-08 limitation, scope/import/exclusion locks confirmed. **R8-post:** executed B2 fixtures, M0 integration, regression, determinism and import-boundary checks, required before merging the implementation PR. Until `B2-R8` is accepted, the audit's literal R8 wording stands.

---

## 3. Proposed documentation correction for R6

Add to `b2-readiness-package.md` §8 R6 evidence (no owner decision needed):

> **M0-G2 is not exercised by B2.** §11.3 row precedence applies only to `output-digest/1`, and B2 contains no output-digest predicate. `capabilities/1` is the only B2-touched mixed execution check and has no §11.3 row table: §11.0 requires independent-FAIL dominance and accumulation of all applicable mandatory limitations, which `combineOutcomes` implements. `cleanup/1` is aggregated by `aggregateCleanup`, not `aggregateExecutionCheck`. No G2 regression or owner decision is required for B2.

---

## 4. Remaining blockers

| # | Blocker | Owner action |
| --- | --- | --- |
| 1 | R8 sequencing (`B2-R8`) | Accept or reject the sequencing amendment in §2.3 |
| 2 | R10 | Grant or withhold B2 Implementation GO |
| — | R6 / M0-G2 | None; not applicable to B2 |
| — | M2A-08 diff-scope failure | Pre-existing limitation, preserved in both stages; not a B2 blocker |

**No B2 Implementation GO is requested or granted by this memo.**
