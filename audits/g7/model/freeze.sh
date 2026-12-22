#!/usr/bin/env bash
# Regenerate the G7 integrity manifests deterministically.
# Run from the package root: bash model/freeze.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

CORE=(
  README.md
  witnesses/G7-WITNESS-MATRIX.json
  results/G7-RESULTS.json
  results/INDEPENDENT-CROSS-CHECK.json
  model/g7_model.py
  model/independent_check.py
  model/freeze.sh
  baseline/fer-execution-contract-v0.2.3.3.11.md
)
# Human-readable copies exist only in the working package, not in audits/g7/.
for opt in report/G7-REPORT.md report/G7-TRACEABILITY.md context/G6-OWNER-DECISION-RECORD.md; do
  [[ -f "$opt" ]] && CORE+=("$opt")
done

: > SHA256SUMS
for f in "${CORE[@]}"; do
  printf '%s  ./%s\n' "$(sha256sum "$f" | cut -d' ' -f1)" "$f" >> SHA256SUMS
done

# Package manifest: every file except the two manifests themselves, paths
# relative to /home/zaebee/audits so it verifies from there.
cd "$(dirname "$ROOT")"
find "$(basename "$ROOT")" -type f \
  ! -name PACKAGE-SHA256SUMS ! -name PACKAGE-MANIFEST.json \
  | LC_ALL=C sort \
  | xargs sha256sum > "$ROOT/PACKAGE-SHA256SUMS"

cd "$ROOT"
python3 - "$ROOT" <<'PY'
import hashlib, json, os, sys
root = sys.argv[1]

def h(p):
    with open(p, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()

manifest = {
    "schema": "agent-federation/fer-poc/G7-package-manifest/1",
    "status": "FER: DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED; implementation authorization: NONE",
    "task": "https://github.com/agent-federation/fer-poc/issues/22",
    "baseline": {
        "repository": "agent-federation/fer-poc",
        "commit": "c10f0fecdd56429ae84ae3a724f8871326f4a00f",
        "contract": "docs/fer-execution-contract-v0.2.3.3.11.md",
        "contract_version": "v0.2.3.3.11",
        "contract_lines_wc_l": 2876,
        "contract_sha256": "97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6",
    },
    "final_bounded_verdict": "UNNECESSARY under D7-A2 owner semantics and full inventory; literal pinned text in isolation has one valid counterexample (W1-O01)",
    "layers": {
        "L1_step7_literal": "UNDEFINED at W1-O01 only",
        "L2_owner_d7a2": "PASS at W1-O01; 0 undefined states",
        "L3_s110": "FAIL/INCOMPLETE for non-admitted; NOT_DEFINED for admitted",
        "L4_serialization": "no undefined member in ExecutionVerdict; invalid inventories rejected",
    },
    "counts": {
        "enumerated_states": 15873,
        "literal_undefined_states": 1,
        "d7a2_undefined_states": 0,
        "step7_vs_s110_disagreements_non_admitted": 0,
    },
    "manifests": {
        "SHA256SUMS": h(os.path.join(root, "SHA256SUMS")),
        "PACKAGE-SHA256SUMS": h(os.path.join(root, "PACKAGE-SHA256SUMS")),
    },
}
with open(os.path.join(root, "PACKAGE-MANIFEST.json"), "w") as fh:
    json.dump(manifest, fh, indent=2)
    fh.write("\n")
PY

echo "wrote SHA256SUMS, PACKAGE-SHA256SUMS, PACKAGE-MANIFEST.json"
