#!/usr/bin/env python3
"""Independent cross-check for G7 (G7-C2).

Deliberately does NOT import g7_model: the inventory, the per-admission outcome
domains, the aggregation rules and the serialization boundary are re-declared
here from the pinned source clauses.  Step 7 is encoded as a count-based
decision table instead of the branch-by-branch formulation used by g7_model,
and the report validator is written as a separate predicate.

Two cross-checks:
  1. aggregation over the full 15,873-state domain;
  2. serialization validity for every verdict candidate of every witness in
     witnesses/G7-WITNESS-MATRIX.json (inputs only; recorded results are used
     only for the final comparison, never as premises).

Purpose: catch transcription/implementation errors in the primary model.  A
matching result is model-internal consistency, not independent evidence about
FER beyond what both encodings read from the same source.

Run from the package root:  python3 model/independent_check.py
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
FULL = CHECKS + [CLEANUP]
EXPECTED_SCOPE = {**{c: "execution" for c in CHECKS}, CLEANUP: "cleanup"}
UNKNOWN = "UNKNOWN"

# Independently declared outcome domains (see G7-TRACEABILITY.md).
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


def aggregate(checks, admission, semantics):
    outcomes = [checks[c] for c in CHECKS if c in checks]
    if semantics == "literal":
        return step7_counts(outcomes, admission == "ADMITTED")
    na = next((c for c in CHECKS if checks.get(c) == "NOT_APPLICABLE"), None)
    return step7_d7a2_counts(outcomes, admission == "ADMITTED", na)


# --- independent serialization boundary -------------------------------------
# Re-declared from the pinned clauses; does not reuse g7_model's helpers.

EXEC_OUTCOMES = {"PASS", "FAIL", "INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED", "NOT_APPLICABLE"}
CLEANUP_OUTCOMES = {"PASS", "INCOMPLETE", "FAIL"}
ADMISSIONS = {"ADMITTED", "ADMISSION_INCOMPLETE", "ADMISSION_FAIL", "MUTATION"}
VERDICTS = {"PASS", "FAIL", "INCOMPLETE"}
CLEANUP_VERDICTS = {"confirmed", "unknown", "failed"}
PROVENANCE = {
    "expected_output_paths": "request",
    "expected_output_schema": "request",
    "receipt_outputs": "receipt",
    "artifacts": "verification-input",
}


def wire_problem(entries):
    """Validate the serialized check array; duplicates are checked on the array."""
    if not isinstance(entries, list):
        return "checks is not an array"
    ids = []
    for e in entries:
        if not isinstance(e, dict):
            return "non-object check entry"
        cid = e.get("id")
        if cid not in EXPECTED_SCOPE:
            return f"unknown or missing check id: {cid!r}"
        ids.append(cid)
        if e.get("scope") != EXPECTED_SCOPE[cid]:
            return f"scope mismatch: {cid}"
        if cid == CLEANUP:
            if e.get("outcome") not in CLEANUP_OUTCOMES:
                return "cleanup outcome outside the v0.2 domain"
        elif e.get("outcome") not in EXEC_OUTCOMES:
            return f"outcome outside the enum: {cid}"
    if len(ids) != len(set(ids)):
        return "duplicate check id"
    if set(ids) != set(FULL):
        return "inventory is not exactly the required set"
    return None


def keyed(entries):
    out = {}
    for e in entries:
        out.setdefault(e["id"], e["outcome"])
    cleanup = out.pop(CLEANUP, None)
    return out, cleanup


def o01_holds(ctx):
    """Independent O-01 predicate over trusted source context."""
    if not ctx:
        return False
    for key, provenance in PROVENANCE.items():
        rec = ctx.get(key)
        if not isinstance(rec, dict):
            return False
        if rec.get("source") != provenance:
            return False
        if rec.get("status") != "ESTABLISHED":
            return False
        value = rec.get("value")
        if key == "expected_output_schema":
            if value is not None:
                return False
        elif key == "artifacts":
            if value not in (None, []):
                return False
        elif value:
            return False
    return True


def na_problem(checks, cleanup, ctx):
    for c, o in checks.items():
        if o == "NOT_APPLICABLE" and c != "output-digest/1":
            return f"N/A on {c}"
    if cleanup == "NOT_APPLICABLE":
        return "N/A on cleanup"
    if checks.get("output-digest/1") == "NOT_APPLICABLE" and not o01_holds(ctx):
        return "N/A without O-01 from trusted context"
    return None


def cleanup_map(outcome):
    return {"PASS": "confirmed", "INCOMPLETE": "unknown", "FAIL": "failed"}.get(outcome)


def report_ok(entries, ctx, admission, verdict, cleanup_verdict, semantics):
    if wire_problem(entries):
        return False
    checks, cleanup = keyed(entries)
    if admission not in ADMISSIONS:
        return False
    if na_problem(checks, cleanup, ctx):
        return False
    if cleanup_verdict not in CLEANUP_VERDICTS:
        return False
    if cleanup_verdict != cleanup_map(cleanup):
        return False
    if verdict not in VERDICTS:
        return False
    expected = aggregate(checks, admission, semantics)
    if expected == "UNDEFINED" or verdict != expected:
        return False
    if admission != "ADMITTED" and verdict == "PASS":
        return False
    if admission != "ADMITTED" and cleanup_verdict == "confirmed":
        return False
    return True


def main():
    agg_mismatches = []
    undefined_literal = 0
    undefined_d7a2 = 0

    for admission, dom in DOMAINS.items():
        for combo in itertools.product(*(dom[c] for c in CHECKS)):
            checks = dict(zip(CHECKS, combo))
            outcomes = list(combo)
            admitted = admission == "ADMITTED"
            na_check = next((c for c in CHECKS if checks[c] == "NOT_APPLICABLE"), None)
            lit = step7_counts(outcomes, admitted)
            own = step7_d7a2_counts(outcomes, admitted, na_check)
            rep = s110_counts(outcomes, admission)
            undefined_literal += lit == "UNDEFINED"
            undefined_d7a2 += own == "UNDEFINED"
            if rep != "NOT_DEFINED" and lit != rep:
                agg_mismatches.append({"admission": admission, "checks": checks, "step7": lit, "s110": rep})

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "witnesses", "G7-WITNESS-MATRIX.json")) as fh:
        matrix = json.load(fh)

    report_mismatches = []
    for w in matrix["witnesses"]:
        entries = w["serialization_inputs"]["checks_wire"]
        ctx = w["serialization_inputs"]["trusted_source_context"]
        admission = w["admission"]
        for sem, key in (("literal", "literal_candidates"), ("owner", "owner_d7a2_candidates")):
            for verdict, rec in w["serialization"][key].items():
                mine = report_ok(entries, ctx, admission, verdict, w["serialization"]["cleanupVerdict"], sem)
                if mine != rec["valid"]:
                    report_mismatches.append(
                        {"witness": w["id"], "semantics": sem, "verdict": verdict, "mine": mine, "recorded": rec["valid"]}
                    )
        cf = w.get("counterfactual_outcome_vector")
        if cf:
            for sem, key in (("literal", "serializable_verdicts_literal"), ("owner", "serializable_verdicts_owner_d7a2")):
                for verdict in ("PASS", "INCOMPLETE", "FAIL"):
                    mine = report_ok(cf["checks_wire"], cf["trusted_source_context"], admission, verdict,
                                     cf["cleanupVerdict"], sem)
                    if mine != (verdict in cf[key]):
                        report_mismatches.append(
                            {"witness": w["id"], "vector": "counterfactual", "semantics": sem,
                             "verdict": verdict, "mine": mine, "recorded": verdict in cf[key]}
                        )

    result = {
        "schema": "G7-INDEPENDENT-CROSS-CHECK/v2",
        "method": "count-based step-7 table and separate report-validation predicate over independently re-declared inventory, domains and boundary rules; no import from g7_model",
        "aggregation_states": sum(len(list(itertools.product(*(d[c] for c in CHECKS)))) for d in DOMAINS.values()),
        "aggregation_mismatches": agg_mismatches,
        "literal_undefined_states": undefined_literal,
        "d7a2_undefined_states": undefined_d7a2,
        "witnesses_checked": len(matrix["witnesses"]),
        "report_mismatches": report_mismatches,
        "note": "Model-internal cross-check only; it does not add source evidence.",
    }
    with open(os.path.join(root, "results", "INDEPENDENT-CROSS-CHECK.json"), "w") as fh:
        json.dump(result, fh, indent=2)
        fh.write("\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
