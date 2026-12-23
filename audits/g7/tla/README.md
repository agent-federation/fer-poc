# G7-TLC — independent TLA+/TLC cross-check

**Repository:** `agent-federation/fer-poc` · **Issue:** #22 · **PR:** #23
**Type:** bounded formal-verification supplement to G7, not a new audit stage
**Baseline:** `c10f0fecdd56429ae84ae3a724f8871326f4a00f`
**Contract:** `docs/fer-execution-contract-v0.2.3.3.11.md` (frozen copy in `../baseline/`)
**Contract SHA-256:** `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`

FER remains **DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED**.
Implementation authorization: **NONE**. D7-A2 is an owner-selected overlay, not
contract text.

## Purpose

Re-derive the G7 aggregation semantics independently in TLA+ and exhaustively
check the finite state space with TLC, under two configurations:

1. **literal** pinned §10.1 step-7 semantics;
2. the recorded **owner-selected D7-A2** overlay.

The goal is to confirm the existing G7 Python conclusions (particularly the
W1-O01 no-branch case) by a different method, not to re-open any owner decision.

## Toolchain

| Item | Value |
|---|---|
| TLC | `TLC2 Version 2026.12.16.022133 (rev: 7c00e6c)` |
| Java | OpenJDK `21.0.13.1` (Debian) |
| Spec | `G7TLC.tla` (TLA+ 2, standard modules only) |

The TLC version is recorded in every `results/*.out` log. A different TLC
version may change log formatting but not the checked state counts.

## Layout

| Path | Content |
|---|---|
| `G7TLC.tla` | independently authored TLA+ specification |
| `G7TLC-literal.cfg` | literal semantics: safety invariants + W1-O01 rejection |
| `G7TLC-literal-counterexample.cfg` | literal semantics: the `VerdictDefined` property expected to fail |
| `G7TLC-d7a2.cfg` | D7-A2 semantics: safety invariants + no UNDEFINED + W1-O01 serializes |
| `run.sh` | reproducible driver (three runs, expected exit codes and outcomes enforced) |
| `summarize.py` | extracts stable fields into `results/summary.json` and checks agreement with G7 |
| `results/*.out` | raw TLC logs |
| `results/runs.tsv` | one stable line per run (exit code, expected exit code, expected/observed result) |
| `results/summary.json` | machine-readable result summary and comparison |
| `HANDOFF.md` | short review brief for an external auditor |
| `CORRECTIONS.md` | corrective notes from the PR #36 review |
| `SHA256SUMS` | checksums of the deterministic files |

## Reproduction

```bash
cd audits/g7/tla
./run.sh
```

`run.sh` needs `tlc` (Java 21+ and `tla2tools.jar`), or set `TLC` to a launcher
path. `TLC` is a **single executable** (a path or command name), not a command
line with arguments; to pass arguments, wrap them in a script and point `TLC`
at it. It writes `results/` in place. The three runs can also be started by
hand:

```bash
tlc -config G7TLC-literal.cfg G7TLC.tla                 # expect exit 0
tlc -config G7TLC-d7a2.cfg G7TLC.tla                    # expect exit 0
tlc -config G7TLC-literal-counterexample.cfg G7TLC.tla  # expect exit 12 (invariant violation)
```

`run.sh` asserts both the exit code and the log outcome of each run, and
`summarize.py` fails if `runs.tsv` records an exit code different from the
expected one. Exit code 12 is TLC's invariant-violation code for the recorded
TLC version.

The counterexample run is *supposed* to fail: it is the W1-O01 witness. State
counts are deterministic; timestamps, seeds, pids and fingerprint estimates in
the logs are not. CI is not wired to this check: this repository's CI is a Bun
toolchain with no Java/TLA installation, and pinning a downloaded `tla2tools.jar`
would add an unverified network dependency. `run.sh` plus the recorded logs is
the deterministic local entrypoint.

## What the model is

A state is `<<admission, oc>>`, where `oc` is the full 11-check execution
inventory in §11 order and `admission` is an **internal scenario label**, not
the wire admission enum: it is one of the three context admission
classifications (`ADMITTED`, `ADMISSION_INCOMPLETE`, `ADMISSION_FAIL`) or the
separate mid-verification **mutation abort** (`MutationScenario`). Mutation is
not a fourth admission status; `MutationAbort` keeps its all-checks-FAIL /
cleanup-FAIL / verdict-FAIL behavior. `cleanup/1` is kept out of the state and
appended only for the cleanup-separation checks. `Next` is the stuttering
transition, so TLC enumerates exactly the finite snapshot set.

Per-admission outcome domains (the over-approximation documented in
`docs/g7-traceability.md`):

| Check | ADMITTED | ADMISSION_INCOMPLETE | ADMISSION_FAIL | MUTATION (abort) |
|---|---|---|---|---|
| 8 fully independent checks | PASS/FAIL | PASS/FAIL | PASS/FAIL | FAIL |
| `output-digest/1` | PASS/FAIL/INCOMPLETE/NOT_EVALUATED/N/A | FAIL/INCOMPLETE/N/A | PASS/FAIL/INCOMPLETE/NOT_EVALUATED/N/A | FAIL |
| `output-limit/1` | PASS/FAIL/INCOMPLETE | FAIL/INCOMPLETE | FAIL | FAIL |
| `capabilities/1` | PASS/FAIL/INCOMPLETE | FAIL/INCOMPLETE | FAIL | FAIL |
| `cleanup/1` (separate) | PASS/INCOMPLETE/FAIL | INCOMPLETE/FAIL | FAIL | FAIL |

Product sizes: `ADMITTED` 11,520 · `ADMISSION_INCOMPLETE` 3,072 ·
`ADMISSION_FAIL` 1,280 · mutation abort 1 → **15,873**.

## Correspondence with the pinned source and the Python model

The TLA+ rules are written from the clause text, not from the Python code. The
table records the intended correspondence after the fact.

| Layer | Pinned source | TLA+ operator | Python counterpart |
|---|---|---|---|
| L1 literal step 7 | §10.1 step 7 | `Step7Literal` | `step7_literal` |
| L2 D7-A2 | G6 #21 owner record (non-normative) | `Step7D7A2` | `step7_owner_d7a2` |
| L3 §11.0 | §11.0 aggregation rules | `S110` | `s110_aggregate` |
| L4 step 8 | §10.1 step 8 | `ReportValid` | `validate_report` / `validate_wire` |
| O-01 | §11.3 definitions, O-01 row, §11 | `o01` parameter of `ReportValid` | `o01_predicate` |
| Cleanup map | §10 step 6/5 | `CleanupMap` | `cleanup_verdict` |
| Inventory | §11 | `ExecChecks` / `ExecSeqs` | `EXEC_CHECKS` / `FULL_INVENTORY` |

Literal step 7 is encoded as three guarded cases in printed order; D7-A2 is
encoded as "admitted, complete inventory, every outcome PASS except at most the
O-01 N/A on `output-digest/1`", which is the same narrow neutrality rule as the
owner overlay but a different formulation from the Python branch code.

## Results

Raw logs: `results/literal.out`, `results/d7a2.out`,
`results/literal-counterexample.out`.

| Run | Config | Exit | States generated | Distinct states | Result |
|---|---|---|---|---|---|
| literal | `G7TLC-literal.cfg` | 0 | 31,746 | **15,873** | no invariant violation |
| D7-A2 | `G7TLC-d7a2.cfg` | 0 | 31,746 | **15,873** | no invariant violation |
| literal counterexample | `G7TLC-literal-counterexample.cfg` | 12 | — | — | `VerdictDefined` violated at **W1-O01** |

The generated count is twice the distinct count because the single stuttering
transition regenerates each state; the distinct count is the state space.

The counterexample state is exactly:

```
oc = <<PASS×8, "NOT_APPLICABLE" at output-digest/1, PASS, PASS>>
admission = "ADMITTED"
```

Existence comes from that run; uniqueness comes from `LiteralUndefinedShape`,
which is checked over all 15,873 states. Under D7-A2, `VerdictDefined` is checked
over all 15,873 states and is clean: the counterexample is eliminated. The
`D7A2NeutralityScope` invariant proves the overlay changes nothing except that
one class, and `W1O01D7A2Report` proves the W1-O01 report serializes as `PASS`
(with O-01 established and cleanup `PASS`) while the check-level outcome stays
`NOT_APPLICABLE`.

### Required checks

| ID | Requirement | TLA+ invariant | Status |
|---|---|---|---|
| TLC-01 | Exact 11-check inventory | `InventoryExact` | PASS |
| TLC-02 | Empty inventory rejected; no vacuous PASS | `NoVacuousPass` | PASS |
| TLC-03 | Execution FAIL dominates INCOMPLETE | `FailDominance` | PASS |
| TLC-04 | `ADMISSION_FAIL` cannot produce report PASS | `NoPassOutsideAdmitted` | PASS |
| TLC-05 | `ADMISSION_INCOMPLETE` cannot produce report PASS | `NoPassOutsideAdmitted` | PASS |
| TLC-06 | D7-A2 does not convert check-level N/A into PASS | `D7A2NeutralityScope` | PASS |
| TLC-07 | D7-A2 does not weaken FAIL dominance | `FailDominance` | PASS |
| TLC-08 | D8-B2 remains confined to `output-digest/1` | `D8B2Confined` | PASS |
| TLC-09 | Cleanup does not affect execution aggregation | `CleanupSeparation` | PASS |
| TLC-10 | Serialization rejects invalid/undefined verdicts | `SerializationSound`, `NARequiresO01`, `W1O01LiteralRejected` | PASS |
| TLC-11 | No valid full-inventory state remains UNDEFINED under D7-A2 | `VerdictDefined` (D7-A2 run) | PASS |

`NoVacuousPass` asserts both facts about the empty inventory: step 7 alone is
vacuously `PASS` under admitted context (the documented CP-10 hazard), and the
serialization boundary accepts no report with an empty inventory.

### Comparison with the G7 Python model

| Quantity | G7 Python | G7-TLC | Agreement |
|---|---|---|---|
| Enumerated execution states | 15,873 | 15,873 distinct | yes |
| Literal undefined states | 1 (W1-O01) | 1 witness (existence + uniqueness) | yes |
| Undefined states under D7-A2 | 0 | 0 (all states clean) | yes |
| States changed by D7-A2 | 1 | exactly the W1-O01 class | yes |
| §11.0 / step-7 disagreements (non-admitted) | 0 | 0 (`S110Agrees`) | yes |
| PASS without admitted context | 0 | 0 (`NoPassOutsideAdmitted`) | yes |
| FAIL-dominance violations | 0 | 0 (`FailDominance`) | yes |
| Cleanup-invariance violations | 0 | 0 (`CleanupSeparation`) | yes |
| D8-B2 leakage | 0 | 0 (`D8B2Confined`) | yes |
| CP-01–CP-10 aggregates | recorded table | `CPAgreement` | yes |

No disagreement was found, so neither model was changed.

## Assumptions and abstraction boundary

- **Reachability over-approximation.** The state space is the product of
  per-check domains derived from the pinned clauses. It is a superset of the
  true source-reachable set, so universal negative conclusions ("no such state")
  are sound a fortiori; a concrete witness still relies on the domain argument.
- **Abstract outcomes, no bytes.** Outcomes are labels (`PASS`, `FAIL`,
  `INCOMPLETE`, `UNSUPPORTED`, `NOT_EVALUATED`, `NOT_APPLICABLE`). The model does
  not establish concrete byte-level request/receipt reachability.
- **O-01 context.** O-01 is a Boolean input to the serialization boundary; its
  trusted-source-context derivation is not modeled. The state space treats the
  N/A outcome as possible, and `ReportValid` accepts it only when O-01 is
  established.
- **Serialization boundary.** `ReportValid` is an **abstract consistency
  predicate, not a complete implementation of §10.1 step 8**. It models
  verdict/pipeline consistency (so `UNDEFINED` is rejected), the cleanup
  mapping, no `PASS`/`confirmed` without admitted context, N/A confinement to
  `output-digest/1`, and O-01 for an N/A `output-digest/1`. It does **not**
  model the 12-element serialized inventory array (11 execution checks +
  `cleanup/1`), per-check scope metadata, duplicate/unknown check IDs, mandatory
  limitations, canonicalization, or `reportDigest`. Those remain covered by the
  G7 Python ADV cases (`G7-C2` F-01/F-03, `G7-C3-13`–`G7-C3-18`), not by TLC.
- **Mutation.** Mid-verification mutation is modeled as a separate abort
  scenario in the internal state label, not as a fourth admission
  classification and not as a wire report.
- **Cleanup.** `cleanup/1` is not a state variable; `CleanupSeparation`
  quantifies over its source-derived domain at every state, mirroring the Python
  cleanup-invariance loop.
- **D7-A2 and D8-B2.** Both are treated as the recorded owner selections: D7-A2
  is applied only in L2, and D8-B2 only explains why `output-digest/1` may
  retain an independent outcome under `ADMISSION_FAIL`.
- **No liveness.** All properties are state invariants; no temporal property is
  checked. TLC's fingerprint set is probabilistic, with a negligible collision
  estimate reported in each log.
- **Normative status.** The TLA+ model is verification evidence, not normative
  text, and cannot amend, reinterpret or ratify the contract.

## Source traceability

Inputs read: the frozen contract copy `../baseline/fer-execution-contract-v0.2.3.3.11.md`
at the pinned hash (§2.1 SA-08, §10.1 steps 4–8, §11, §11.0, §11.3),
`docs/g7-audit-report.md`, `docs/g7-traceability.md`, and the existing
`model/g7_model.py` / `model/independent_check.py` for the comparison only.
No pinned contract or frozen G1–G6 artifact was modified, and the existing G7
results were not rewritten.

The additive TLA+ files are not listed in `../PACKAGE-SHA256SUMS`; that manifest
covers the frozen G7 package as published, and this supplement deliberately does
not rewrite it. `run.sh` regenerates only `results/` here.
