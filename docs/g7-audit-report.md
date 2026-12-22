# G7 — Full-Inventory Completion and Serialization Audit

**Task:** https://github.com/agent-federation/fer-poc/issues/22
**Repository:** `agent-federation/fer-poc`
**Role:** independent formal-verification auditor (methodological independence only)
**Baseline:** `c10f0fecdd56429ae84ae3a724f8871326f4a00f` — `docs/fer-execution-contract-v0.2.3.3.11.md`
**Governance status (unchanged):** FER: DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED
**Implementation authorization:** NONE

> This report is evidence generation and semantic-closure analysis only. It selects no completion
> policy on the owner's behalf, ratifies no amendment, reopens no owner decision, and authorizes no
> implementation. Every owner-selected position used in a model is labeled as an overlay.

---

## 1. Executive verdict

**Final bounded verdict: `UNNECESSARY`** (WP-D).

Under the recorded owner semantics (D7-A2), with the complete 11-check execution inventory and a
non-empty valid inventory, **no valid source-reachable state produces an undefined report verdict**.
The only literal no-branch state in the whole full-inventory space is W1-O01 (admitted context,
`output-digest/1 = NOT_APPLICABLE` under O-01, all other execution checks `PASS`), and D7-A2 gives it
report-level `PASS` while leaving the check outcome `NOT_APPLICABLE`. A global `UNDEFINED →
INCOMPLETE` completion rule is therefore unnecessary, would contradict D7-A2 at W1-O01, and could
launder an invalid inventory into a serialized `INCOMPLETE` report instead of rejecting it.

The verdict is layered and the layers must not be collapsed:

| Layer | Result at W1-O01 | Evidence |
|---|---|---|
| L1 literal §10.1 step 7 (pinned text) | `UNDEFINED` — **no branch applies** | §10.1 step 7 (L2164–2171); exhaustive enumeration |
| L2 owner overlay D7-A2 | `PASS` | G6 #21 decision record; not normative text |
| L3 §11.0 aggregate | `NOT_DEFINED` for `ADMITTED` (the source defines only non-admitted aggregates) | §11.0 (L2305–2319) |
| L4 serialization | Under L1 no verdict can be serialized (all of PASS/INCOMPLETE/FAIL rejected by step 8); under L2 `PASS` is valid | §10.1 step 8 (L2172–2178); `ExecutionVerdict` has no undefined member |

**Read this verdict with its two conditionals:** under the *literal unamended* contract alone, the
answer would be `REQUIRED` (one valid counterexample, W1-O01), because D7-A2 is an owner-selected
interpretation and not ratified text. And the serialization boundary still needs explicit
**rejection** of invalid inventories; that is a validation obligation already imposed by §11 and
step 8, not a missing completion value.

---

## 2. Baseline integrity

Verified from the git object, never from the working tree:

| Item | Expected | Observed | Result |
|---|---|---|---|
| Repository | `agent-federation/fer-poc` | `agent-federation/fer-poc` | MATCH |
| Commit | `c10f0fecdd56429ae84ae3a724f8871326f4a00f` | present as a commit object | MATCH |
| Contract | `docs/fer-execution-contract-v0.2.3.3.11.md` | present at the pinned commit | MATCH |
| Version | `v0.2.3.3.11` | document revision header `v0.2.3.3.11` | MATCH |
| Line count | 2,876 | `wc -l` = 2,876 (the final line is unterminated; 2,877 logical lines) | MATCH (`wc -l` figure) |
| SHA-256 | `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6` | `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6` | MATCH |

Baseline integrity: **PASS**. No substitution of another revision. The contract copy used by the
model is byte-identical to the pinned object and read-only.

---

## 3. Method and layers

### 3.1 What was executed

- Full enumeration of the over-approximated full-inventory outcome space per admission status:
  **15,873 states** (11,520 `ADMITTED`; 3,072 `ADMISSION_INCOMPLETE`; 1,280 `ADMISSION_FAIL`;
  1 `MUTATION`).
- Four aggregation layers evaluated separately per state: literal step 7, D7-A2 overlay, §11.0
  aggregate, serialization/step-8 validation.
- A complete no-branch-family enumeration (every PASS/NOT_APPLICABLE state with at least one N/A)
  classified as reachable-valid, unreachable, or invalid-inventory.
- CP-01–CP-10 plus six adversarial witnesses with predicate-level and check-level records.
- Fifteen invariant checks (issue #22 §5 plus the §6 adversarial list).
- A second, independent encoding (`model/independent_check.py`, count-based step-7 table,
  separately re-declared inventory and domains, no import from the primary model) cross-checked over
  the same 15,873 states: **0 mismatches**.

### 3.2 What was analytically inferred (not executed)

- Exact source reachability. The model uses the product of per-check outcome domains derived from
  the pinned clauses; cross-check correlations from shared request/receipt facts are not modeled.
  The product is a **superset** of the true reachable set, so every "no no-branch state" conclusion
  is sound a fortiori for the true subset; counts are upper bounds.
- Realizability of each concrete witness from actual request/receipt/context bytes. Witnesses are
  argued from the source predicates, not constructed from byte-level fixtures.
- No TLA+/TLC or SMT re-execution was performed. This audit is a Python executable model plus
  manual source traceability.

### 3.3 The four layers (never merged silently)

1. **L1 literal step 7** (L2164–2171): `FAIL` if any execution FAIL; else `INCOMPLETE` if any
   INCOMPLETE/UNSUPPORTED/NOT_EVALUATED; else `PASS` only if all execution checks PASS and admitted;
   otherwise **no branch**.
2. **L2 owner overlay** (G6 #21): D7-A2 adds N/A neutrality *only* to the all-checks-PASS condition;
   D8-B2 keeps the narrow `output-digest/1` exception where no context-dependent predicate applies.
   Explicitly non-normative.
3. **L3 §11.0** (L2305–2319): the admission-level aggregates. It defines `ADMISSION_INCOMPLETE`
   (FAIL if any check FAIL, else INCOMPLETE), `ADMISSION_FAIL` (FAIL) and mutation (FAIL); it defines
   **no** separate `ADMITTED` aggregate, so the model reports `NOT_DEFINED` there instead of
   inventing one.
4. **L4 serialization** (L2172–2178): exactly one check per §11 row with correct scope; verdict in
   `ExecutionVerdict`; `cleanupVerdict` equal to the evaluated cleanup mapping; no `PASS`/`confirmed`
   under non-admitted context; a report disagreeing with the pipeline is rejected. There is no
   `UNDEFINED` member in the wire type.

---

## 4. WP-A traceability

The exact clause-to-model map is `G7-TRACEABILITY.md`. Every modeled rule points to a pinned line or
is marked `OWNER` (owner-selected overlay) or `MODEL` (assumption). The owner positions used are
D4-A, D1-C, D5-YES, D8-B2, D6-PER-PRED, D7-A2 and the non-empty inventory constraint; each is applied
only in the layer named in the traceability map.

---

## 5. WP-B: CP-01–CP-10 full-inventory results

Every row below is a full 11-check execution inventory plus a separately modeled `cleanup/1`.
"Serializable" lists which report verdicts pass step-8 validation under that semantics.

| ID | Admission | step 7 literal | §11.0 | D7-A2 | Serializable (literal) | Serializable (D7-A2) | `cleanupVerdict` |
|---|---|---|---|---|---|---|---|
| CP-01 | `ADMITTED` | `UNDEFINED` | `NOT_DEFINED` | `PASS` | none | `PASS` | `confirmed` |
| CP-02 | `ADMITTED` | `FAIL` | `NOT_DEFINED` | `FAIL` | `FAIL` | `FAIL` | `confirmed` |
| CP-03 | `ADMISSION_INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `unknown` |
| CP-04 | `ADMISSION_FAIL` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `failed` |
| CP-05 | `ADMISSION_INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `unknown` |
| CP-06 | `ADMISSION_INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `unknown` |
| CP-07 | `ADMISSION_FAIL` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `failed` |
| CP-08 | `ADMISSION_INCOMPLETE` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `FAIL` | `unknown` |
| CP-09 | `ADMISSION_INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `INCOMPLETE` | `failed` |
| CP-10 | `ADMITTED` (invalid inventory) | `PASS` (vacuous) | `NOT_DEFINED` | `UNDEFINED` (guarded) | none | none | `confirmed` |

### CP-01 (W1-O01)
**State:** admitted; `output-digest/1 = NOT_APPLICABLE` (O-01: no obligation, artifacts null/[]);
the other ten execution checks `PASS`; cleanup `PASS`.
**Predicate level:** O-01 is context-independent and matches; schema validation is N/A (no schema
obligation, D6-PER-PRED); no context-dependent predicate applies.
**Result:** literal step 7 has no branch (`UNDEFINED`); all three candidate verdicts are rejected by
step 8. D7-A2 yields `PASS`; the check outcome remains `NOT_APPLICABLE`. Serialized report
`verdict:'PASS'`, `cleanupVerdict:'confirmed'` is valid only under D7-A2.
**Limitation:** O-01 realizability is argued from §11.3 (no obligation and `artifacts:null/[]`), not
from concrete bytes. **Scope:** the unique admitted literal no-branch class.

### CP-02 (FAIL dominance)
CP-01 plus `producer-claims/1 = FAIL` (exit claim inconsistent; mandatory limitation
`fer.trust.producer-claims-consistency-only`). Step 7 branch 1 applies; D7-A2 cannot neutralize a
FAIL; only `FAIL` serializes. **Scope:** shows D7-A2 does not weaken FAIL dominance.

### CP-03 (`ADMISSION_INCOMPLETE`, O-01 matches)
O-01 N/A; `output-limit/1 = INCOMPLETE` (local predicates pass, trusted stream completeness cannot
be established); `capabilities/1 = INCOMPLETE`; all others `PASS`; cleanup `INCOMPLETE` → `unknown`.
Step 7 branch 2 applies; §11.0 gives `INCOMPLETE`; they agree. **This is the full-inventory rerun of
W5, which was `UNDEFINED` at step 7 in the single-check abstraction.**

### CP-04 (`ADMISSION_FAIL`)
O-01 N/A retained for `output-digest/1` only (D8-B2); `output-limit/1` and `capabilities/1` forced
`FAIL`; cleanup `FAIL` → `failed`; all independent simple checks `PASS`. Step 7 branch 1; §11.0
`FAIL`; serialized `FAIL`/`failed`. **Scope:** D8-B2 does not generalize; the report is fail-closed.

### CP-05 / CP-06 (O-16 under `ADMISSION_INCOMPLETE`)
CP-05: no schema obligation → schema validation is N/A, artifact completeness and metadata/digest
predicates remain independent and pass; the check is nevertheless `INCOMPLETE` because non-admitted
context cannot establish success (§11.0). No artificial INCOMPLETE predicate is created by the
absent schema.
CP-06: schema obligation present → the schema-validation predicate is context-dependent and not
evaluated; same check outcome, different predicate reason. Both yield step 7 branch 2.

### CP-07 (D5-YES, D8-B2)
`ADMISSION_FAIL`; O-16 without schema → no context-dependent predicate applies, so the independent
O-16 `PASS` is retained and promoted to the `output-digest/1` check outcome by the explicit §11.0
exception (D8-B2). `output-limit/1`, `capabilities/1` and `cleanup/1` are `FAIL`. Report `FAIL`, so
a check-level `PASS` coexists with report-level `FAIL` (D5-YES).

### CP-08 (independent FAIL under `ADMISSION_INCOMPLETE`)
`producer-claims/1 = FAIL` while mixed checks are `INCOMPLETE`. Step 7 and §11.0 both `FAIL`:
independent FAIL dominates admission INCOMPLETE.

### CP-09 (cleanup separate)
Execution state as CP-03 but `cleanup/1 = FAIL` → `cleanupVerdict:'failed'`. Execution verdict stays
`INCOMPLETE`: cleanup is not in execution aggregation.

### CP-10 (empty inventory)
Step 7 alone yields a **vacuous `PASS`** (all zero execution checks PASS vacuously + admitted). It
is **not accepted**: §11 requires exactly one check per inventory row, and the owner non-empty
constraint forbids it. The unguarded D7-A2 reading would also vacuously `PASS`, which is precisely
why the owner's non-empty constraint (and the model's completeness precondition) are required; the
guarded overlay returns `UNDEFINED`, and the report is rejected. A skipped test is not a pass.

---

## 6. WP-C: no-branch reachability analysis

### 6.1 Lemma

A step-7 no-branch state must have (i) no `FAIL`, (ii) no `INCOMPLETE`/`UNSUPPORTED`/
`NOT_EVALUATED`, and (iii) not be all-`PASS` under admitted context. Hence its outcomes are drawn
only from `{PASS, NOT_APPLICABLE}` with at least one N/A. The model enumerates this complete family
for every admission (2,047 states per admission) and asserts the lemma on the enumeration.

### 6.2 Classification

| Admission | Reachable-valid no-branch | Unreachable no-branch | Invalid-inventory no-branch |
|---|---|---|---|
| `ADMITTED` | **1** (W1-O01) | 0 | 2,046 |
| `ADMISSION_INCOMPLETE` | **0** | 1 | 2,046 |
| `ADMISSION_FAIL` | **0** | 1 | 2,046 |
| `MUTATION` | **0** | 1 | 2,046 |

- The single reachable-valid no-branch state is W1-O01.
- The "unreachable" state in each non-admitted row is the old abstraction `output-digest/1 = N/A`
  with all other checks `PASS`: under a full inventory `output-limit/1` and `capabilities/1` cannot
  be `PASS` there, so the abstraction is not source-reachable.
- The 2,046 invalid-inventory states are `NOT_APPLICABLE` on a check other than `output-digest/1`
  (alone or together with others): §11 permits N/A only for `output-digest/1` under O-01, so these
  reports are invalid regardless of what step 7 would compute.

### 6.3 D7-A2 effect

Over all 15,873 states, D7-A2 changes exactly **one** state: W1-O01, `UNDEFINED → PASS`. It does not
turn `NOT_APPLICABLE` into a check outcome (the check stays N/A), does not weaken FAIL dominance, and
does not create `PASS` outside `ADMITTED`. Without the overlay, 1 valid state has no defined report
verdict; with it, 0.

### 6.4 Literal versus owner semantics (H3)

- Pinned source: O-01's "no impact" cell (L2461) does not say whether N/A satisfies step 7's
  all-PASS guard. The literal reading of "all execution checks are PASS" (L2166–2167) says no.
- D7-A2: the owner selected neutrality *only* in that aggregation condition. This is an
  interpretation of the source, **not an amendment**; the pinned text still contains the literal gap.
- §11.0 does not resolve it: it has no `ADMITTED` aggregate bullet.

---

## 7. Adversarial findings and counterexamples

| Search target (issue #22 §6) | Finding |
|---|---|
| Valid full-inventory no-branch witness | **FOUND:** W1-O01 (CP-01), the only one. |
| D7-A2 interaction with another check outcome | Only W1-O01 is affected; any FAIL or INCOMPLETE-class outcome takes branches 1/2 first. No interaction found. |
| Apparent §11.0 vs step-7 disagreement | **None on reachable non-admitted states** (0/4,353). W5/W6 *appeared* to disagree only in the single-check abstraction: W5 was step-7 `UNDEFINED` vs §11.0 `INCOMPLETE`; full inventory gives `INCOMPLETE`/`INCOMPLETE`. W6 was `UNDEFINED`/`FAIL`; full inventory gives `FAIL`/`FAIL`. |
| Serialization path preserving/emitting undefined | The wire type has no undefined member. At W1-O01 every candidate verdict is rejected under literal step 7 (counterexample: CP-01). An invalid inventory can still compute an undefined intermediate (ADV-01/02) and must be rejected, not completed. |
| Implicit vacuous PASS | **FOUND** at CP-10 (empty inventory) and would also be found for any inventory whose present checks are all PASS under admitted context. Rejected by the §11 inventory rule; never accepted. |
| FAIL dominance violation | None (0 in 15,873 states). |
| Unintended promotion of retained evidence | None observed: CP-04 keeps independent `PASS` as evidence while check outcomes are `FAIL`; CP-07 promotes only via the explicit D8-B2 exception. |
| D8-B2 leakage into other checks | None: under `ADMISSION_FAIL`, `output-limit/1` and `capabilities/1` are always `FAIL`, `cleanup/1` always `FAIL`; only `output-digest/1` may be non-FAIL. |
| cleanup/1 in execution aggregation | None: execution verdict is invariant under every cleanup outcome (0 violations); CP-09 and ADV-06 witness it. |

Repaired adversarial witnesses (G7-C1): for ADV-04 and ADV-05 the historical all-`PASS` vector is
kept only as a `counterfactual_outcome_vector` explicitly labeled **synthetic and unreachable**; it
computes `UNDEFINED` at step 7. The `source_derived_outcomes` of the same witnesses are computed from
the complete inventory and §11.0: under `ADMISSION_FAIL` the mixed checks are `FAIL` (report
`FAIL`); under `ADMISSION_INCOMPLETE` they are `INCOMPLETE` (report `INCOMPLETE`). The top-level
aggregation uses only the source-derived vector. A counterfactual is never presented as a computed
result.

---

## 8. Hypothesis assessment (H1–H4)

| ID | Working hypothesis | Result |
|---|---|---|
| **H1** | `output-limit/1` and `capabilities/1` produce `INCOMPLETE` under `ADMISSION_INCOMPLETE` unless an independently evaluable mandatory predicate FAILs, guaranteeing a step-7 branch. | **SUPPORTED, with precision.** Both checks are always `FAIL` or `INCOMPLETE` (never `PASS`/N/A) under `ADMISSION_INCOMPLETE`, so branch 1 or 2 always applies. It does not guarantee branch 2 specifically: an independent FAIL anywhere selects branch 1. |
| **H2** | Context-dependent predicates in `output-limit/1`/`capabilities/1` are forced `FAIL` under `ADMISSION_FAIL`, guaranteeing branch 1 and preserving report `FAIL` through serialization. | **SUPPORTED.** Both checks are always `FAIL` under `ADMISSION_FAIL`; step 7 and §11.0 both yield `FAIL`; only `FAIL` serializes (CP-04, CP-07). |
| **H3** | D7-A2 eliminates W1-O01 under the owner interpretation while the literal source keeps the N/A gap. | **SUPPORTED.** 1 literal undefined state; 0 with D7-A2; the overlay changes exactly that state and is not normative text. |
| **H4** | A global `UNDEFINED → INCOMPLETE` rule may be unnecessary and may conflict with fail-closed admission semantics. | **SUPPORTED for "unnecessary" under D7-A2; "conflict" is narrower than stated.** It has no effect on any valid non-admitted state (they already yield FAIL/INCOMPLETE), contradicts D7-A2 at W1-O01, and can assign `INCOMPLETE` to an invalid inventory that must be rejected. It does not by itself create a `PASS`, so it does not directly violate fail-closed *admission*; the harm is masking invalid states and overriding the owner's selected aggregation. |

No hypothesis was adjusted to preserve a desired result. H1's "branch 2" wording is the one place
where the stronger phrasing is not literally true.

---

## 9. WP-D: completion-policy necessity

**Selected category: `UNNECESSARY`** under the recorded owner semantics and full inventory.

- No valid source-reachable `UNDEFINED` state remains with D7-A2 (0/15,873).
- A completion policy `UNDEFINED → INCOMPLETE` is redundant for non-admitted states (they never
  reach the no-branch case) and wrong for W1-O01 under D7-A2 (it would turn the owner-selected
  `PASS` into `INCOMPLETE`).
- It is also hazardous for invalid inventories: it totalizes a computation that should abort into
  rejection, producing an `INCOMPLETE` report for a report that §11 says is invalid (missing,
  duplicate, unknown or scope-mismatched IDs). Rejection is already required by §11/step 8.
- Literal-source caveat: if the pinned text alone is the standard (D7-A2 not applied), W1-O01 is a
  valid state with no defined report verdict and the category would be `REQUIRED`. This audit does
  not select a completion policy for that case; it records the counterexample and the narrowest
  possible boundary (the single W1-O01 class).

The narrowest policy boundary, if the owner ever wanted one, is exactly the admitted O-01/N-A state
with every other execution check PASS: one state class, no other state in the full-inventory space.

---

## 10. Model assumptions and limitations

- **L-G7-01 (Medium):** reachability is the product of per-check domains, not exact cross-check realizability. Counts are upper bounds; "no no-branch state" conclusions hold a fortiori for the true subset.
- **L-G7-02 (Medium):** abstract outcome labels only; no concrete request/receipt/context bytes, Boolean O-01, no byte-level §11.3 fixtures.
- **L-G7-03 (High):** D7-A2/D8-B2/D6-PER-PRED/D1-C/D5-YES/D4-A are owner-selected positions, not ratified text. The overlay result is conditional on them.
- **L-G7-04 (Low):** §11.0 has no `ADMITTED` aggregate; the model reports `NOT_DEFINED` rather than inventing one.
- **L-G7-05 (Medium):** the D7-A2 completeness precondition is an interpretation of the owner's non-empty constraint plus §11. The unguarded reading is also recorded (vacuous PASS).
- **L-G7-06 (Medium):** serialization validation models step 8 at the level of inventory IDs/scopes, verdict, cleanup mapping and admission guards; it is not a byte-level JCS/`reportDigest` implementation.
- **L-G7-07 (Medium):** no TLA+/TLC or SMT execution; the second encoding is a model-internal cross-check, not an independent source proof.
- **L-G7-08 (Medium):** independence is methodological, not organizational (same operator/environment).
- **L-G7-09 (Low):** mutation is modeled as terminal all-FAIL; timing and partial-evidence details are abstracted.
- **L-G7-10 (Low):** limitation codes are recorded only where the pinned source assigns them; no code is invented for check-specific failures without one.
- **L-G7-11 (Low):** witness realizability is argued from source predicates; no concrete fixture was constructed.

A skipped check is not a pass: none of the above was silently treated as verified.

---

## 11. Reproduction

The complete reproducibility package is published in the repository under `audits/g7/` (PR #23):

```bash
git clone https://github.com/agent-federation/fer-poc.git
cd fer-poc/audits/g7

# 1. Integrity
sha256sum -c SHA256SUMS
cd .. && sha256sum -c g7/PACKAGE-SHA256SUMS && cd g7

# 2. Baseline (must print the pinned SHA-256)
sha256sum baseline/fer-execution-contract-v0.2.3.3.11.md
wc -l baseline/fer-execution-contract-v0.2.3.3.11.md

# 3. Primary model + invariant and witness-consistency assertions
python3 model/g7_model.py --check --write

# 4. Independent second encoding
python3 model/independent_check.py

# 5. Reproducibility: regenerated files must be byte-identical to the committed ones
git diff --exit-code
git status --porcelain   # must print nothing: every generated file is committed
cmp witnesses/G7-WITNESS-MATRIX.json ../../docs/g7-witness-matrix.json
```

Generated files are exactly `results/G7-RESULTS.json`, `results/INDEPENDENT-CROSS-CHECK.json` and
`witnesses/G7-WITNESS-MATRIX.json`; `git status --porcelain` must show no tracked or untracked
changes after the run. Python 3 standard library only; no network access; the contract is read-only.
The model has no timestamps, randomness or environment-dependent fields, so the outputs are
byte-deterministic. `results/stdout.json` in the local working package is the same payload the
model prints; it is not needed for reproduction.

## 12. Acceptance criteria (issue #22 §6)

| Criterion | Status |
|---|---|
| Pinned baseline identity verified | **MET** |
| Exact 11-check execution inventory modeled | **MET** |
| `cleanup/1` modeled separately | **MET** |
| All CP-01–CP-10 evaluated or explicitly invalid/unreachable with reasons | **MET** (CP-10 invalid; ADV-04/05 counterfactual vectors unreachable, their source-derived counterparts reachable) |
| Every witness contains predicate, check, step-7, §11.0 and serialized outcomes | **MET for non-empty witnesses**; CP-10 is empty by definition and carries step-7/§11.0/serialization but no predicates |
| W5 and W6 evaluated against the complete inventory | **MET** (W5 → INCOMPLETE/INCOMPLETE; W6 counterpart → FAIL/FAIL) |
| D7-A2 modeled as owner overlay, not normative text | **MET** |
| All valid source-reachable no-branch states enumerated or bounded | **MET** (exactly one, W1-O01; family enumeration complete) |
| Completion-policy necessity assessed with WP-D categories | **MET** (`UNNECESSARY` with literal-source caveat) |
| Report reproducible and integrity-protected | **MET** (`audits/g7/` package + `SHA256SUMS` + `PACKAGE-SHA256SUMS`; 367/367 witness consistency assertions over 46 witnesses) |
| No pinned baseline or prior frozen artifact modified | **MET** (read-only; G7 lives in a new directory) |

---

## 13. Owner decision required next

The completion policy for `UNDEFINED`/no-branch states was recorded as **OPEN** in G6 #21 and is
still open. This audit does not decide it. What the evidence now supports:

1. If the owner confirms D7-A2 as the intended aggregation semantics, no completion policy is
   needed; the remaining work is normative encoding of D7-A2 (and rejection of invalid inventories),
   which is an amendment task, not this audit.
2. If the owner does not confirm D7-A2, W1-O01 remains a valid state with no defined verdict and a
   completion-or-rejection decision is required at exactly that one state class.
3. No evidence supports a *global* `UNDEFINED → INCOMPLETE` rule: it has no effect on valid
   non-admitted states and conflicts with D7-A2.

**No amendment is proposed or applied here. No implementation is authorized.**

---

## 14. Corrective note (G7-C1, independent-review findings)

**What was wrong.**

1. The published package referenced an operator-local directory (`/home/zaebee/audits/fer-11-03-g7/`), so the model source, raw results and manifests could not be obtained or verified by an independent reviewer from the repository.
2. `ADV-04` and `ADV-05` recorded context-dependent predicate statuses (`FORCED FAIL` / `CANNOT ESTABLISH SUCCESS`) while reporting a synthetic all-`PASS` check vector. The all-`PASS` vector is a counterfactual, not a source-derived result: under `ADMISSION_FAIL` the mixed checks resolve to `FAIL` (and `cleanupVerdict:'failed'`), and under `ADMISSION_INCOMPLETE` they resolve to `INCOMPLETE`.

**What changed.**

- The reproducibility package is published under `audits/g7/`: exact model source, independent checker, pinned contract input, raw results, witness matrix, `SHA256SUMS`, `PACKAGE-SHA256SUMS` and `PACKAGE-MANIFEST.json`.
- `ADV-04`/`ADV-05` now separate `counterfactual_outcome_vector` (labeled synthetic/unreachable) from `source_derived_outcomes` (actual §11.0/§11.1 outcomes). Top-level aggregation uses only the source-derived vector.
- `valid_inventory` is computed from the inventory instead of being hardcoded.
- A witness-wide consistency harness runs 101 assertions over all 16 witnesses (all PASS).

**Regenerated outputs.** `witnesses/G7-WITNESS-MATRIX.json`, `results/G7-RESULTS.json`, `results/INDEPENDENT-CROSS-CHECK.json`, manifests and checksums. The independent second encoding still agrees on all 15,873 states with 0 mismatches.

**Original verdict.** Unchanged: `UNNECESSARY` under D7-A2, with the literal-source `REQUIRED` caveat. ADV-04/05 were counterfactual/unreachable illustrations and never contributed to the verdict.

**Reproduction.** `cd audits/g7 && python3 model/g7_model.py --check --write && python3 model/independent_check.py && git diff --exit-code && git status --porcelain`
**Checksum verification.** `cd audits/g7 && sha256sum -c SHA256SUMS`; `cd audits && sha256sum -c g7/PACKAGE-SHA256SUMS`.

### G7-C2 corrective: serialization boundary

The pinned contract has no §10.2 (only §10.1 exists). The boundary rules come from §10.1 steps 7–8,
§11 (inventory, scope, N/A restriction), and §11.3 (O-01).

| Finding | Source clause | Code change | Witnesses | Before | After |
|---|---|---|---|---|---|
| **F-01** invalid `NOT_APPLICABLE` accepted | §11 L2192 (N/A only for `output-digest/1` under O-01); §11.3 definitions L2425–2434, O-01 L2461; §10.1 step 8 L2172–2178 | `validate_report()` rejects N/A on any other execution check or on `cleanup/1`; the error is appended independently of the aggregate-verdict check | `ADV-07` | `capabilities/1 = N/A` + `producer-claims/1 = FAIL` would serialize `FAIL` | rejected: structural N/A error, even with a matching `FAIL` aggregate |
| **F-02** O-01 not validated | §11.3 L2427 (obligation definition), O-01 L2461, §11 L2192 | explicit `o01_facts` input; `o01_status()`/`o01_predicate()` require `expectedOutput.paths` empty, `expectedOutput.schema` null, `receipt.outputs` empty **and** `artifacts` null/`[]`; missing/unknown facts never establish O-01 | `ADV-08`–`ADV-12` | N/A was treated as proof of O-01 by the D7-A2 overlay | facts validated independently; D7-A2 still aggregates only at report level, but the report is rejected when O-01 fails |
| **F-03** scope metadata optional | §11 L2186–2194; `VerificationCheck` L2225–2231; inventory table scope column L2210–2246 | `scope_errors(scopes, check_ids)` is always called; missing field, missing per-check record, unknown record, duplicate record and wrong scope are all rejected | `ADV-13`–`ADV-18` | absent `scopes` skipped validation | rejected |

Additional O-01 fact identified from the source: `artifacts` must be `null` or `[]` (O-01 L2461), in
addition to the three conditions named in the finding. The predicate includes all four.

The four layers remain separate: literal step-7 aggregation, the D7-A2 owner overlay, the §11.0
admission aggregate, and the serialization validator. D7-A2 still changes only the report-level
aggregate at W1-O01 and never promotes N/A to a check-level PASS; the validator is a distinct
boundary that can reject a report whose owner aggregate is `PASS` (ADV-09–ADV-18).

No frozen G7 result changed: the 15,873-state enumeration, the single literal no-branch state
(W1-O01) and the zero D7-A2 undefined states are identical. The witness set grew from 16 to 28 and
the consistency harness from 101 to 212 assertions (212/212 pass). The independent encoding
cross-checks all 28 witnesses with 0 report-validity mismatches.

### G7-C3 corrective: serialization-boundary fidelity

| Finding | Source clause | Code change | Witnesses |
|---|---|---|---|
| **F1** O-01 facts were read from the report | §11 L2186–2192 (applicability and scope are derived from request/receipt, not supplied by the report producer); §11.3 L2427–2434; O-01 L2461 | `validate_report(report, source_context, …)`: O-01 is derived from a trusted source context with per-fact provenance (`request`/`receipt`/`verification-input`) and status. Report-controlled `o01_facts` are recorded but never consulted; missing, unknown or contradictory context cannot establish O-01. | `G7-C3-01`–`G7-C3-06` |
| **F2** enums not enforced at the boundary | §10 types L1964–1981; `VerificationCheck` L2225–2231; §14 L2685–2750 | `validate_wire()` rejects unknown check outcomes; `validate_report()` rejects unknown admission, cleanup outcome, `cleanupVerdict` and verdict before any aggregate can be accepted. Unknown values are never coerced. | `G7-C3-07`–`G7-C3-12` |
| **F3** a dict cannot represent duplicate IDs | §10 `VerificationReport.checks` array (L1970–1981); §11 L2211–2231 | The serialized representation is an ordered array of `{id, scope, outcome}`; a keyed view is derived only after the array validates. Duplicates are detected on the array. | `G7-C3-13`–`G7-C3-18` |

**Trusted-context representation.** Each O-01 fact is `{value, source, status}` with `source` in
`request`/`receipt`/`verification-input` and `status` in `ESTABLISHED`/`MISSING`/`UNKNOWN`/
`CONTRADICTORY`. O-01 holds iff all four facts are `ESTABLISHED` from the correct source and satisfy:
no output paths, no schema, no receipt outputs, `artifacts` null/`[]`. The four facts are exactly the
§11.3 obligation definition plus the O-01 `artifacts` condition; the contract defines no fifth
O-01 input.

**Wire shape.** `checks` is an ordered array of `VerificationCheck` objects (`id`, `scope`,
`outcome`), alongside the admission classification, verdict and `cleanupVerdict`. Validation order:
array structure → duplicate IDs → inventory completeness → scope → outcome enums →
admission/verdict/cleanupVerdict enums → N/A restriction → O-01 from trusted context → aggregate
consistency.

**SonarCloud.** The check on `fab2af8` failed the Quality Gate on *Security Rating on New Code*
(required ≥ A; reported C). The SonarCloud project is private and its issues API is not accessible
without a token, but the GitHub check-run annotations are retrievable and identify two findings:
(a) `audits/g7/model/freeze.sh` L21 — "Use '[[' instead of '[' for conditional tests" (shell code
smell; fixed); (b) `audits/g7/model/g7_model.py` L1861 — "Path Traversal via faulty LLM-supplied CLI
arguments in g7_model.baseline_record()" (confirmed vulnerability, CWE-22; fixed by resolving the
`--contract` path and requiring it to stay under the package root before opening). Issue keys from
the annotation links: `AaKc-VLTdACXL0kD6S0M` (shell) and `AaKc-VM1dACXL0kD6S0N` (path traversal).
Re-analysis of corrective commit `f315ab5` reports **Quality Gate PASS** with no annotations, so the *Security Rating on New Code ≥ A* condition is satisfied (the numeric rating itself is not exposed in the check payload). No suppression was used.

No frozen G7 result changed: the 15,873-state enumeration, the single literal no-branch state
(W1-O01) and the zero D7-A2 undefined states are identical. The witness set is now 46 and the
consistency harness 367 assertions (367/367 pass). The independent encoding cross-checks all 46
witnesses with 0 report-validity mismatches.

---

`FER: DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED`
`Implementation authorization: NONE`

Artifacts: repository package `audits/g7/` (model, independent checker, raw results, witness matrix,
manifests) and the published copies `docs/g7-audit-report.md`, `docs/g7-traceability.md`,
`docs/g7-witness-matrix.json` in PR #23.
