# Corrections after PR #36 review

Scope: presentation of the mutation scenario, serialization-abstraction
documentation, runner hardening, and evidence regeneration. No change to the
pinned contract, the G7 Python model, owner decisions, G7 conclusions, or
implementation authorization. State counts and the W1-O01 witness are
unchanged.

## 1. Mutation separated from admission classification

- `AdmissionSet` is the three-valued context admission classification
  (`ADMITTED`, `ADMISSION_INCOMPLETE`, `ADMISSION_FAIL`).
- `MutationScenario` is a **separate abort scenario**, not a fourth admission
  status. `ScenarioSet` unions them only for the internal state label; it is
  not a wire enum and no report carries `MUTATION`.
- `MutationAbort` checks the preserved behavior: every execution check `FAIL`,
  `cleanup/1` `FAIL`, step 7 and §11.0 `FAIL`, `cleanupVerdict:'failed'`.
- The state space is unchanged: 11,520 + 3,072 + 1,280 + 1 = 15,873.

## 2. Serialization abstraction clarified

- `ReportValid` is documented as an **abstract consistency predicate, not a
  complete implementation of §10.1 step 8**.
- Omitted wire checks: the 12-element serialized inventory representation
  (11 execution checks + `cleanup/1`), per-check scope metadata,
  duplicate/unknown check IDs, mandatory limitations, canonicalization, and
  `reportDigest`.
- Those checks remain covered by the G7 Python ADV cases (`G7-C2` F-01/F-03,
  `G7-C3-13`–`G7-C3-18`), not by TLC.

## 3. Runner hardened

- `run.sh` asserts the expected **exit code** for each run (0, 0, 12) in
  addition to the expected log outcome.
- `summarize.py` fails when `runs.tsv` records an exit code that differs from
  the expected one.
- `TLC` is documented and enforced as a **single executable** (path or command
  name), not as a command line with arguments; arguments must be wrapped in a
  script.

## 4. Evidence preserved and regenerated

- All three TLC configurations were re-run after the changes.
- `results/*.out`, `results/runs.tsv` and `results/summary.json` were
  regenerated.
- `SHA256SUMS` was updated.

Recorded outcome: literal 15,873 distinct states (exit 0), D7-A2 15,873
distinct states (exit 0), literal counterexample at W1-O01 (exit 12). No
invariant violation in the two clean runs.
