# E1c owner decisions — Q1, Q2, Q9

**Status:** OWNER DECISION RECORD · Q1 `ACCEPTED` (Q1-A) · Q2 `ACCEPTED` (Q2-A) · Q9 design direction `ACCEPTED` (Q9-B) · **no B1 Implementation GO** · **no M0 change authorized**.
**Repo:** `agent-federation/fer-poc` @ `234e259` (owner decision record merged in PR #44; E1c design audit in PR #43).
**Baseline:** FER execution contract `v0.2.3.3.11`, pinned `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE`.
**Scope:** exactly E1C-Q1, E1C-Q2 and E1C-Q9 from §12.2 of the merged E1c audit. This document does not modify the audit, the contract, M0, the evaluator or any implementation.

**Decisions recorded 2026-12-23.** Q1-A and Q2-A are accepted owner decisions. Q9-B is accepted only as a design direction: it does not authorize an M0 change. B1 Implementation GO remains a separate decision that has not been taken.

---

## 0. Summary

| ID | Topic | E1c proposed reading | Owner decision | Status | Gates |
| --- | --- | --- | --- | --- | --- |
| **Q1** | Artifact ID matches one receipt output while its path matches another | O-08 `FAIL` / `fer.integrity.artifact-metadata-mismatch` | `Q1-A` | `ACCEPTED` | B1 gate satisfied; B1 Implementation GO remains separate |
| **Q2** | Meaning of O-12 "ID/path set": pairs or union | Bijective correspondence to a strict subset of receipt outputs | `Q2-A` | `ACCEPTED` | B1 gate satisfied; B1 Implementation GO remains separate |
| **Q9** | `capabilities/1` context applicability when it is undetermined | None chosen; the M0 projection currently rejects | `Q9-B` (design direction) | `ACCEPTED` | Design direction only; an M0 change needs separate authorization |

Recorded decisions: `Q1-A`, `Q2-A`, `Q9-B` (design direction only).
No other option is accepted, and no implementation is authorized by this record.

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
| **Q1-A** (ACCEPTED) | Non-unique correspondence is itself O-08 `FAIL` with `fer.integrity.artifact-metadata-mismatch` | `FAIL` | No comparison target is defined for O-09/schema; a later digest slice must define one too. |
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
- **Blocking:** see §1.5. Q1 is now accepted as Q1-A, which satisfies the merged audit's Q1 gate; B1 Implementation GO is still a separate decision.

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

Q1-A resolves this ambiguity in favour of the second reading: the correspondence model is fixed to "ambiguous, no target" before B1 code. The Q1 owner-decision gate is now satisfied. B1 Implementation GO remains a separate decision and has not been granted.

**Owner decision (2026-12-23): Q1-A accepted.** This adopts the second reading for implementation planning: the correspondence model is fixed to "ambiguous, no target" before B1 code. The first reading ("the outcome is not undefined, so there is no gate") is not adopted. The audit's "outcome is undefined" wording remains imprecise, but the accepted rule resolves the implementation question. B1 Implementation GO is not granted by this record.

### 1.6 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `ACCEPTED` (2026-12-23) |
| Option | `Q1-A` |
| Rationale | Cross-matched artifact correspondence is ambiguous: no single receipt output is the correspondence target when `A.id === X.id` and `A.path === Y.path` with `X != Y`. `output-digest/1` MUST `FAIL` and emit `fer.integrity.artifact-metadata-mismatch`. Neither `X` nor `Y` is selected; ID-first and path-first fallbacks are rejected. The O-08 outcome remains distinct from subsequent B3 O-09 / C schema target selection, which this decision does not define. |

**Accepted semantics (recorded decision; the pinned contract is unchanged):**

- Correspondence is treated as ambiguous.
- `output-digest/1` produces `FAIL`.
- The mandatory limitation is `fer.integrity.artifact-metadata-mismatch`.
- No correspondence target is selected for the cross-matched artifact.
- No ID-first or path-first fallback is permitted.
- The O-08 outcome is kept separate from B3 O-09 and C schema target selection, which remain undefined by this decision.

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
| **Q2-A** (ACCEPTED) | Bijective correspondence: every supplied artifact maps to a distinct receipt output; O-12 matches when the mapping is injective and at least one output is unmapped. Cross-matching falls back to Q1. | At least one output has no artifact and no two artifacts map to the same output | "Partial artifacts" means exactly "an output has no artifact". |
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
  without a reading. Q2 is now accepted as Q2-A, which satisfies that gate; B1 Implementation GO
  remains a separate decision.

### 2.5 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `ACCEPTED` (2026-12-23) |
| Option | `Q2-A` |
| Rationale | O-12 is interpreted by bijective correspondence over `(id, path)` pairs: each supplied artifact corresponds to exactly one receipt output; each matched receipt output corresponds to at most one supplied artifact; ID and path must identify the same output; cross-matches are handled by Q1; and the supplied correspondence set must be a strict subset of the unique receipt outputs. Independent union membership of IDs and paths is rejected. |

**Accepted semantics (recorded decision; the pinned contract is unchanged):**

- Each supplied artifact corresponds to exactly one receipt output.
- Each matched receipt output corresponds to at most one supplied artifact.
- ID and path must identify the same output.
- Cross-matches are handled by Q1 (Q1-A: O-08 `FAIL`).
- The supplied correspondence set is a strict subset of unique receipt outputs.
- O-12 is not reinterpreted as independent union membership of IDs and paths.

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

The decision options for the owner were **Q9-A** and **Q9-B**. **Q9-B has been accepted as a design
direction only**; Q9-A is not accepted. Q9-C describes the interim behaviour that remains in force
until an M0 change is separately authorized.

### 3.4 Consequences

- **Predicate outcome:** the `capabilities/1` independent outcome is `INCOMPLETE` +
  `fer.integrity.capability-descriptor-unbound` in all options. Only the context field differs.
- **M0 report:** under `ADMITTED`, Q9-A would keep the projection and Q9-C rejects it; Q9-B would
  keep it with a faithful variant once a separate M0 change is authorized. Under
  `ADMISSION_INCOMPLETE`, M0-G1 drops the descriptor-unbound limitation because the check is mixed
  and the outcome is not `FAIL`.
- **Implementation scope:** Q9-A is adapter-only; Q9-B is an M0 design direction, accepted here,
  but it cannot be implemented under the E1c no-M0-change constraint; Q9-C is the status quo.

### 3.5 Owner decision

| Field | Value |
| --- | --- |
| Owner decision | `ACCEPTED` (design direction only, 2026-12-23) |
| Option | `Q9-B` |
| Rationale | An explicit M0 representation of "applicability undetermined" is the accepted design direction. This is NOT authorization to change M0: the variant is not implemented, and its aggregation/admission semantics are not defined here. A separate M0 design change and explicit implementation authorization are required. Until then the `capability-context-applicability-undetermined` projection rejection is preserved, and `required-unavailable` MUST NOT be substituted as though applicability were established. |

**Decision effect:**

- Q9-B approves a **design direction only**.
- No M0 file, type, guard, validator or aggregation rule is changed by this record.
- The new variant's name, shape, aggregation and admission semantics require a separate M0 design change with explicit implementation authorization.
- Until that change lands, `capabilities/1` with unconfirmed cleanup keeps the projection rejection `capability-context-applicability-undetermined`.
- `required-unavailable` is not used as a substitute.

---

## 4. What this document does not decide

- No **B1 Implementation GO**: Q1/Q2 are now accepted, but B1 GO is a separate decision not taken here.
- No resolution of **IC-2**, **N-6**, **N-7**, **B2**, **B3** or any **C** predicate.
- No change to the pinned contract, M0, `VerificationReport`, admission semantics or the merged
  E1c audit.
- Q9-B is accepted as a design direction only; it is not authorization to change M0. Any M0 change
  needs its own design and explicit implementation authorization.
