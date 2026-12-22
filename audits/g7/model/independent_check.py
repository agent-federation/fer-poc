#!/usr/bin/env python3
"""Independent cross-check for G7.

Deliberately does NOT import g7_model: the inventory, the per-admission outcome
domains and the aggregation rules are re-declared here from the pinned source
clauses, and step 7 is encoded as a count-based decision table instead of the
branch-by-branch formulation used by g7_model.

Purpose: catch transcription/implementation errors in the primary model.  A
matching result is model-internal consistency, not independent evidence about
FER beyond what both encodings read from the same source.

Run from the G7 package root:  python3 model/independent_check.py
"""

import itertools
import json
import os

CHECKS = [
    "contract/1", "request-binding/1", "task-binding/1", "placement/1",
    "input-digest/1", "egress-policy/1", "lifecycle/1", "producer-claims/1",
    "output-digest/1", "output-limit/1", "capabilities/1",
]
CLEANUP = "cleanup/1"

# Independently declared outcome domains (see the source clauses in
# G7-TRACEABILITY.md).  MUTATION is handled separately: all FAIL.
DOMAINS = {
    "ADMITTED": {
        **{c: ("PASS", "FAIL") for c in CHECKS[:8]},
        "output-digest/1": ("PASS", "FAIL", "INCOMPLETE", "NOT_EVALUATED", "NOT_APPLICABLE"),
        "output-limit/1": ("PASS", "FAIL", "INCOMPLETE"),
        "capabilities/1": ("PASS", "FAIL", "INCOMPLETE"),
        CLEANUP: ("PASS", "INCOMPLETE", "FAIL"),
    },
    "ADMISSION_INCOMPLETE": {
        **{c: ("PASS", "FAIL") for c in CHECKS[:8]},
        "output-digest/1": ("FAIL", "INCOMPLETE", "NOT_APPLICABLE"),
        "output-limit/1": ("FAIL", "INCOMPLETE"),
        "capabilities/1": ("FAIL", "INCOMPLETE"),
        CLEANUP: ("INCOMPLETE", "FAIL"),
    },
    "ADMISSION_FAIL": {
        **{c: ("PASS", "FAIL") for c in CHECKS[:8]},
        "output-digest/1": ("PASS", "FAIL", "INCOMPLETE", "NOT_EVALUATED", "NOT_APPLICABLE"),
        "output-limit/1": ("FAIL",),
        "capabilities/1": ("FAIL",),
        CLEANUP: ("FAIL",),
    },
    "MUTATION": {**{c: ("FAIL",) for c in CHECKS}, CLEANUP: ("FAIL",)},
}


def step7_counts(outcomes, admitted):
    """Count-based step-7 table (a different formulation from g7_model)."""
    n = len(outcomes)
    n_fail = sum(o == "FAIL" for o in outcomes)
    n_inc = sum(o in ("INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED") for o in outcomes)
    n_pass = sum(o == "PASS" for o in outcomes)
    n_na = sum(o == "NOT_APPLICABLE" for o in outcomes)
    if n_fail:
        return "FAIL"
    if n_inc:
        return "INCOMPLETE"
    if admitted and n_na == 0 and n_pass == n and n > 0:
        return "PASS"
    return "UNDEFINED"


def step7_d7a2_counts(outcomes, admitted, na_check=None):
    """Count-based D7-A2 table: N/A neutral only in the all-checks-PASS condition."""
    n = len(outcomes)
    n_fail = sum(o == "FAIL" for o in outcomes)
    n_inc = sum(o in ("INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED") for o in outcomes)
    n_pass = sum(o == "PASS" for o in outcomes)
    n_na = sum(o == "NOT_APPLICABLE" for o in outcomes)
    if n_fail:
        return "FAIL"
    if n_inc:
        return "INCOMPLETE"
    if admitted and n_pass == n - n_na and (n_na == 0 or na_check == "output-digest/1"):
        return "PASS"
    return "UNDEFINED"


def s110_counts(outcomes, admission):
    if admission == "ADMITTED":
        return "NOT_DEFINED"
    if admission == "ADMISSION_INCOMPLETE":
        return "FAIL" if any(o == "FAIL" for o in outcomes) else "INCOMPLETE"
    return "FAIL"


def main():
    mismatches = []
    total = 0
    undefined_literal = []
    undefined_d7a2 = []

    for admission, dom in DOMAINS.items():
        for combo in itertools.product(*(dom[c] for c in CHECKS)):
            total += 1
            checks = dict(zip(CHECKS, combo))
            outcomes = list(combo)
            admitted = admission == "ADMITTED"
            na_check = next((c for c in CHECKS if checks[c] == "NOT_APPLICABLE"), None)

            lit = step7_counts(outcomes, admitted)
            own = step7_d7a2_counts(outcomes, admitted, na_check)
            rep = s110_counts(outcomes, admission)

            if lit == "UNDEFINED":
                undefined_literal.append({"admission": admission, "checks": checks})
            if own == "UNDEFINED":
                undefined_d7a2.append({"admission": admission, "checks": checks})
            if rep != "NOT_DEFINED" and lit != rep:
                mismatches.append({"kind": "step7_vs_s110", "admission": admission, "checks": checks, "step7": lit, "s110": rep})

    result = {
        "schema": "G7-INDEPENDENT-CROSS-CHECK/v1",
        "method": "count-based step-7 table over independently re-declared inventory and domains; no import from g7_model",
        "states": total,
        "literal_undefined_count": len(undefined_literal),
        "literal_undefined_states": undefined_literal,
        "d7a2_undefined_count": len(undefined_d7a2),
        "d7a2_undefined_states": undefined_d7a2,
        "step7_vs_s110_mismatches": mismatches,
        "note": "Model-internal cross-check only; it does not add source evidence.",
    }
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "results", "INDEPENDENT-CROSS-CHECK.json"), "w") as fh:
        json.dump(result, fh, indent=2)
        fh.write("\n")
    print(json.dumps({k: v for k, v in result.items() if k not in ("literal_undefined_states", "d7a2_undefined_states")}, indent=2))


if __name__ == "__main__":
    main()
