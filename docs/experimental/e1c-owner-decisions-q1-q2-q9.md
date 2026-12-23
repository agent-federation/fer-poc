# E1c owner decisions — Q1, Q2, Q9

**Status:** OWNER DECISION RECORD · all three decisions `PENDING` · **no B1 Implementation GO**.
**Repo:** `agent-federation/fer-poc` @ `55b6997` (E1c design audit merged in PR #43).
**Baseline:** FER execution contract `v0.2.3.3.11`, pinned `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE`.
**Scope:** exactly E1C-Q1, E1C-Q2 and E1C-Q9 from §12.2 of the merged E1c audit. This document does not modify the audit, the contract, M0, the evaluator or any implementation.

**No decision is taken here.** Every option is presented for the owner; the proposed readings from the audit are shown as proposals, not as accepted rules. The decision and rationale fields are deliberately unfilled.

---

## 0. Summary

| ID | Topic | E1c proposed reading (NOT accepted) | Status | Gates |
| --- | --- | --- | --- | --- |
| **Q1** | Artifact ID matches one receipt output while its path matches another | O-08 `FAIL` / `fer.integrity.artifact-metadata-mismatch` | `PENDING` | B1 Implementation GO (shared-model gate; §1.5) |
| **Q2** | Meaning of O-12 "ID/path set": pairs or union | Bijective correspondence to a strict subset of receipt outputs | `PENDING` | B1 Implementation GO |
| **Q9** | `capabilities/1` context applicability when it is undetermined | None chosen; the M0 projection currently rejects | `PENDING` | M0 projection of `capabilities/1` |

Allowed owner-decision values: `ACCEPT PROPOSED`, `SELECT OPTION <id>`, `DEFER`, `REJECT`.
Allowed rationale value: free text, required when a decision is recorded.

---

## 1. E1C-Q1 — non-unique artifact correspondence

### 1.1 Ambiguity

§11.3 defines: an artifact "corresponds" to a receipt output when **its ID or its path** matches
that receipt output, and O-08 compares "an artifact corresponding to a receipt output by ID or
path" against "that receipt output".

If artifact `A` has `A.id === X.id` for receipt output `X` and `A.path === Y.path` for a different
receipt output `Y` (`X ≠ Y`), there is no single "the receipt output it corresponds to". The same
correspondence is used by O-08 and O-09, and schema validation targets receipt outputs by path
(§11.4).

### 1.2 References

- §11.3 definitions and rows O-08, O-09.
- §11.0 `output-digest/1` row (O-08 is context-independent; O-09 is context-independent but digest-dependent).
- §11.4 (schema validation applies to each receipt output whose path is in `expectedOutput.paths`).
- E1c audit §3.6 (OD-12, OD-13) and §12.2 Q1.

### 1.3 Options

| Option | Rule | O-08 outcome | Downstream effect |
| --- | --- | --- | --- |
| **Q1-A** (proposed in the audit) | Non-unique correspondence is itself O-08 `FAIL` with `fer.integrity.artifact-metadata-mismatch` | `FAIL` | No comparison target is defined for O-09/schema; a later digest slice must define one too. |
| **Q1-B** | ID-first: compare against the output whose ID matches | `FAIL` (the artifact path differs from that output's path, given unique outputs) | O-09 compares against `X`. |
| **Q1-C** | Path-first: compare against the output whose path matches | `FAIL` (the artifact ID differs from that output's ID, given unique outputs) | O-09 compares against `Y`. |
| **Q1-D** | Owner-defined rule | Owner-defined | Owner-defined |

Observation for the owner: with unique receipt outputs (O-02 does not match), every single-target
reading above yields O-08 `FAIL`. The options differ in the recorded target and in how a later
O-09/schema stage would select bytes, not in the O-08 outcome. Under duplicate outputs, O-02
precedes and this ambiguity does not arise.

### 1.4 Consequences

- **Predicate outcome:** O-08 is `FAIL` under Q1-A/Q1-B/Q1-C. Q1-D is constrained by O-08's
  id/path/bytes/mediaType comparison and cannot faithfully produce `PASS` for this artifact.
- **Implementation scope:** Q1-A needs no target selection; Q1-B/Q1-C add a deterministic target
  selector that B3 would reuse. No M0 change follows from any option.
- **Blocking:** see §1.5. The merged E1c audit records Q1 as a B1 gate; this record keeps the gate
  and does not relax it.

### 1.5 B1 gate reconciliation

Q1 has two different effects, and they must not be conflated:

| Effect | B1 (`output-digest/1`, OD-12 / O-08) | Later B3 (O-09) / C (schema target) |
| --- | --- | --- |
| Winning outcome for the cross-matched artifact | `FAIL` under Q1-A, Q1-B and Q1-C | Not a B1 question |
| Mandatory limitation | `fer.integrity.artifact-metadata-mismatch` under all three | O-09's `fer.integrity.output-digest-mismatch` may depend on the selected output |
| Correspondence target | Not used by Q1-A; `X` by Q1-B; `Y` by Q1-C | Undefined by Q1-A; `X`/`Y` respectively otherwise |

Why the merged audit still records Q1 as a B1 gate:

1. **Acceptance criterion 15 is procedural.** Audit #43 item 15 requires Q1/Q2 to be accepted by the owner before any B1 Implementation GO. That gate does not depend on the O-08 outcome being undefined.
2. **Shared model continuity.** Even where O-08 is `FAIL` under every option, an implementation must encode one correspondence rule. Choosing ID-first or path-first in B1 code would silently create the target that B3 and schema validation inherit.
3. **Q1 × Q2 interaction.** The proposed Q2-A bijection falls back to Q1 for cross-matching. Without Q1, O-12's behaviour for that input is undefined.

**Audit inconsistency for owner review.** §12.2 Q1 and acceptance criterion 15 describe the gate as blocking because "the O-08 outcome is undefined without a rule". Under the stated options the O-08 **outcome** is `FAIL`, not undefined; what is undefined is the correspondence **target**. Two owner readings are possible:

- If the gate means "no B1-observable outcome may be undefined", Q1 does **not** block B1 GO and the audit's stated reason is too strong.
- If the gate means "no shared correspondence model may be encoded before the owner decides", Q1 blocks B1 GO as recorded.

This document does not choose between those readings, does not relax the gate and does not select an option. The gate remains as recorded until the owner decides.

### 1.6 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `PENDING` |
| Option | `PENDING` |
| Rationale | `PENDING` |

---

## 2. E1C-Q2 — meaning of the O-12 "ID/path set"

### 2.1 Ambiguity

§11.3 O-12: "Supplied artifact ID/path set is a strict subset of the unique receipt output
ID/path set" → `INCOMPLETE` + `fer.integrity.outputs-incomplete`.

"ID/path set" is not defined. It can be read as:

- the **union** of all IDs and all paths on each side; or
- a set of **(id, path) pairs** / a correspondence between artifacts and outputs.

The reading changes when O-12 matches, and therefore when partial artifacts are reported as
`INCOMPLETE`.

### 2.2 References

- §11.3 row O-12 and its definitions of correspondence.
- §11.0 `output-digest/1` row (O-12 is context-independent).
- §14 mandatory limitation `fer.integrity.outputs-incomplete`.
- E1c audit §3.6 (OD-19) and §12.2 Q2.

### 2.3 Options

| Option | Rule | O-12 matches when | Consequence |
| --- | --- | --- | --- |
| **Q2-A** (proposed in the audit) | Bijective correspondence: every supplied artifact maps to a distinct receipt output; O-12 matches when the mapping is injective and at least one output is unmapped. Cross-matching falls back to Q1. | At least one output has no artifact and no two artifacts map to the same output | "Partial artifacts" means exactly "an output has no artifact". |
| **Q2-B** | Union reading: compare the union of supplied IDs and paths with the union of receipt output IDs and paths. | The supplied union is a strict subset of the receipt union | A single artifact can cover two outputs, and a cross-match can mask a missing output; the union may be equal while artifacts are fewer. |
| **Q2-C** | Pair multiset: compare the multiset of `(id, path)` pairs without a bijection requirement. | The supplied pair multiset is a strict subset | Depends on duplicate handling already owned by O-07. |
| **Q2-D** | Owner-defined rule | Owner-defined | Owner-defined |

O-12 can only produce `INCOMPLETE`; it never produces `PASS` or `FAIL` by itself. Under Q2-A a
cross-match is not a valid bijection and is handled by Q1; under Q2-B it can be counted as coverage.

### 2.4 Consequences

- **Predicate outcome:** `INCOMPLETE` + `fer.integrity.outputs-incomplete` when O-12 matches;
  otherwise no O-12 effect.
- **Implementation scope:** Q2-A needs an injective mapping and reuses Q1's correspondence rule;
  Q2-B needs only set operations. No M0 change follows from any option.
- **Blocking:** the E1c audit records Q2 as blocking B1 GO because the O-12 outcome is undefined
  without a reading.

### 2.5 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `PENDING` |
| Option | `PENDING` |
| Rationale | `PENDING` |

---

## 3. E1C-Q9 — `capabilities/1` context applicability

### 3.1 Ambiguity

M0's `PredicateEvaluation` is a closed union:

```ts
| { kind: 'not-applicable' }        // no context-dependent predicate applies
| { kind: 'required-unavailable' }  // one applies but cannot be evaluated without admitted context
| { kind: 'evaluated'; outcome: CheckOutcome; limitations?: readonly Limitation[] }
```

In B1 there is no capability-descriptor ingress. When receipt cleanup is **not confirmed**, B1
cannot determine whether a descriptor attestation is present, so it cannot truthfully choose
`not-applicable` or `required-unavailable`. The independent `capabilities/1` result is
`INCOMPLETE` with `fer.integrity.capability-descriptor-unbound`, but M0 still receives and
aggregates the separate context field.

The `capabilities/1` C predicates are conditional:

- attestation validity/time/subject/scope and normalized assurance/`capabilityDigest` apply only
  when an attestation whose validity uses `verificationTime` is present;
- termination/cleanup assurance compatibility applies when cleanup evidence is confirmed
  (§7, §11.1) and is derivable from the receipt alone.

### 3.2 References

- §7 (attestation, assurance normalization, termination compatibility).
- §11.0 `capabilities/1` row; §11.1 `capabilities/1`.
- §2.1 SA-08 (`VerifierContext` admission; context-dependent predicates require admitted context).
- `src/experimental/fer-evaluator.ts`: `PredicateEvaluation`, `aggregateExecutionCheck`, `validateEvaluationInput`.
- E1c audit §7.1, §7.3 and §12.2 Q9.

### 3.3 Options

| Option | Rule | M0 change | Consequence |
| --- | --- | --- | --- |
| **Q9-A** | Accept a documented conservative approximation: undetermined applicability maps to `required-unavailable`, explicitly labelled an approximation. | None | The projection is always available. It may assert that a predicate applies when that is not established. It is fail-closed (never permits a context-dependent PASS), but semantically inaccurate. |
| **Q9-B** | Authorize an explicit M0 representation for undetermined applicability (for example a new `PredicateEvaluation` variant) with defined aggregation semantics. | **M0 scope change** — `fer-types`/`fer-evaluator` guard, validation, aggregation and tests, plus documentation. Requires separate authorization. | Faithful representation; larger scope and a new owner decision on the aggregation rule. |
| **Q9-C** | Keep the current interim behaviour: the M0 projection rejects with `capability-context-applicability-undetermined`; only confirmed-cleanup fixtures are projected (`required-unavailable`). | None | No misstatement and no M0 change, but B1 M0 integration is unavailable for unconfirmed cleanup. This is the audit's current state, not a decision. |
| **Q9-D** | Owner-defined rule | Owner-defined | Owner-defined |

The two decision options requested for the owner are **Q9-A** and **Q9-B**. Q9-C describes the
interim behaviour recorded in the audit; it is not an accepted resolution.

### 3.4 Consequences

- **Predicate outcome:** the `capabilities/1` independent outcome is `INCOMPLETE` +
  `fer.integrity.capability-descriptor-unbound` in all options. Only the context field differs.
- **M0 report:** under `ADMITTED`, Q9-A keeps the projection and Q9-C rejects it; Q9-B keeps it with
  a faithful variant. Under `ADMISSION_INCOMPLETE`, M0-G1 drops the descriptor-unbound limitation
  because the check is mixed and the outcome is not `FAIL`.
- **Implementation scope:** Q9-A is adapter-only; Q9-B is an M0 change and cannot be implemented
  under the E1c no-M0-change constraint; Q9-C is the status quo.

### 3.5 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `PENDING` |
| Option | `PENDING` |
| Rationale | `PENDING` |

---

## 4. What this document does not decide

- No **B1 Implementation GO**; Q1/Q2 remain mandatory owner decisions before it.
- No resolution of **IC-2**, **N-6**, **N-7**, **B2**, **B3** or any **C** predicate.
- No change to the pinned contract, M0, `VerificationReport`, admission semantics or the merged
  E1c audit.
- Q9-B, if selected, is an M0 scope change requiring its own authorization and PR; this document
  only records the option.
