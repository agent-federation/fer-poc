# G7-TLC audit handoff

Entry point for an external review of the TLA+/TLC cross-check. The full
method, correspondence table and limitations are in `README.md`; this file is
the short review brief.

## Artifact under audit

| File | Role |
|---|---|
| `G7TLC.tla` | independently authored TLA+ specification |
| `G7TLC-literal.cfg` | literal semantics: safety invariants + W1-O01 rejection |
| `G7TLC-literal-counterexample.cfg` | literal semantics: `VerdictDefined`, expected to fail |
| `G7TLC-d7a2.cfg` | D7-A2 semantics: safety + no UNDEFINED + W1-O01 serializes |
| `run.sh` | reproducible driver, enforces the expected outcome of each run |
| `summarize.py` | stable-field extraction and comparison with the G7 Python model |
| `results/*.out` | raw TLC logs |
| `results/runs.tsv` | exit code and expected/observed result per run |
| `results/summary.json` | machine-readable result summary |
| `CORRECTIONS.md` | corrective notes from the PR #36 review |
| `../../docs/g7-tlc-addendum.md` | concise report addendum |

## Reproduce

```bash
cd audits/g7/tla
./run.sh
```

Requires Java 21+ and `tlc` (tla2tools). `TLC` must be a single executable,
not a command with arguments. Recorded with TLC `2026.12.16.022133 (rev:
7c00e6c)`. Expected exit codes: 0 for the literal and D7-A2 runs, 12 for the
counterexample run.

## Claims to check

1. The state space is the 15,873-state execution product and matches the G7
   Python enumeration.
2. Under literal semantics exactly one state has no defined verdict: W1-O01
   (admitted, `output-digest/1 = NOT_APPLICABLE`, all other checks `PASS`).
3. D7-A2 eliminates exactly that state and changes no other state.
4. `SafetyCore` holds in both configurations; `VerdictDefined` holds under
   D7-A2 and is the only expected violation under literal semantics.
5. The CP-01–CP-10 aggregate values in `CPAgreement` match
   `docs/g7-audit-report.md` §5.
6. Each run's exit code matches its expectation (0, 0, 12) and `summarize.py`
   rejects a recorded mismatch.

## Questions for the reviewer

- Is `OutcomeDomain` a faithful over-approximation of the documented source
  domains, or does it admit states the source traceability does not justify?
- Is `Step7D7A2` exactly the recorded D7-A2 rule (neutrality only in the
  all-PASS condition, complete inventory) and nothing broader?
- Is `S110` right to return `NOT_DEFINED` for `ADMITTED` instead of inventing
  an aggregate?
- Does the `ReportValid` abstraction omit a §10.1 step-8 condition that could
  change a conclusion? It is deliberately an abstract consistency predicate,
  not a full step-8 implementation: the 12-element wire inventory, per-check
  scope, duplicate/unknown IDs, mandatory limitations, canonicalization and
  report digest are omitted and left to the G7 Python ADV cases.
- Does any invariant restate its own hypothesis (i.e. check nothing)? The
  intended non-trivial ones are `LiteralUndefinedShape`,
  `D7A2NeutralityScope`, `FailDominance`, `D8B2Confined`,
  `CleanupSeparation` and `InvalidNARejected`.
- Are the CP vectors in `G7TLC.tla` the published witness vectors? They were
  taken from `../witnesses/G7-WITNESS-MATRIX.json`.

## Known limitations

See `README.md` §"Assumptions and abstraction boundary". In short: abstract
outcome labels, product over-approximation of reachability, no concrete bytes,
O-01 as a Boolean boundary input, wire-array shape abstracted, cleanup not a
state variable, D7-A2 and D8-B2 are owner overlays rather than contract text.

## Integrity

`SHA256SUMS` covers the deterministic files. `results/*.out` logs contain
timestamps, seeds and pids, so they are committed as evidence but not
checksummed. Corrections made after the first review are recorded in
`CORRECTIONS.md`.
