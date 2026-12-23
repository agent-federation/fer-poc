# G7 reproducibility package — FER v0.2.3.3.11

**Task:** https://github.com/agent-federation/fer-poc/issues/22
**Pull request:** https://github.com/agent-federation/fer-poc/pull/23
**Report:** `docs/g7-audit-report.md` · **Traceability:** `docs/g7-traceability.md`
**Governance:** FER: DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED · Implementation authorization: NONE

## Baseline (frozen)

| Item | Value |
|---|---|
| Repository | `agent-federation/fer-poc` |
| Commit | `c10f0fecdd56429ae84ae3a724f8871326f4a00f` |
| Contract | `docs/fer-execution-contract-v0.2.3.3.11.md` |
| Version | `v0.2.3.3.11` |
| Lines | 2,876 (`wc -l`; the final line is unterminated, 2,877 logical lines) |
| SHA-256 | `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6` |

`baseline/fer-execution-contract-v0.2.3.3.11.md` is a read-only copy of the pinned object and must hash
to the value above.

## Final bounded verdict

`UNNECESSARY` under the recorded owner semantics (D7-A2) and the complete 11-check execution
inventory. Under the literal pinned text alone there is exactly one valid no-branch state (W1-O01:
admitted, `output-digest/1 = NOT_APPLICABLE` under O-01, all other execution checks `PASS`). The
owner-selected semantic positions (D4-A, D1-C, D5-YES, D8-B2, D6-PER-PRED, D7-A2, non-empty
inventory) are applied only as an explicitly labeled overlay; they are not normative amendments and
are not ratified here.

## Layout

| Path | Content |
|---|---|
| `baseline/` | pinned contract copy (read-only input) |
| `model/g7_model.py` | primary executable model; writes `witnesses/` and `results/` |
| `model/independent_check.py` | independent second encoding (count-based table, no import from the primary model) |
| `model/freeze.sh` | deterministic regeneration of the integrity manifests |
| `results/G7-RESULTS.json` | raw machine-readable results (enumeration, reachability, invariants, witness consistency checks, W5/W6 comparison) |
| `results/INDEPENDENT-CROSS-CHECK.json` | independent encoding output |
| `witnesses/G7-WITNESS-MATRIX.json` | 46 witnesses with predicate-, check-, step-7-, §11.0- and serialization-level records, trusted O-01 source context and the serialized wire array (byte-identical to `docs/g7-witness-matrix.json`) |
| `SHA256SUMS` | core deliverables |
| `PACKAGE-SHA256SUMS` | every file in this package except itself and `PACKAGE-MANIFEST.json` |
| `PACKAGE-MANIFEST.json` | package metadata and manifest hashes |

## Reproduction

Python 3 standard library only; no network access; no timestamps or randomness, so outputs are
byte-deterministic.

```bash
git clone https://github.com/agent-federation/fer-poc.git
cd fer-poc/audits/g7

# integrity
sha256sum -c SHA256SUMS
cd .. && sha256sum -c g7/PACKAGE-SHA256SUMS && cd g7

# baseline
sha256sum baseline/fer-execution-contract-v0.2.3.3.11.md   # pinned hash
wc -l baseline/fer-execution-contract-v0.2.3.3.11.md        # 2876

# model + invariants + witness consistency assertions
python3 model/g7_model.py --check --write

# independent second encoding
python3 model/independent_check.py

# byte reproducibility against the committed artifacts
git diff --exit-code
git status --porcelain   # must print nothing; every generated file is committed
cmp witnesses/G7-WITNESS-MATRIX.json ../../docs/g7-witness-matrix.json
```

Expected headline counts: 15,873 enumerated states; 1 literal `UNDEFINED` state (W1-O01 only);
0 `UNDEFINED` states under D7-A2; 0 step-7/§11.0 disagreements on non-admitted states; 367/367
witness consistency assertions passing over all 46 witnesses; 0 mismatches between the two
encodings (aggregation and report validity).

## Corrective notes

**G7-C1.** Independent review found (1) the evidence package was not repository-accessible and
(2) `ADV-04`/`ADV-05` reported a synthetic all-`PASS` vector while recording context-dependent
statuses that contradict it. The package is now published here, and those witnesses separate a
labeled `counterfactual_outcome_vector` (synthetic, unreachable) from `source_derived_outcomes`
(actual §11.0/§11.1 results).

**G7-C2.** The serialization validator was hardened against three findings:
- **F-01:** `NOT_APPLICABLE` is rejected on any check other than `output-digest/1`, independently of
  the aggregate verdict (`ADV-07`).
- **F-02:** O-01 applicability is an explicit input predicate over `expectedOutput.paths`,
  `expectedOutput.schema`, `receipt.outputs` and `artifacts`; N/A is rejected when any fact is false
  or unknown (`ADV-08`–`ADV-12`).
- **F-03:** per-check `scope` metadata is required and validated for every serialized check
  (`ADV-13`–`ADV-18`).

**G7-C3.** The boundary now validates the actual wire shape and trust boundary:
- **F1:** O-01 is derived from a trusted request/receipt/verification-input context, never from
  report-controlled facts; missing/unknown/contradictory context cannot establish O-01
  (`G7-C3-01`–`G7-C3-06`).
- **F2:** admission, check outcomes, cleanup outcome, `cleanupVerdict` and report verdict are
  validated against their normative domains before aggregation (`G7-C3-07`–`G7-C3-12`).
- **F3:** `checks` is modeled as the serialized ordered array of `{id, scope, outcome}`, so duplicate
  IDs are detected before any keyed conversion (`G7-C3-13`–`G7-C3-18`).

See the report §14. The bounded verdict is unchanged.

## Provenance and limitations

Produced by an independent formal-verification auditor agent operated by `zaebee`. Independence is
methodological, not organizational (same operator/environment as prior audits). Reachability is an
over-approximation of the true source-reachable set; outcomes are abstract labels; no concrete
request/receipt bytes; no TLA+/SMT execution. Full limitations: report §10.
