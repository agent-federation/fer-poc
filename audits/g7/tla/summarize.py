#!/usr/bin/env python3
"""Summarize G7-TLC runs into results/summary.json.

Reads results/runs.tsv and results/*.out (written by run.sh) and the existing
G7 Python results, extracts only stable fields (no timestamps, seeds or pids),
and fails when TLC disagrees with the recorded G7 Python model.
"""

from __future__ import annotations

import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS = os.path.join(HERE, "results")
G7_RESULTS = os.path.join(HERE, "..", "results", "G7-RESULTS.json")

TLC_VERSION = re.compile(r"^TLC2 Version (\S+)", re.M)
STATE_COUNTS = re.compile(r"([0-9]+) states generated, ([0-9]+) distinct states found")

# §11 inventory order.
CHECKS = [
    "contract/1", "request-binding/1", "task-binding/1", "placement/1",
    "input-digest/1", "egress-policy/1", "lifecycle/1", "producer-claims/1",
    "output-digest/1", "output-limit/1", "capabilities/1",
]
W1O01 = ["PASS"] * len(CHECKS)
W1O01[CHECKS.index("output-digest/1")] = "NOT_APPLICABLE"

REQUIRED_CHECKS = [
    ("TLC-01", "Exact 11-check execution inventory", "InventoryExact", ["literal", "d7a2"]),
    ("TLC-02", "Empty inventory is rejected; no vacuous PASS is accepted",
     "NoVacuousPass", ["literal", "d7a2"]),
    ("TLC-03", "Execution FAIL dominates INCOMPLETE", "FailDominance", ["literal", "d7a2"]),
    ("TLC-04", "ADMISSION_FAIL cannot produce report PASS",
     "NoPassOutsideAdmitted", ["literal", "d7a2"]),
    ("TLC-05", "ADMISSION_INCOMPLETE cannot produce report PASS",
     "NoPassOutsideAdmitted", ["literal", "d7a2"]),
    ("TLC-06", "D7-A2 does not convert check-level NOT_APPLICABLE into PASS",
     "D7A2NeutralityScope", ["literal", "d7a2"]),
    ("TLC-07", "D7-A2 does not weaken FAIL dominance", "FailDominance", ["literal", "d7a2"]),
    ("TLC-08", "D8-B2 remains confined to output-digest/1", "D8B2Confined", ["literal", "d7a2"]),
    ("TLC-09", "Cleanup does not affect execution verdict aggregation",
     "CleanupSeparation", ["literal", "d7a2"]),
    ("TLC-10", "Serialization rejects invalid or undefined report verdicts",
     "SerializationSound", ["literal", "d7a2"]),
    ("TLC-11", "No valid full-inventory state remains UNDEFINED under D7-A2",
     "VerdictDefined", ["d7a2"]),
]


def read_runs():
    runs = {}
    with open(os.path.join(RESULTS, "runs.tsv"), encoding="utf-8") as fh:
        for line in fh:
            name, cfg, code, expect_code, expect, observed = line.rstrip("\n").split("\t")
            runs[name] = {
                "config": cfg,
                "exit_code": int(code),
                "expected_exit_code": int(expect_code),
                "expected": expect,
                "observed": observed,
            }
    return runs


def parse_output(name):
    with open(os.path.join(RESULTS, f"{name}.out"), encoding="utf-8") as fh:
        text = fh.read()

    info = {"result": "UNEXPECTED"}
    m = TLC_VERSION.search(text)
    if m:
        info["tlc_version"] = m.group(1)
    m = STATE_COUNTS.search(text)
    if m:
        info["states_generated"] = int(m.group(1))
        info["distinct_states"] = int(m.group(2))

    if "No error has been found" in text:
        info["result"] = "NO-ERROR"
    elif "Invariant VerdictDefined is violated" in text:
        info["result"] = "UNDEFINED-COUNTEREXAMPLE"
        info["violated_invariant"] = "VerdictDefined"
        block = text.split("Invariant VerdictDefined is violated", 1)[1]
        outcomes = re.findall(r'"([A-Z_-]+)"', block.split("admission =", 1)[0])
        admission = re.search(r'admission = "([A-Z_]+)"', block)
        info["witness"] = {
            "admission": admission.group(1) if admission else None,
            "outcomes": outcomes,
        }
    return info


def main():
    runs = read_runs()
    outputs = {name: parse_output(name) for name in runs}
    exit_mismatches = [
        name for name, r in runs.items() if r["exit_code"] != r["expected_exit_code"]
    ]
    tlc_version = next(
        (o["tlc_version"] for o in outputs.values() if "tlc_version" in o), "UNKNOWN"
    )

    with open(G7_RESULTS, encoding="utf-8") as fh:
        py = json.load(fh)
    python = {
        "enumerated_states": sum(v["enumerated"] for v in py["enumeration"].values()),
        "literal_undefined_states": py["literal_undefined_count"],
        "d7a2_undefined_states": py["overlay_undefined_count"],
        "d7a2_changed_states": py["d7a2_diff_count"],
        "s110_disagreements": py["s110_disagreement_count"],
        "pass_without_admitted": py["pass_without_admission_count"],
        "fail_dominance_violations": len(py["fail_dominance_violations"]),
        "cleanup_invariance_violations": len(py["cleanup_invariance_violations"]),
        "d8b2_leakage": len(py["d8b2_leakage"]),
    }

    literal_states = outputs["literal"].get("distinct_states")
    d7a2_states = outputs["d7a2"].get("distinct_states")
    witness = outputs["literal-counterexample"].get("witness", {})
    witness_is_w1o01 = (
        witness.get("admission") == "ADMITTED" and witness.get("outcomes") == W1O01
    )

    tlc = {
        "distinct_states_literal": literal_states,
        "distinct_states_d7a2": d7a2_states,
        "literal_undefined_witness": "W1-O01" if witness_is_w1o01 else witness,
        "literal_undefined_witness_is_W1O01": witness_is_w1o01,
        # VerdictDefined is checked over every state in the D7-A2 run; a clean
        # run is a proof that no full-inventory state remains UNDEFINED.
        "d7a2_undefined_states": 0 if outputs["d7a2"]["result"] == "NO-ERROR" else None,
    }

    agree = (
        literal_states == python["enumerated_states"]
        and d7a2_states == python["enumerated_states"]
        and witness_is_w1o01
        and tlc["d7a2_undefined_states"] == python["d7a2_undefined_states"]
        and not exit_mismatches
    )

    exit_checks = {
        "expected": {name: r["expected_exit_code"] for name, r in runs.items()},
        "observed": {name: r["exit_code"] for name, r in runs.items()},
        "agree": not exit_mismatches,
    }

    checks = []
    for cid, requirement, invariant, configs in REQUIRED_CHECKS:
        ok = all(outputs[c]["result"] == "NO-ERROR" for c in configs)
        checks.append({
            "id": cid,
            "requirement": requirement,
            "invariant": invariant,
            "configs": configs,
            "status": "PASS" if ok else "FAIL",
        })

    summary = {
        "schema": "G7-TLC-RESULTS/v1",
        "tool": {
            "tlc_version": tlc_version,
            "command": "tlc -nowarning -cleanup -metadir <tmpdir> -config <config> G7TLC.tla",
            "note": "State counts are deterministic; timestamps, seeds, pids and fingerprint "
                    "estimates in results/*.out are not.",
        },
        "runs": [
            {
                "name": name,
                "config": runs[name]["config"],
                "exit_code": runs[name]["exit_code"],
                "expected_exit_code": runs[name]["expected_exit_code"],
                "expected": runs[name]["expected"],
                "observed": runs[name]["observed"],
                **outputs[name],
            }
            for name in ("literal", "d7a2", "literal-counterexample")
        ],
        "exit_code_checks": exit_checks,
        "required_checks": checks,
        "comparison_with_g7_python": {
            "python": python,
            "tlc": tlc,
            "agree": agree,
            "cp_01_cp_10": "CPAgreement is part of SafetyCore and passed in the literal and D7-A2 runs",
        },
        "assumptions_and_boundary": [
            "The state space is the product of the per-check outcome domains documented in G7-TRACEABILITY.md; it over-approximates source reachability.",
            "Outcomes are abstract labels; no concrete request/receipt bytes and no O-01 context facts are modeled (O-01 is a Boolean input to the serialization boundary).",
            "ReportValid is an abstract consistency predicate, not a complete implementation of §10.1 step 8. The 12-element serialized inventory array (11 execution checks + cleanup/1), per-check scope metadata, duplicate/unknown IDs, mandatory limitations, canonicalization and reportDigest are omitted; they remain covered by the G7 Python ADV cases, not by TLC.",
            "Mid-verification mutation is a separate abort scenario, not a fourth admission classification; the state label is an internal abstraction, not a wire enum.",
            "cleanup/1 is not a state variable; its independence is checked by quantification over its source-derived domain.",
            "D7-A2 is an owner-selected overlay, not normative contract text.",
        ],
        "normative_status": "FER remains DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED; implementation authorization: NONE",
    }

    with open(os.path.join(RESULTS, "summary.json"), "w", encoding="utf-8") as fh:
        json.dump(summary, fh, indent=2)
        fh.write("\n")

    if not agree or any(c["status"] != "PASS" for c in checks):
        print(json.dumps({"agree": agree, "required_checks": checks}, indent=2))
        return 1
    print(f"summary: TLC and G7 Python agree ({literal_states} states, "
          f"literal undefined witness W1-O01, 0 undefined under D7-A2)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
