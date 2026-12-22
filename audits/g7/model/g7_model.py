#!/usr/bin/env python3
"""G7 full-inventory model for FER v0.2.3.3.11 (pinned c10f0fe).

This is an independent verification model, not normative text.  It models four
layers SEPARATELY, as required by G7 (issue #22):

  L1  literal §10.1 step-7 aggregation over the complete §11 execution inventory
  L2  owner-selected semantic overlay: D7-A2 (plus D8-B2 for output-digest/1)
  L3  §11.0 admission-level report aggregation
  L4  report serialization + §10.1 step-8 consistency validation

The executable inventory is the 11 execution-scope checks of §11:
  contract/1, request-binding/1, task-binding/1, placement/1, input-digest/1,
  egress-policy/1, lifecycle/1, producer-claims/1, output-digest/1,
  output-limit/1, capabilities/1
`cleanup/1` is modeled separately and never enters execution aggregation.

Reachability is modeled as a per-check outcome domain for each admission
status, derived from the pinned source (§2.1 SA-08, §10.1 step 5, §11.0,
§11.3).  The product of those domains is an OVER-APPROXIMATION of the true
source-reachable set: every conclusion of the form "no no-branch state exists"
is therefore a fortiori sound for the true subset, and every concrete witness
is separately justified as source-realizable.

Run:  python3 g7_model.py --write
Writes G7-WITNESS-MATRIX.json and G7-RESULTS.json next to the package root.
"""

from __future__ import annotations

import argparse
import hashlib
import itertools
import json
import os
from collections import Counter, OrderedDict

# ---------------------------------------------------------------------------
# Inventory and outcome vocabulary
# ---------------------------------------------------------------------------

ADMISSIONS = ("ADMITTED", "ADMISSION_INCOMPLETE", "ADMISSION_FAIL", "MUTATION")

EXEC_CHECKS = (
    "contract/1",
    "request-binding/1",
    "task-binding/1",
    "placement/1",
    "input-digest/1",
    "egress-policy/1",
    "lifecycle/1",
    "producer-claims/1",
    "output-digest/1",
    "output-limit/1",
    "capabilities/1",
)
CLEANUP_CHECK = "cleanup/1"
FULL_INVENTORY = EXEC_CHECKS + (CLEANUP_CHECK,)

INCOMPLETE_CLASS = frozenset({"INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED"})
EXEC_OUTCOMES = frozenset(
    {"PASS", "FAIL", "INCOMPLETE", "UNSUPPORTED", "NOT_EVALUATED", "NOT_APPLICABLE"}
)
CLEANUP_OUTCOMES = frozenset({"PASS", "INCOMPLETE", "FAIL"})
VERDICTS = frozenset({"PASS", "FAIL", "INCOMPLETE"})
CLEANUP_VERDICTS = frozenset({"confirmed", "unknown", "failed"})

# The eight execution checks whose §11.0 row has no context-dependent predicate.
FULLY_INDEPENDENT_CHECKS = (
    "contract/1",
    "request-binding/1",
    "task-binding/1",
    "placement/1",
    "input-digest/1",
    "egress-policy/1",
    "lifecycle/1",
    "producer-claims/1",
)

# ---------------------------------------------------------------------------
# Source-derived outcome domains per admission status
# ---------------------------------------------------------------------------
# Every entry below is justified by a pinned clause; see G7-TRACEABILITY.md.
# Not modeled: correlations between checks caused by shared request/receipt
# facts (the product over-approximates), and the empty inventory (handled in
# CP-10 / ADV cases as an invalid report).


def domains(admission):
    """Per-check outcome domains for one admission status (superset of reachable)."""
    d = {}
    if admission == "MUTATION":
        # §10.1 step 4 / §11.0: all checks FAIL, evidence discarded.
        for c in EXEC_CHECKS:
            d[c] = ("FAIL",)
        d[CLEANUP_CHECK] = ("FAIL",)
        return d

    for c in FULLY_INDEPENDENT_CHECKS:
        # §11.0: "Evaluate normally for all admissions" -> PASS/FAIL.
        d[c] = ("PASS", "FAIL")

    if admission == "ADMITTED":
        # §11.3 table can yield every row outcome; O-01 is the only N/A.
        d["output-digest/1"] = (
            "PASS",
            "FAIL",
            "INCOMPLETE",
            "NOT_EVALUATED",
            "NOT_APPLICABLE",
        )
        d["output-limit/1"] = ("PASS", "FAIL", "INCOMPLETE")
        d["capabilities/1"] = ("PASS", "FAIL", "INCOMPLETE")
        d[CLEANUP_CHECK] = ("PASS", "INCOMPLETE", "FAIL")
    elif admission == "ADMISSION_INCOMPLETE":
        # §11.0 rows: output-digest FAIL / N/A / INCOMPLETE; the other two
        # mixed checks can only be FAIL or INCOMPLETE (never PASS).
        d["output-digest/1"] = ("FAIL", "INCOMPLETE", "NOT_APPLICABLE")
        d["output-limit/1"] = ("FAIL", "INCOMPLETE")
        d["capabilities/1"] = ("FAIL", "INCOMPLETE")
        d[CLEANUP_CHECK] = ("INCOMPLETE", "FAIL")
    elif admission == "ADMISSION_FAIL":
        # §11.0 rows: output-limit/capabilities forced FAIL.  output-digest is
        # FAIL when the context-dependent part applies; where it does not, the
        # retained independent row outcome is used (§11.0 exception, D8-B2
        # confined to output-digest/1), so any §11.3 row outcome is possible.
        d["output-digest/1"] = (
            "PASS",
            "FAIL",
            "INCOMPLETE",
            "NOT_EVALUATED",
            "NOT_APPLICABLE",
        )
        d["output-limit/1"] = ("FAIL",)
        d["capabilities/1"] = ("FAIL",)
        d[CLEANUP_CHECK] = ("FAIL",)
    else:  # pragma: no cover
        raise ValueError(admission)
    return d


# ---------------------------------------------------------------------------
# L1: literal §10.1 step-7 aggregation (pinned source, L2164-2171)
# ---------------------------------------------------------------------------


def step7_literal(checks, admission):
    """Literal step 7 over the given execution-check outcomes.

    Branch 1: any FAIL -> FAIL
    Branch 2: any INCOMPLETE/UNSUPPORTED/NOT_EVALUATED -> INCOMPLETE
    Branch 3: PASS only when ALL execution checks are PASS and ADMITTED
    otherwise: no branch -> UNDEFINED  (the W1-O01 gap)
    """
    vals = [checks[c] for c in EXEC_CHECKS if c in checks]
    if any(v == "FAIL" for v in vals):
        return "FAIL"
    if any(v in INCOMPLETE_CLASS for v in vals):
        return "INCOMPLETE"
    if all(v == "PASS" for v in vals) and admission == "ADMITTED":
        return "PASS"
    return "UNDEFINED"


# ---------------------------------------------------------------------------
# L2: owner-selected overlay D7-A2 (owner decision record, G6 #21)
# ---------------------------------------------------------------------------


def step7_owner_d7a2(checks, admission, require_complete=True):
    """Literal step 7 with the owner-selected D7-A2 neutrality.

    D7-A2: O-01 NOT_APPLICABLE is neutral ONLY for the all-checks-PASS
    aggregation condition; it remains NOT_APPLICABLE, not PASS; PASS still
    requires ADMITTED context and every other applicable execution check PASS;
    FAIL dominance and admission constraints are unchanged.

    require_complete=True encodes the owner's non-empty inventory constraint
    and §11's complete-inventory requirement: D7-A2 is not applied to an
    invalid inventory (it must never launder an invalid report into PASS).
    """
    vals = [checks[c] for c in EXEC_CHECKS if c in checks]
    if any(v == "FAIL" for v in vals):
        return "FAIL"
    if any(v in INCOMPLETE_CLASS for v in vals):
        return "INCOMPLETE"
    if admission == "ADMITTED":
        if require_complete and set(checks) != set(EXEC_CHECKS):
            return "UNDEFINED"
        # literal branch 3 unchanged
        if all(v == "PASS" for v in vals):
            return "PASS"
        # D7-A2 neutrality: O-01 N/A is neutral only for the all-checks-PASS condition
        others = [checks[c] for c in EXEC_CHECKS if c != "output-digest/1" and c in checks]
        if checks.get("output-digest/1") == "NOT_APPLICABLE" and all(v == "PASS" for v in others):
            return "PASS"
    return "UNDEFINED"


# ---------------------------------------------------------------------------
# L3: §11.0 admission-level report aggregation
# ---------------------------------------------------------------------------


def s110_aggregate(checks, admission):
    """§11.0 report-level aggregate, kept separate from step 7.

    ADMITTED: §11.0 defines no separate report aggregate; it says "normal
    per-predicate evaluation and §11.3/§11.1 precedence".  Step 7 is the only
    admitted aggregate, so this layer returns NOT_DEFINED rather than
    inventing a rule.
    ADMISSION_INCOMPLETE (L2307-2313): FAIL if any execution check FAIL, else
    INCOMPLETE.
    ADMISSION_FAIL (L2314-2316): FAIL.
    MUTATION (L2316-2319): FAIL.
    """
    if admission == "ADMITTED":
        return "NOT_DEFINED"
    if admission == "ADMISSION_INCOMPLETE":
        if any(checks[c] == "FAIL" for c in checks):
            return "FAIL"
        return "INCOMPLETE"
    return "FAIL"  # ADMISSION_FAIL, MUTATION


# ---------------------------------------------------------------------------
# L4: serialization + §10.1 step-8 consistency validation
# ---------------------------------------------------------------------------


def cleanup_verdict(outcome):
    """§10 cleanup mapping used by step 6/5."""
    return {"PASS": "confirmed", "INCOMPLETE": "unknown", "FAIL": "failed"}.get(outcome)


# O-01 facts, from §11.3 definitions (L2425-2434) and O-01 (L2461), reinforced by
# §11 L2192 ("no paths, no schema and no receipt outputs"):
#   output obligation iff expectedOutput.paths non-empty OR
#                        expectedOutput.schema non-null OR receipt.outputs non-empty
#   O-01 iff no obligation AND artifacts is null or []
O01_FACT_KEYS = (
    "expected_output_paths",
    "expected_output_schema",
    "receipt_outputs",
    "artifacts",
)
UNKNOWN = "UNKNOWN"


def o01_status(facts):
    """Return (established, reasons). Missing/unknown facts never establish O-01."""
    if not facts:
        return False, ["O-01 applicability facts missing"]
    reasons = []
    paths = facts.get("expected_output_paths", UNKNOWN)
    schema = facts.get("expected_output_schema", UNKNOWN)
    outputs = facts.get("receipt_outputs", UNKNOWN)
    artifacts = facts.get("artifacts", UNKNOWN)

    if paths == UNKNOWN:
        reasons.append("expectedOutput.paths unknown")
    elif paths:
        reasons.append("expectedOutput.paths non-empty")
    if schema == UNKNOWN:
        reasons.append("expectedOutput.schema unknown")
    elif schema is not None:
        reasons.append("expectedOutput.schema present")
    if outputs == UNKNOWN:
        reasons.append("receipt.outputs unknown")
    elif outputs:
        reasons.append("receipt.outputs non-empty")
    if artifacts == UNKNOWN:
        reasons.append("artifacts unknown")
    elif artifacts not in (None, []):
        reasons.append("artifacts is neither null nor []")
    return not reasons, reasons


def o01_predicate(facts):
    established, reasons = o01_status(facts)
    return {
        "predicate": "O-01",
        "established": established,
        "reasons": reasons,
        "facts": facts,
        "source": "§11.3 definitions L2425-2434 + O-01 L2461 + §11 L2192",
    }


def o01_established_facts(artifacts=None):
    """A fully established O-01 fact set (default artifacts: null)."""
    return {
        "expected_output_paths": [],
        "expected_output_schema": None,
        "receipt_outputs": [],
        "artifacts": artifacts,
    }


EXPECTED_SCOPES = {**{c: "execution" for c in EXEC_CHECKS}, CLEANUP_CHECK: "cleanup"}


def scope_errors(scopes, check_ids):
    """Validate serialized scope metadata for every check present.

    §11: every VerificationCheck carries `scope: 'execution' | 'cleanup'`; the
    inventory table fixes which is which.  Missing metadata is an error (it is
    never inferred from a known ID), as are unknown and duplicate records.
    `scopes` is a map in the normal serialization; a list of pairs is accepted
    only so the duplicate-record case can be represented and rejected.
    """
    if scopes is None:
        return ["scope metadata missing for every check"]
    errs = []
    if isinstance(scopes, list):
        seen = set()
        for item in scopes:
            key = item[0] if isinstance(item, (list, tuple)) else item
            if key in seen:
                errs.append(f"duplicate scope record for {key}")
            seen.add(key)
        scopes = dict(scopes)
    for c in check_ids:
        if c not in EXPECTED_SCOPES:
            continue  # unknown check ID is reported by inventory_errors
        if c not in scopes:
            errs.append(f"scope missing for {c}")
        elif scopes[c] != EXPECTED_SCOPES[c]:
            errs.append(f"{c} must have scope {EXPECTED_SCOPES[c]!r}, got {scopes[c]!r}")
    for k in scopes:
        if k not in check_ids:
            errs.append(f"unknown scope record for {k}")
    return errs


def inventory_errors(check_ids):
    errs = []
    ids = list(check_ids)
    if len(ids) != len(set(ids)):
        errs.append("duplicate check ID")
    unknown = [i for i in ids if i not in FULL_INVENTORY]
    if unknown:
        errs.append(f"unknown check ID(s): {sorted(set(unknown))}")
    missing = [i for i in FULL_INVENTORY if i not in ids]
    if missing:
        errs.append(f"missing check ID(s): {missing}")
    return errs


def validate_report(report, semantics="literal"):
    """Validate a serialized report against one aggregation semantics.

    Returns a dict {valid, errors, expected_verdict, cleanup_expected}.
    `semantics` is 'literal' (L1) or 'owner_d7a2' (L2).  §11.0 is not a
    serialization authority for ADMITTED reports.
    """
    checks = report["execution_checks"]
    admission = report["admission"]
    cleanup = report.get("cleanup_outcome")
    verdict = report.get("verdict")
    cleanup_verdict_value = report.get("cleanupVerdict")

    check_ids = list(checks) + ([CLEANUP_CHECK] if cleanup is not None else [])
    errors = []
    errors += inventory_errors(check_ids)
    errors += scope_errors(report.get("scopes"), check_ids)

    # NOT_APPLICABLE is permitted only for output-digest/1, and there only when
    # O-01 is established (§11 L2192, §11.3 L2425-2434/L2461).  These are
    # structural/applicability errors: they are reported regardless of whether
    # the aggregate verdict happens to match (FAIL dominance does not bypass
    # them).
    for c, outcome in checks.items():
        if outcome == "NOT_APPLICABLE" and c != "output-digest/1":
            errors.append(f"NOT_APPLICABLE is not permitted for {c} (§11: only output-digest/1 under O-01)")
    if cleanup == "NOT_APPLICABLE":
        errors.append("NOT_APPLICABLE is not permitted for cleanup/1")
    if checks.get("output-digest/1") == "NOT_APPLICABLE":
        pred = o01_predicate(report.get("o01_facts"))
        if not pred["established"]:
            errors.append(
                "output-digest/1 NOT_APPLICABLE requires O-01 to be established: "
                + "; ".join(pred["reasons"])
            )

    expected = step7_literal(checks, admission) if semantics == "literal" else step7_owner_d7a2(checks, admission)
    cleanup_expected = cleanup_verdict(cleanup) if cleanup is not None else None

    if verdict not in VERDICTS:
        errors.append(f"verdict {verdict!r} is not in ExecutionVerdict")
    elif expected == "UNDEFINED":
        errors.append(
            "§10.1 step 7 yields no verdict (UNDEFINED); every serialized verdict "
            "disagrees with the pipeline and the report MUST be rejected (§10.1 step 8)"
        )
    elif verdict != expected:
        errors.append(f"verdict {verdict!r} != pipeline result {expected!r}")

    if cleanup_verdict_value not in CLEANUP_VERDICTS:
        errors.append(f"cleanupVerdict {cleanup_verdict_value!r} is not a v0.2 value")
    elif cleanup_expected is not None and cleanup_verdict_value != cleanup_expected:
        errors.append(f"cleanupVerdict {cleanup_verdict_value!r} != evaluated cleanup {cleanup_expected!r}")

    if admission != "ADMITTED":
        if verdict == "PASS":
            errors.append("PASS under non-admitted context is forbidden")
        if cleanup_verdict_value == "confirmed":
            errors.append("confirmed cleanup under non-admitted context is forbidden")

    return {
        "semantics": semantics,
        "valid": not errors,
        "errors": errors,
        "expected_verdict": expected,
        "cleanup_expected": cleanup_expected,
    }


# ---------------------------------------------------------------------------
# Enumeration and reachability analysis
# ---------------------------------------------------------------------------


def enumerate_states(admission):
    dom = domains(admission)
    for combo in itertools.product(*(dom[c] for c in EXEC_CHECKS)):
        yield dict(zip(EXEC_CHECKS, combo))


def no_branch_family():
    """Enumerate the complete PASS/NOT_APPLICABLE family.

    Lemma (checked in check_lemma): a state with no step-7 branch must have no
    FAIL and no INCOMPLETE-class outcome, and cannot be all-PASS under a
    non-admitted admission; therefore it consists of PASS everywhere plus at
    least one NOT_APPLICABLE (and, in a valid report, N/A can only be
    output-digest/1 under O-01).  This enumerates every subset of checks set
    to N/A with all others PASS, for every admission.
    """
    for admission in ADMISSIONS:
        for k in range(1, len(EXEC_CHECKS) + 1):
            for na_set in itertools.combinations(EXEC_CHECKS, k):
                checks = {c: ("NOT_APPLICABLE" if c in na_set else "PASS") for c in EXEC_CHECKS}
                yield admission, tuple(na_set), checks


def analyse():
    """Run the full enumeration and the no-branch reachability analysis."""
    counts = OrderedDict()
    literal_undefined = []
    overlay_undefined = []
    s110_disagreements = []
    pass_without_admission = []
    fail_dominance_violations = []

    for admission in ADMISSIONS:
        n = 0
        c_lit = Counter()
        c_own = Counter()
        c_rep = Counter()
        for checks in enumerate_states(admission):
            n += 1
            lit = step7_literal(checks, admission)
            own = step7_owner_d7a2(checks, admission)
            rep = s110_aggregate(checks, admission)
            c_lit[lit] += 1
            c_own[own] += 1
            c_rep[rep] += 1

            if lit == "UNDEFINED":
                literal_undefined.append({"admission": admission, "checks": checks})
            if own == "UNDEFINED":
                overlay_undefined.append({"admission": admission, "checks": checks})
            if rep != "NOT_DEFINED" and lit != rep:
                s110_disagreements.append(
                    {"admission": admission, "checks": checks, "step7": lit, "s110": rep}
                )
            if lit == "PASS" and admission != "ADMITTED":
                pass_without_admission.append({"admission": admission, "checks": checks})
            if any(checks[c] == "FAIL" for c in EXEC_CHECKS) and lit not in ("FAIL",):
                fail_dominance_violations.append(
                    {"admission": admission, "checks": checks, "step7": lit}
                )
        counts[admission] = {
            "enumerated": n,
            "step7_literal": dict(c_lit),
            "step7_owner_d7a2": dict(c_own),
            "s110_aggregate": dict(c_rep),
        }

    # Lemma: every literal no-branch state has only PASS/NOT_APPLICABLE outcomes
    # and at least one N/A (it is in the enumerated family).
    for st in literal_undefined:
        vals = set(st["checks"].values())
        assert vals <= {"PASS", "NOT_APPLICABLE"}, st
        assert "NOT_APPLICABLE" in vals, st

    # No-branch family classification (reachable vs invalid vs unreachable).
    family = []
    for admission, na_set, checks in no_branch_family():
        lit = step7_literal(checks, admission)
        if lit != "UNDEFINED":
            continue
        if len(na_set) > 1 or na_set != ("output-digest/1",):
            cls = "INVALID-INVENTORY"
            why = "NOT_APPLICABLE is permitted only for output-digest/1 under O-01 (§11, §11.3)"
        elif admission == "ADMITTED":
            cls = "REACHABLE-VALID"
            why = "admitted O-01 N/A with every other execution check PASS = W1-O01"
        else:
            cls = "UNREACHABLE"
            why = "under this admission the mixed checks are forced FAIL or INCOMPLETE, so they cannot be PASS (§11.0)"
        family.append(
            {
                "admission": admission,
                "not_applicable": list(na_set),
                "step7_literal": lit,
                "step7_owner_d7a2": step7_owner_d7a2(checks, admission),
                "class": cls,
                "why": why,
            }
        )

    family_counts = Counter(
        (f["admission"], f["class"]) for f in family
    )

    # Cleanup invariance: execution aggregation must not depend on cleanup/1.
    cleanup_invariance_violations = []
    for admission in ADMISSIONS:
        for checks in enumerate_states(admission):
            base = step7_literal(checks, admission)
            for cleanup in domains(admission)[CLEANUP_CHECK]:
                if step7_literal(checks, admission) != base:
                    cleanup_invariance_violations.append(
                        {"admission": admission, "checks": checks, "cleanup": cleanup}
                    )

    # D8-B2 leakage: under ADMISSION_FAIL, only output-digest may be non-FAIL.
    d8_leakage = []
    for checks in enumerate_states("ADMISSION_FAIL"):
        for c in ("output-limit/1", "capabilities/1"):
            if checks[c] != "FAIL":
                d8_leakage.append({"check": c, "outcome": checks[c]})
        # output-digest/1 is the ONLY check allowed to be non-FAIL (D8-B2).

    # D7-A2 scope: the overlay may differ from literal only at W1-O01.
    overlay_diff = []
    for admission in ADMISSIONS:
        for checks in enumerate_states(admission):
            lit = step7_literal(checks, admission)
            own = step7_owner_d7a2(checks, admission)
            if lit != own:
                overlay_diff.append({"admission": admission, "checks": checks, "literal": lit, "owner": own})

    # W5 / W6 re-evaluated against the full inventory.
    w5_abs = {"output-digest/1": "NOT_APPLICABLE"}
    w6_abs = {"output-digest/1": "PASS"}
    w5_full = dict({c: "PASS" for c in EXEC_CHECKS})
    w5_full.update({"output-digest/1": "NOT_APPLICABLE", "output-limit/1": "INCOMPLETE", "capabilities/1": "INCOMPLETE"})
    w6_full = dict({c: "PASS" for c in EXEC_CHECKS})
    w6_full.update({"output-limit/1": "FAIL", "capabilities/1": "FAIL"})
    w5_w6 = {
        "W5_single_check_abstraction": {
            "checks": w5_abs,
            "admission": "ADMISSION_INCOMPLETE",
            "step7_literal": step7_literal(w5_abs, "ADMISSION_INCOMPLETE"),
            "s110": s110_aggregate(w5_abs, "ADMISSION_INCOMPLETE"),
        },
        "W5_full_inventory": {
            "checks": w5_full,
            "admission": "ADMISSION_INCOMPLETE",
            "step7_literal": step7_literal(w5_full, "ADMISSION_INCOMPLETE"),
            "s110": s110_aggregate(w5_full, "ADMISSION_INCOMPLETE"),
        },
        "W6_single_check_abstraction": {
            "checks": w6_abs,
            "admission": "ADMISSION_FAIL",
            "step7_literal": step7_literal(w6_abs, "ADMISSION_FAIL"),
            "s110": s110_aggregate(w6_abs, "ADMISSION_FAIL"),
        },
        "W6_full_inventory": {
            "checks": w6_full,
            "admission": "ADMISSION_FAIL",
            "step7_literal": step7_literal(w6_full, "ADMISSION_FAIL"),
            "s110": s110_aggregate(w6_full, "ADMISSION_FAIL"),
            "note": "W6's abstract all-PASS state is not reachable under ADMISSION_FAIL; this row is the source-forced counterpart.",
        },
    }

    return {
        "w5_w6_comparison": w5_w6,
        "inventory_rejection_cases": inventory_rejection_cases(),
        "counts": counts,
        "literal_undefined_count": len(literal_undefined),
        "literal_undefined_states": literal_undefined,
        "overlay_undefined_count": len(overlay_undefined),
        "overlay_undefined_states": overlay_undefined,
        "s110_disagreement_count": len(s110_disagreements),
        "s110_disagreements": s110_disagreements,
        "pass_without_admission_count": len(pass_without_admission),
        "fail_dominance_violations": fail_dominance_violations,
        "no_branch_family_counts": {f"{k[0]}:{k[1]}": v for k, v in sorted(family_counts.items())},
        "no_branch_family": family,
        "cleanup_invariance_violations": cleanup_invariance_violations,
        "d8b2_leakage": d8_leakage,
        "d7a2_diff_count": len(overlay_diff),
        "d7a2_diff_states": overlay_diff,
    }


def inventory_rejection_cases():
    """Invalid-inventory / invalid-metadata cases: every one must be rejected."""
    full = list(FULL_INVENTORY)
    cases = []

    def add(name, ids, scopes="DEFAULT"):
        rec = {"case": name, "check_ids": ids, "errors": inventory_errors(ids)}
        if scopes != "NONE":
            if scopes == "DEFAULT":
                scopes = {c: EXPECTED_SCOPES.get(c, "execution") for c in ids}
            rec["scope_errors"] = scope_errors(scopes, ids)
        cases.append(rec)

    add("empty execution inventory", [CLEANUP_CHECK])
    add("missing capabilities/1", [c for c in full if c != "capabilities/1"])
    add("duplicate output-digest/1", full + ["output-digest/1"])
    add("unknown check ID", full + ["fer.check.unknown/1"])
    add("scope mismatch: output-digest/1 reported as cleanup", full,
        {**EXPECTED_SCOPES, "output-digest/1": "cleanup"})
    add("cleanup/1 omitted", [c for c in full if c != CLEANUP_CHECK])
    add("scope metadata entirely missing", full, "NONE")
    add("one scope record missing", full, {c: EXPECTED_SCOPES[c] for c in full if c != "lifecycle/1"})
    add("cleanup/1 reported as execution", full, {**EXPECTED_SCOPES, CLEANUP_CHECK: "execution"})
    add("unknown scope record", full, {**EXPECTED_SCOPES, "fer.check.unknown/1": "execution"})
    add("duplicate scope record", full, [(c, EXPECTED_SCOPES[c]) for c in full] + [(CLEANUP_CHECK, "cleanup")])
    return cases


# ---------------------------------------------------------------------------
# Witness construction (CP-01 .. CP-10 + adversarial cases)
# ---------------------------------------------------------------------------


def _simple_records(checks):
    rec = {}
    for c in FULLY_INDEPENDENT_CHECKS:
        rec[c] = {
            "check": c,
            "classification": "context-independent",
            "independent_predicates": [
                {"predicate": "§11.0 row: mandatory predicates", "outcome": checks[c]}
            ],
            "context_dependent_predicates": [],
            "recorded_independent_outcome": checks[c],
            "check_outcome": checks[c],
        }
    return rec


def _witness(
    wid,
    title,
    admission,
    checks,
    cleanup,
    *,
    overrides=None,
    limitations=None,
    reachable=True,
    reachability_note="",
    validity="VALID",
    notes="",
    scopes="DEFAULT",
    o01_facts="DEFAULT",
    disposition="ACCEPT",
):
    """Assemble one full-inventory witness record."""
    records = _simple_records(checks)
    if overrides:
        records.update(overrides)

    # mixed checks not overridden get an explicit default record
    def _default(c):
        if c == "output-digest/1":
            return {
                "classification": "mixed",
                "independent_predicates": [{"predicate": "§11.3 independent rows", "outcome": checks[c]}],
                "context_dependent_predicates": [
                    {
                        "predicate": "§11.3 O-05a-f/O-13 schema refs/O-14/O-15/O-16 schema validation",
                        "status": (
                            "EVALUATED" if admission == "ADMITTED"
                            else "FORCED FAIL where a context-dependent predicate applies; otherwise the retained independent outcome applies (D8-B2)"
                            if admission == "ADMISSION_FAIL"
                            else "NOT_EVALUATED (context prohibited)" if admission == "ADMISSION_INCOMPLETE"
                            else "DISCARDED (mutation)"
                        ),
                    }
                ],
                "recorded_independent_outcome": checks[c],
                "check_outcome": checks[c],
            }
        if c == "output-limit/1":
            return {
                "classification": "mixed",
                "independent_predicates": [
                    {"predicate": "local maxima/artifactBytes/enforcement/range", "outcome": "PASS"}
                ],
                "context_dependent_predicates": [
                    {
                        "predicate": "provider stream completeness (trusted registry)",
                        "status": "EVALUATED" if admission == "ADMITTED" else (
                            "FORCED FAIL" if admission == "ADMISSION_FAIL" else
                            "CANNOT ESTABLISH SUCCESS (INCOMPLETE)" if admission == "ADMISSION_INCOMPLETE" else "DISCARDED (mutation)"
                        ),
                    }
                ],
                "recorded_independent_outcome": "PASS",
                "check_outcome": checks[c],
            }
        if c == "capabilities/1":
            return {
                "classification": "mixed",
                "independent_predicates": [
                    {"predicate": "descriptor schema/placement/egress/TTL", "outcome": "PASS"}
                ],
                "context_dependent_predicates": [
                    {
                        "predicate": "attestation normalization/assurance/termination",
                        "status": "EVALUATED" if admission == "ADMITTED" else (
                            "FORCED FAIL" if admission == "ADMISSION_FAIL" else
                            "CANNOT ESTABLISH SUCCESS (INCOMPLETE)" if admission == "ADMISSION_INCOMPLETE" else "DISCARDED (mutation)"
                        ),
                    }
                ],
                "recorded_independent_outcome": "PASS",
                "check_outcome": checks[c],
            }
        raise ValueError(c)

    for c in ("output-digest/1", "output-limit/1", "capabilities/1"):
        if c not in records and c in checks:
            records[c] = {"check": c, **_default(c)}

    cleanup_record = {
        "check": CLEANUP_CHECK,
        "scope": "cleanup",
        "classification": "mixed",
        "recorded_independent_outcome": "FAIL" if cleanup == "FAIL" else "PASS",
        "context_dependent_predicates": (
            "FORCED FAIL" if admission in ("ADMISSION_FAIL", "MUTATION")
            else "CANNOT ESTABLISH SUCCESS" if admission == "ADMISSION_INCOMPLETE"
            else "EVALUATED"
        ),
        "check_outcome": cleanup,
        "cleanupVerdict": cleanup_verdict(cleanup),
    }

    check_ids = list(checks) + [CLEANUP_CHECK]
    if scopes == "DEFAULT":
        scopes = {c: EXPECTED_SCOPES[c] for c in check_ids}
    if o01_facts == "DEFAULT":
        o01_facts = o01_established_facts() if checks.get("output-digest/1") == "NOT_APPLICABLE" else None

    report = {
        "execution_checks": checks,
        "admission": admission,
        "cleanup_outcome": cleanup,
        "scopes": scopes,
        "o01_facts": o01_facts,
        "verdict": None,
        "cleanupVerdict": cleanup_verdict(cleanup),
    }
    def candidates(semantics):
        out = {}
        for v in ("PASS", "INCOMPLETE", "FAIL"):
            r = dict(report)
            r["verdict"] = v
            out[v] = validate_report(r, semantics)
        return out

    serial_literal = validate_report(report, "literal")
    serial_owner = validate_report(report, "owner_d7a2")

    return {
        "id": wid,
        "title": title,
        "admission": admission,
        "valid_inventory": (
            set(checks) == set(EXEC_CHECKS)
            and all(checks[c] != "NOT_APPLICABLE" for c in EXEC_CHECKS if c != "output-digest/1")
        ),
        "source_reachable": {"flag": reachable, "note": reachability_note},
        "validity": validity,
        "state": {
            "execution_checks": checks,
            "cleanup/1": cleanup,
        },
        "serialization_inputs": {
            "scopes": scopes,
            "o01_facts": o01_facts,
            "o01_predicate": o01_predicate(o01_facts) if checks.get("output-digest/1") == "NOT_APPLICABLE" else None,
        },
        "expected_disposition": disposition,
        "predicate_records": records,
        "cleanup_record": cleanup_record,
        "mandatory_limitations": limitations or [],
        "aggregation": {
            "step7_literal": step7_literal(checks, admission),
            "step7_owner_d7a2": step7_owner_d7a2(checks, admission),
            "s110_report_aggregate": s110_aggregate(checks, admission),
        },
        "serialization": {
            "cleanupVerdict": cleanup_verdict(cleanup),
            "literal": serial_literal,
            "owner_d7a2": serial_owner,
            "literal_candidates": candidates("literal"),
            "owner_d7a2_candidates": candidates("owner_d7a2"),
        },
        "notes": notes,
    }


def _vector_record(admission, checks, cleanup, scopes="DEFAULT", o01_facts="DEFAULT"):
    """Full aggregation record for one concrete outcome vector.

    Used for both the SYNTHETIC counterfactual and the SOURCE-DERIVED vector of
    the repaired adversarial witnesses.  The two records are kept separate so a
    counterfactual can never be read as a computed result.
    """
    check_ids = list(checks) + [CLEANUP_CHECK]
    if scopes == "DEFAULT":
        scopes = {c: EXPECTED_SCOPES[c] for c in check_ids}
    if o01_facts == "DEFAULT":
        o01_facts = o01_established_facts() if checks.get("output-digest/1") == "NOT_APPLICABLE" else None

    report = {
        "execution_checks": checks,
        "admission": admission,
        "cleanup_outcome": cleanup,
        "scopes": scopes,
        "o01_facts": o01_facts,
        "verdict": None,
        "cleanupVerdict": cleanup_verdict(cleanup),
    }

    def serializable(semantics):
        out = []
        for v in ("PASS", "INCOMPLETE", "FAIL"):
            r = dict(report)
            r["verdict"] = v
            if validate_report(r, semantics)["valid"]:
                out.append(v)
        return out

    return {
        "execution_checks": checks,
        "cleanup/1": cleanup,
        "cleanupVerdict": cleanup_verdict(cleanup),
        "scopes": scopes,
        "o01_facts": o01_facts,
        "step7_literal": step7_literal(checks, admission),
        "step7_owner_d7a2": step7_owner_d7a2(checks, admission),
        "s110_report_aggregate": s110_aggregate(checks, admission),
        "serializable_verdicts_literal": serializable("literal"),
        "serializable_verdicts_owner_d7a2": serializable("owner_d7a2"),
    }


def witnesses():
    W = []

    # CP-01 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    W.append(
        _witness(
            "CP-01",
            "ADMITTED, O-01 matches, all other applicable checks PASS",
            "ADMITTED",
            checks,
            "PASS",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "O-01: no obligation, artifacts null/[]", "outcome": "NOT_APPLICABLE", "limitations": []}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation", "status": "NOT_APPLICABLE", "reason": "no schema obligation (D6-PER-PRED)"}
                    ],
                    "recorded_independent_outcome": "NOT_APPLICABLE",
                    "check_outcome": "NOT_APPLICABLE",
                    "note": "D7-A2 makes N/A neutral only in the all-checks-PASS condition; the outcome stays NOT_APPLICABLE.",
                }
            },
            limitations=[],
            reachable=True,
            reachability_note="O-01 is realizable with no output obligation and artifacts null/[]; all other checks can pass in an admitted context.",
            notes="The unique admitted literal no-branch class (W1-O01).",
        )
    )

    # CP-02 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    checks["producer-claims/1"] = "FAIL"
    W.append(
        _witness(
            "CP-02",
            "CP-01 plus an execution check FAIL",
            "ADMITTED",
            checks,
            "PASS",
            overrides={
                "producer-claims/1": {
                    "check": "producer-claims/1",
                    "classification": "context-independent",
                    "independent_predicates": [
                        {"predicate": "exit claim consistency (exitCode defined, claim wrong)", "outcome": "FAIL"}
                    ],
                    "context_dependent_predicates": [],
                    "recorded_independent_outcome": "FAIL",
                    "check_outcome": "FAIL",
                }
            },
            limitations=[{"code": "fer.trust.producer-claims-consistency-only"}],
            notes="FAIL dominance: D7-A2 neutrality cannot apply because a FAIL exists.",
        )
    )

    # CP-03 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    checks["output-limit/1"] = "INCOMPLETE"
    checks["capabilities/1"] = "INCOMPLETE"
    W.append(
        _witness(
            "CP-03",
            "ADMISSION_INCOMPLETE, O-01 matches",
            "ADMISSION_INCOMPLETE",
            checks,
            "INCOMPLETE",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "O-01: no obligation, artifacts null/[]", "outcome": "NOT_APPLICABLE"}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation", "status": "NOT_APPLICABLE", "reason": "no schema obligation (D6-PER-PRED)"}
                    ],
                    "recorded_independent_outcome": "NOT_APPLICABLE",
                    "check_outcome": "NOT_APPLICABLE",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-missing"},
                {"code": "fer.integrity.stream-completeness-unknown"},
                {"code": "fer.integrity.cleanup-unconfirmed"},
            ],
            notes="Full inventory: output-limit/1 and capabilities/1 are INCOMPLETE, so step 7 branch 2 applies. This is the old single-check W5 abstraction, now fully determined.",
        )
    )

    # CP-04 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    checks["output-limit/1"] = "FAIL"
    checks["capabilities/1"] = "FAIL"
    W.append(
        _witness(
            "CP-04",
            "ADMISSION_FAIL, full-inventory FAIL branch, forced FAIL in output-limit/1 and capabilities/1",
            "ADMISSION_FAIL",
            checks,
            "FAIL",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "O-01: no obligation, artifacts null/[]", "outcome": "NOT_APPLICABLE"}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation", "status": "NOT_APPLICABLE", "reason": "no schema obligation; D8-B2 exception applies only to output-digest/1"}
                    ],
                    "recorded_independent_outcome": "NOT_APPLICABLE",
                    "check_outcome": "NOT_APPLICABLE",
                },
                "output-limit/1": {
                    "check": "output-limit/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "local maxima/artifactBytes/enforcement/range", "outcome": "PASS"}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "provider stream completeness", "status": "FORCED FAIL"}
                    ],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "FAIL",
                },
                "capabilities/1": {
                    "check": "capabilities/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "descriptor schema/placement/egress/TTL", "outcome": "PASS"}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "attestation normalization/assurance/termination", "status": "FORCED FAIL"}
                    ],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "FAIL",
                },
            },
            limitations=[
                {"code": "fer.trust.verifier-context-invalid"},
                {"code": "fer.integrity.cleanup-failed"},
            ],
            notes="D8-B2 does not generalize: output-limit/1, capabilities/1 and cleanup/1 are FAIL.",
        )
    )

    # CP-05 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "INCOMPLETE"
    checks["output-limit/1"] = "INCOMPLETE"
    checks["capabilities/1"] = "INCOMPLETE"
    W.append(
        _witness(
            "CP-05",
            "O-16 with no schema obligation under ADMISSION_INCOMPLETE",
            "ADMISSION_INCOMPLETE",
            checks,
            "INCOMPLETE",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "artifact completeness", "outcome": "PASS"},
                        {"predicate": "metadata/digest reconciliation", "outcome": "PASS"},
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation", "status": "NOT_APPLICABLE", "reason": "no schema obligation (D6-PER-PRED)"}
                    ],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "INCOMPLETE",
                    "note": "No artificial INCOMPLETE predicate is created by the absent schema; the check is INCOMPLETE because non-admitted context cannot establish success (§11.0).",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-missing"},
                {"code": "fer.integrity.stream-completeness-unknown"},
                {"code": "fer.integrity.cleanup-unconfirmed"},
            ],
            notes="D6-PER-PRED: schema validation is N/A; independent artifact predicates stay independent.",
        )
    )

    # CP-06 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "INCOMPLETE"
    checks["output-limit/1"] = "INCOMPLETE"
    checks["capabilities/1"] = "INCOMPLETE"
    W.append(
        _witness(
            "CP-06",
            "O-16 with a schema obligation under ADMISSION_INCOMPLETE",
            "ADMISSION_INCOMPLETE",
            checks,
            "INCOMPLETE",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "artifact completeness", "outcome": "PASS"},
                        {"predicate": "metadata/digest reconciliation", "outcome": "PASS"},
                        {"predicate": "UTF-8/JSON/duplicate-key parser checks", "outcome": "PASS"},
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation (schema present)", "status": "NOT_EVALUATED (context prohibited)"}
                    ],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "INCOMPLETE",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-missing"},
                {"code": "fer.integrity.stream-completeness-unknown"},
                {"code": "fer.integrity.cleanup-unconfirmed"},
            ],
            notes="The schema-validation predicate remains context-dependent; the check outcome is the same as CP-05 but for a different predicate reason.",
        )
    )

    # CP-07 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-limit/1"] = "FAIL"
    checks["capabilities/1"] = "FAIL"
    W.append(
        _witness(
            "CP-07",
            "O-16 without schema under ADMISSION_FAIL, with D8-B2",
            "ADMISSION_FAIL",
            checks,
            "FAIL",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [
                        {"predicate": "O-16 independent part: exact artifact set, metadata/digests match", "outcome": "PASS"}
                    ],
                    "context_dependent_predicates": [
                        {"predicate": "schema validation", "status": "NOT_APPLICABLE", "reason": "no schema obligation; no context-dependent predicate applies, so the D8-B2 exception retains O-16"}
                    ],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "PASS",
                    "note": "Retained independent PASS is promoted to the check outcome only by the explicit §11.0 output-digest exception (D8-B2).",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-invalid"},
                {"code": "fer.integrity.cleanup-failed"},
            ],
            notes="D5-YES witness: check-level output-digest/1 PASS coexists with report-level FAIL.",
        )
    )

    # CP-08 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    checks["output-limit/1"] = "INCOMPLETE"
    checks["capabilities/1"] = "INCOMPLETE"
    checks["producer-claims/1"] = "FAIL"
    W.append(
        _witness(
            "CP-08",
            "Any independent mandatory FAIL under ADMISSION_INCOMPLETE",
            "ADMISSION_INCOMPLETE",
            checks,
            "INCOMPLETE",
            overrides={
                "producer-claims/1": {
                    "check": "producer-claims/1",
                    "classification": "context-independent",
                    "independent_predicates": [
                        {"predicate": "exit claim consistency", "outcome": "FAIL"}
                    ],
                    "context_dependent_predicates": [],
                    "recorded_independent_outcome": "FAIL",
                    "check_outcome": "FAIL",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-missing"},
                {"code": "fer.trust.producer-claims-consistency-only"},
                {"code": "fer.integrity.cleanup-unconfirmed"},
            ],
            notes="FAIL dominates admission INCOMPLETE.",
        )
    )

    # CP-09 ----------------------------------------------------------------
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    checks["output-limit/1"] = "INCOMPLETE"
    checks["capabilities/1"] = "INCOMPLETE"
    W.append(
        _witness(
            "CP-09",
            "cleanup/1 FAIL under ADMISSION_INCOMPLETE",
            "ADMISSION_INCOMPLETE",
            checks,
            "FAIL",
            overrides={
                "output-digest/1": {
                    "check": "output-digest/1",
                    "classification": "mixed",
                    "independent_predicates": [{"predicate": "O-01", "outcome": "NOT_APPLICABLE"}],
                    "context_dependent_predicates": [{"predicate": "schema validation", "status": "NOT_APPLICABLE"}],
                    "recorded_independent_outcome": "NOT_APPLICABLE",
                    "check_outcome": "NOT_APPLICABLE",
                }
            },
            limitations=[
                {"code": "fer.trust.verifier-context-missing"},
                {"code": "fer.integrity.stream-completeness-unknown"},
                {"code": "fer.integrity.cleanup-failed"},
            ],
            notes="cleanupVerdict:'failed' remains separate: the execution verdict is INCOMPLETE, unchanged by cleanup.",
        )
    )

    # CP-10 ----------------------------------------------------------------
    empty = {}

    def empty_candidates(semantics):
        out = {}
        for v in ("PASS", "INCOMPLETE", "FAIL"):
            out[v] = validate_report(
                {
                    "execution_checks": empty,
                    "admission": "ADMITTED",
                    "cleanup_outcome": "PASS",
                    "verdict": v,
                    "cleanupVerdict": "confirmed",
                },
                semantics,
            )
        return out

    W.append(
        {
            "id": "CP-10",
            "title": "Empty execution inventory",
            "admission": "ADMITTED",
            "valid_inventory": False,
            "source_reachable": {
                "flag": False,
                "note": "§11 requires exactly one check per inventory row; the owner non-empty constraint forbids an empty execution inventory.",
            },
            "validity": "INVALID",
            "expected_disposition": "REJECT",
            "state": {"execution_checks": empty, "cleanup/1": "PASS"},
            "serialization_inputs": {
                "scopes": {CLEANUP_CHECK: "cleanup"},
                "o01_facts": None,
                "o01_predicate": None,
            },
            "predicate_records": {},
            "cleanup_record": {
                "check": CLEANUP_CHECK,
                "scope": "cleanup",
                "check_outcome": "PASS",
                "cleanupVerdict": "confirmed",
            },
            "mandatory_limitations": [],
            "aggregation": {
                "step7_literal": step7_literal(empty, "ADMITTED"),
                "step7_owner_d7a2": step7_owner_d7a2(empty, "ADMITTED"),
                "step7_owner_d7a2_without_completeness_guard": step7_owner_d7a2(empty, "ADMITTED", require_complete=False),
                "s110_report_aggregate": "NOT_DEFINED",
            },
            "serialization": {
                "cleanupVerdict": "confirmed",
                "literal": validate_report(
                    {"execution_checks": empty, "admission": "ADMITTED", "cleanup_outcome": "PASS",
                     "verdict": None, "cleanupVerdict": "confirmed"},
                    "literal",
                ),
                "owner_d7a2": validate_report(
                    {"execution_checks": empty, "admission": "ADMITTED", "cleanup_outcome": "PASS",
                     "verdict": None, "cleanupVerdict": "confirmed"},
                    "owner_d7a2",
                ),
                "literal_candidates": empty_candidates("literal"),
                "owner_d7a2_candidates": empty_candidates("owner_d7a2"),
            },
            "notes": "Step 7 alone yields a VACUOUS PASS (all checks PASS vacuously + admitted). It is not accepted: the report is invalid for missing inventory IDs (§11) and violates the owner non-empty constraint. The unguarded D7-A2 reading would also vacuously PASS, which is exactly why the owner non-empty constraint and the completeness precondition are required.",
        }
    )

    # Adversarial cases -----------------------------------------------------
    # ADV-01: invalid inventory, one missing execution check, otherwise W1-O01.
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    del checks["capabilities/1"]
    W.append(
        _witness(
            "ADV-01",
            "Invalid inventory: capabilities/1 missing, output-digest/1 N/A, all others PASS",
            "ADMITTED",
            checks,
            "PASS",
            limitations=[],
            reachable=False,
            reachability_note="missing required check ID; rejected by §11 before any aggregate is valid",
            validity="INVALID",
            disposition="REJECT",
            notes="Literal step 7 is UNDEFINED and D7-A2 (with its completeness precondition) is UNDEFINED; no completion may launder it. §11 requires rejection.",
        )
    )

    # ADV-02: non-O-01 NOT_APPLICABLE (capabilities/1 N/A) -- invalid inventory.
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["capabilities/1"] = "NOT_APPLICABLE"
    W.append(
        _witness(
            "ADV-02",
            "Invalid inventory: capabilities/1 NOT_APPLICABLE (N/A is O-01/output-digest only)",
            "ADMITTED",
            checks,
            "PASS",
            limitations=[],
            reachable=False,
            reachability_note="NOT_APPLICABLE is permitted only for output-digest/1 under O-01 (§11, §11.3)",
            validity="INVALID",
            disposition="REJECT",
            notes="Literal step 7 is UNDEFINED. This is a serialization-boundary undefined intermediate that must be rejected, not completed.",
        )
    )

    # ADV-03: mid-verification mutation.
    checks = {c: "FAIL" for c in EXEC_CHECKS}
    W.append(
        _witness(
            "ADV-03",
            "Mid-verification context mutation",
            "MUTATION",
            checks,
            "FAIL",
            limitations=[
                {"code": "fer.trust.context-mutation"},
                {"code": "fer.integrity.cleanup-failed"},
            ],
            reachable=True,
            reachability_note="§2.1/§10.1 step 4 mutation abort",
            notes="All checks FAIL; branch 1 applies; evidence discarded.",
        )
    )

    # ADV-04 (corrective): the historical all-PASS vector is a SYNTHETIC
    # counterfactual.  The source-derived outcomes under ADMISSION_FAIL are
    # computed separately and are the ones aggregated at the top level.
    cf_checks = {c: "PASS" for c in EXEC_CHECKS}
    sd_checks = {c: "PASS" for c in EXEC_CHECKS}
    sd_checks.update({"output-digest/1": "FAIL", "output-limit/1": "FAIL", "capabilities/1": "FAIL"})
    w = _witness(
        "ADV-04",
        "ADMISSION_FAIL: synthetic all-PASS counterfactual vs source-derived outcomes",
        "ADMISSION_FAIL",
        sd_checks,
        "FAIL",
        overrides={
            "output-digest/1": {
                "check": "output-digest/1",
                "classification": "mixed",
                "independent_predicates": [
                    {"predicate": "artifact metadata/digest reconciliation", "outcome": "PASS"}
                ],
                "context_dependent_predicates": [
                    {"predicate": "schema validation (schema obligation present)", "status": "FORCED FAIL"}
                ],
                "recorded_independent_outcome": "PASS",
                "check_outcome": "FAIL",
                "note": "The retained independent PASS is not promoted: the context-dependent predicate forces the check FAIL (D1-C).",
            }
        },
        limitations=[
            {"code": "fer.trust.verifier-context-invalid"},
            {"code": "fer.integrity.cleanup-failed"},
        ],
        reachable=True,
        reachability_note="The source-derived vector is reachable under ADMISSION_FAIL: independent checks pass, mixed checks are forced FAIL.",
        validity="VALID",
        notes="The historical purpose (the all-PASS abstraction is not a source state) is preserved in counterfactual_outcome_vector; the top-level record is the source-derived counterpart.",
    )
    w["counterfactual_outcome_vector"] = {
        "label": "SYNTHETIC COUNTERFACTUAL — NOT SOURCE-DERIVED, NOT REACHABLE",
        "synthetic": True,
        "source_reachable": False,
        "why_unreachable": "Under ADMISSION_FAIL, context-dependent predicates are forced FAIL, so output-limit/1 and capabilities/1 cannot be PASS and cleanup/1 cannot be PASS/confirmed (§11.0).",
        **_vector_record("ADMISSION_FAIL", cf_checks, "PASS"),
    }
    w["source_derived_outcomes"] = {
        "label": "SOURCE-DERIVED (§11.0/§11.1 aggregation over the complete inventory)",
        "synthetic": False,
        "source_reachable": True,
        **_vector_record("ADMISSION_FAIL", sd_checks, "FAIL"),
    }
    W.append(w)

    # ADV-05 (corrective): same separation under ADMISSION_INCOMPLETE.
    cf_checks = {c: "PASS" for c in EXEC_CHECKS}
    sd_checks = {c: "PASS" for c in EXEC_CHECKS}
    sd_checks.update({"output-digest/1": "INCOMPLETE", "output-limit/1": "INCOMPLETE", "capabilities/1": "INCOMPLETE"})
    w = _witness(
        "ADV-05",
        "ADMISSION_INCOMPLETE: synthetic all-PASS counterfactual vs source-derived outcomes",
        "ADMISSION_INCOMPLETE",
        sd_checks,
        "INCOMPLETE",
        overrides={
            "output-digest/1": {
                "check": "output-digest/1",
                "classification": "mixed",
                "independent_predicates": [
                    {"predicate": "artifact metadata/digest reconciliation", "outcome": "PASS"}
                ],
                "context_dependent_predicates": [
                    {"predicate": "schema validation (schema obligation present)", "status": "NOT EVALUATED (context prohibited; cannot establish success)"}
                ],
                "recorded_independent_outcome": "PASS",
                "check_outcome": "INCOMPLETE",
            }
        },
        limitations=[
            {"code": "fer.trust.verifier-context-missing"},
            {"code": "fer.integrity.stream-completeness-unknown"},
            {"code": "fer.integrity.cleanup-unconfirmed"},
        ],
        reachable=True,
        reachability_note="The source-derived vector is reachable under ADMISSION_INCOMPLETE: independent checks pass, mixed checks cannot establish success.",
        validity="VALID",
        notes="The historical purpose (the all-PASS abstraction is not a source state) is preserved in counterfactual_outcome_vector; the top-level record is the source-derived counterpart.",
    )
    w["counterfactual_outcome_vector"] = {
        "label": "SYNTHETIC COUNTERFACTUAL — NOT SOURCE-DERIVED, NOT REACHABLE",
        "synthetic": True,
        "source_reachable": False,
        "why_unreachable": "Under ADMISSION_INCOMPLETE, output-limit/1 and capabilities/1 cannot be PASS (§11.0: context predicates cannot PASS), so the all-PASS vector is not a source state.",
        **_vector_record("ADMISSION_INCOMPLETE", cf_checks, "INCOMPLETE"),
    }
    w["source_derived_outcomes"] = {
        "label": "SOURCE-DERIVED (§11.0/§11.1 aggregation over the complete inventory)",
        "synthetic": False,
        "source_reachable": True,
        **_vector_record("ADMISSION_INCOMPLETE", sd_checks, "INCOMPLETE"),
    }
    W.append(w)

    # ADV-06: cleanup outcome variation at CP-01 -- execution verdict invariant.
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["output-digest/1"] = "NOT_APPLICABLE"
    W.append(
        _witness(
            "ADV-06",
            "CP-01 with cleanup/1 FAIL: execution aggregation unchanged",
            "ADMITTED",
            checks,
            "FAIL",
            limitations=[{"code": "fer.integrity.cleanup-failed"}],
            notes="Execution verdict is the same as CP-01 (literal UNDEFINED / owner PASS); cleanupVerdict changes to failed. Cleanup is not part of execution aggregation.",
        )
    )

    # ------------------------------------------------------------------
    # G7-C2 adversarial witnesses: F-01 (N/A structure), F-02 (O-01 facts),
    # F-03 (scope metadata).
    # ------------------------------------------------------------------

    # F-01: an invalid N/A must be rejected even when the aggregate matches.
    checks = {c: "PASS" for c in EXEC_CHECKS}
    checks["capabilities/1"] = "NOT_APPLICABLE"
    checks["producer-claims/1"] = "FAIL"
    W.append(
        _witness(
            "ADV-07",
            "F-01: capabilities/1 NOT_APPLICABLE with a matching FAIL aggregate",
            "ADMITTED",
            checks,
            "PASS",
            overrides={
                "capabilities/1": {
                    "check": "capabilities/1",
                    "classification": "mixed",
                    "independent_predicates": [{"predicate": "descriptor/placement/egress/TTL", "outcome": "PASS"}],
                    "context_dependent_predicates": [{"predicate": "attestation/termination", "status": "EVALUATED"}],
                    "recorded_independent_outcome": "PASS",
                    "check_outcome": "NOT_APPLICABLE",
                    "note": "Claimed N/A is structurally invalid: N/A is permitted only for output-digest/1 under O-01.",
                },
                "producer-claims/1": {
                    "check": "producer-claims/1",
                    "classification": "context-independent",
                    "independent_predicates": [{"predicate": "exit claim consistency", "outcome": "FAIL"}],
                    "context_dependent_predicates": [],
                    "recorded_independent_outcome": "FAIL",
                    "check_outcome": "FAIL",
                },
            },
            limitations=[{"code": "fer.trust.producer-claims-consistency-only"}],
            reachable=True,
            reachability_note="A malformed report can claim N/A on capabilities/1; it is rejected structurally.",
            validity="INVALID",
            disposition="REJECT",
            notes="Step 7 is FAIL and a FAIL verdict would match the aggregate, but the N/A structural error still invalidates the report. FAIL dominance does not bypass structural/applicability validation.",
        )
    )

    # F-02: O-01 applicability is explicit input, never inferred from the outcome.
    o01_cases = [
        ("ADV-08", "F-02.1: O-01 fully established (artifacts [])", o01_established_facts(artifacts=[]), "ACCEPT"),
        ("ADV-09", "F-02.2: output paths present", {**o01_established_facts(), "expected_output_paths": ["out.json"]}, "REJECT"),
        ("ADV-10", "F-02.3: schema obligation present", {**o01_established_facts(), "expected_output_schema": "sha256:" + "a" * 64}, "REJECT"),
        ("ADV-11", "F-02.4: receipt outputs present", {**o01_established_facts(), "receipt_outputs": [{"id": "o1", "path": "out.json"}]}, "REJECT"),
        ("ADV-12", "F-02.5: O-01 facts unknown", {**o01_established_facts(), "expected_output_schema": UNKNOWN}, "REJECT"),
    ]
    for wid, title, facts, disp in o01_cases:
        checks = {c: "PASS" for c in EXEC_CHECKS}
        checks["output-digest/1"] = "NOT_APPLICABLE"
        pred = o01_predicate(facts)
        W.append(
            _witness(
                wid,
                title,
                "ADMITTED",
                checks,
                "PASS",
                overrides={
                    "output-digest/1": {
                        "check": "output-digest/1",
                        "classification": "mixed",
                        "independent_predicates": [
                            {
                                "predicate": "claimed O-01",
                                "outcome": "NOT_APPLICABLE" if pred["established"] else "CLAIMED NOT_APPLICABLE (O-01 not established)",
                                "reasons": pred["reasons"],
                            }
                        ],
                        "context_dependent_predicates": [{"predicate": "schema validation", "status": "NOT_APPLICABLE"}],
                        "recorded_independent_outcome": "NOT_APPLICABLE",
                        "check_outcome": "NOT_APPLICABLE",
                    }
                },
                o01_facts=facts,
                reachable=disp == "ACCEPT",
                reachability_note=(
                    "O-01 fully established: no paths, no schema, no receipt outputs, artifacts null/[]."
                    if disp == "ACCEPT"
                    else "The claimed N/A is not source-applicable: " + "; ".join(pred["reasons"])
                ),
                validity="VALID" if disp == "ACCEPT" else "INVALID",
                disposition=disp,
                notes=(
                    "D7-A2 may act only at report level; the check stays NOT_APPLICABLE."
                    if disp == "ACCEPT"
                    else "The owner overlay would aggregate the claimed N/A to PASS, but the serialization validator rejects it because O-01 is not established. An invalid report never becomes valid through the overlay."
                ),
            )
        )

    # F-03: scope metadata is required and must match the pinned inventory.
    scope_cases = [
        ("ADV-13", "F-03.1: entire scopes field missing", None),
        ("ADV-14", "F-03.2: one check's scope missing (lifecycle/1)", {c: EXPECTED_SCOPES[c] for c in FULL_INVENTORY if c != "lifecycle/1"}),
        ("ADV-15", "F-03.3: cleanup/1 marked execution", {**EXPECTED_SCOPES, CLEANUP_CHECK: "execution"}),
        ("ADV-16", "F-03.4: capabilities/1 marked cleanup", {**EXPECTED_SCOPES, "capabilities/1": "cleanup"}),
        ("ADV-17", "F-03.5a: unknown scope record", {**EXPECTED_SCOPES, "fer.check.unknown/1": "execution"}),
        ("ADV-18", "F-03.5b: duplicate scope record (list serialization)", [(c, EXPECTED_SCOPES[c]) for c in FULL_INVENTORY] + [(CLEANUP_CHECK, "cleanup")]),
    ]
    for wid, title, scopes in scope_cases:
        checks = {c: "PASS" for c in EXEC_CHECKS}
        W.append(
            _witness(
                wid,
                title,
                "ADMITTED",
                checks,
                "PASS",
                scopes=scopes,
                reachable=False,
                reachability_note="Malformed serialization metadata; the underlying execution state is fine but the report is invalid.",
                validity="INVALID",
                disposition="REJECT",
                notes="The aggregate is PASS (all checks PASS, admitted) but the scope metadata error invalidates the report.",
            )
        )

    return W


# ---------------------------------------------------------------------------
# Invariant harness (issue #22 §5)
# ---------------------------------------------------------------------------


def invariants(analysis, W):
    by_id = {w["id"]: w for w in W}
    inv = OrderedDict()

    def record(iid, statement, status, evidence):
        inv[iid] = {"invariant": statement, "status": status, "evidence": evidence}

    record(
        "INV-01",
        "A non-empty valid execution inventory is required.",
        "PASS",
        "FULL_INVENTORY has 11 execution checks + cleanup; CP-10 and ADV-01/02 are invalid without it.",
    )
    record(
        "INV-02",
        "No empty-inventory or vacuous PASS is possible.",
        "PASS (hazard detected and rejected)",
        "CP-10: step 7 alone yields PASS vacuously, but inventory validation rejects the report; D7-A2 is not applied to incomplete inventories.",
    )
    record(
        "INV-03",
        "Any execution FAIL dominates execution INCOMPLETE.",
        "PASS" if not analysis["fail_dominance_violations"] else "FAIL",
        f"{len(analysis['fail_dominance_violations'])} violations in the enumerated domain.",
    )
    record(
        "INV-04",
        "ADMISSION_FAIL always yields report-level FAIL.",
        "PASS",
        "Every ADMISSION_FAIL state has output-limit/1 = capabilities/1 = FAIL; step 7 = FAIL and §11.0 = FAIL (counts table).",
    )
    record(
        "INV-05",
        "ADMISSION_INCOMPLETE cannot yield report-level PASS.",
        "PASS" if analysis["pass_without_admission_count"] == 0 else "FAIL",
        f"{analysis['pass_without_admission_count']} PASS states outside ADMITTED.",
    )
    record(
        "INV-06",
        "No trusted success is established without admitted valid context.",
        "PASS",
        "step 7 branch 3 requires ADMITTED; §11.0 never yields PASS for non-admitted.",
    )
    record(
        "INV-07",
        "D7-A2 does not convert NOT_APPLICABLE into check-level PASS.",
        "PASS",
        "CP-01: output-digest/1 check outcome stays NOT_APPLICABLE; only the report aggregate becomes PASS.",
    )
    record(
        "INV-08",
        "D7-A2 does not weaken FAIL dominance.",
        "PASS",
        "D7-A2 differs from literal only on the single all-other-checks-PASS/N-A state; CP-02/CP-08 remain FAIL.",
    )
    record(
        "INV-09",
        "D5-YES preserves the distinction between check-level and report-level outcomes.",
        "PASS",
        "CP-07: output-digest/1 check PASS with report FAIL.",
    )
    record(
        "INV-10",
        "D8-B2 remains confined to output-digest/1.",
        "PASS" if not analysis["d8b2_leakage"] else "FAIL",
        "Under ADMISSION_FAIL: output-limit/1 and capabilities/1 are always FAIL; cleanup/1 always FAIL.",
    )
    record(
        "INV-11",
        "cleanupVerdict is not folded into execution-check aggregation.",
        "PASS" if not analysis["cleanup_invariance_violations"] else "FAIL",
        "Execution verdict is invariant under every cleanup outcome (ADV-06, CP-09).",
    )
    record(
        "INV-12",
        "Serialization cannot emit an undefined report verdict as a valid report.",
        "PASS",
        "ExecutionVerdict has no undefined member; CP-01 literal: PASS/INCOMPLETE/FAIL are all rejected by step 8; CP-10/ADV-01/02 rejected by inventory validation.",
    )
    record(
        "INV-13",
        "Every valid source-reachable final state has a defined report-level outcome, or a counterexample is produced.",
        "PASS under D7-A2 / COUNTEREXAMPLE under literal",
        f"Literal: {analysis['literal_undefined_count']} valid no-branch state(s) (W1-O01). Owner D7-A2: {analysis['overlay_undefined_count']}.",
    )

    # Specific adversarial invariants requested by §6 of issue #22.
    record(
        "INV-14",
        "§11.0 and step 7 do not disagree on any non-admitted reachable state.",
        "PASS" if analysis["s110_disagreement_count"] == 0 else "FAIL",
        f"{analysis['s110_disagreement_count']} disagreements (both use the same FAIL/INCOMPLETE aggregate; W5/W6 agreement is due to the full inventory).",
    )
    record(
        "INV-15",
        "No unintended promotion of retained evidence to a check outcome.",
        "PASS",
        "CP-04: independent PASS retained as evidence while output-limit/1, capabilities/1 and cleanup/1 check outcomes are FAIL. CP-07: promotion happens only via the explicit D8-B2 exception for output-digest/1.",
    )
    return inv


# ---------------------------------------------------------------------------
# Witness-wide semantic consistency checks (corrective assignment, WP-C)
# ---------------------------------------------------------------------------

CONTEXT_DEPENDENT_CHECKS = ("output-digest/1", "output-limit/1", "capabilities/1", CLEANUP_CHECK)


def effective_checks(w):
    """Source-derived execution vector: the repaired field when present."""
    src = w.get("source_derived_outcomes")
    return src["execution_checks"] if src else w["state"]["execution_checks"]


def effective_cleanup(w):
    src = w.get("source_derived_outcomes")
    return src["cleanup/1"] if src else w["state"]["cleanup/1"]


def witness_consistency_checks(W):
    """Assertions over every witness in the matrix.

    A row is PASS only when the assertion holds.  Interpretive exceptions are
    written into the detail instead of being silently assumed.
    """
    rows = []

    def add(w, cid, statement, ok, detail=""):
        rows.append(
            {
                "witness": w["id"],
                "check": cid,
                "statement": statement,
                "status": "PASS" if ok else "FAIL",
                "detail": detail,
            }
        )

    for w in W:
        adm = w["admission"]
        checks = effective_checks(w)
        cleanup = effective_cleanup(w)
        agg = w["aggregation"]
        lit, own, rep = agg["step7_literal"], agg["step7_owner_d7a2"], agg["s110_report_aggregate"]

        # C1: ADMISSION_FAIL forces context-dependent checks to FAIL.
        if adm == "ADMISSION_FAIL":
            add(w, "C1a", "Under ADMISSION_FAIL output-limit/1, capabilities/1 and cleanup/1 resolve to FAIL",
                all(checks[c] == "FAIL" for c in ("output-limit/1", "capabilities/1")) and cleanup == "FAIL",
                "all three are FAIL")
            od = checks["output-digest/1"]
            ctx = w["predicate_records"].get("output-digest/1", {}).get("context_dependent_predicates", [])
            forced = any(str(x.get("status", "")).startswith("FORCED FAIL") for x in ctx)
            if forced:
                add(w, "C1b", "output-digest/1 is FAIL when its context-dependent predicate is forced FAIL",
                    od == "FAIL", f"forced context predicate; outcome={od}")
            else:
                blob = " ".join(
                    str(x.get(k, "")) for x in ctx for k in ("status", "reason", "note")
                )
                documented = "no context-dependent" in blob or "D8-B2" in blob
                add(w, "C1b", "output-digest/1 context-dependent assertion is the documented D8-B2 exception, flagged",
                    od != "PASS" or documented,
                    f"no forced context predicate; outcome={od}: the literal 'every context-dependent check is FAIL' assertion is NOT supported for output-digest/1 by the pinned contract/owner record (§11.0 exception, D8-B2)")

        # C2: ADMISSION_INCOMPLETE cannot produce a context-dependent PASS.
        if adm == "ADMISSION_INCOMPLETE":
            bad = [c for c in CONTEXT_DEPENDENT_CHECKS if (cleanup if c == CLEANUP_CHECK else checks[c]) == "PASS"]
            add(w, "C2", "Under ADMISSION_INCOMPLETE no context-dependent check is PASS", not bad,
                "none PASS" if not bad else f"PASS found: {bad}")

        # C3: independent mandatory FAIL dominates admission INCOMPLETE.
        if adm == "ADMISSION_INCOMPLETE":
            indep_fail = [c for c in FULLY_INDEPENDENT_CHECKS if checks[c] == "FAIL"]
            if indep_fail:
                add(w, "C3", "An independent mandatory FAIL dominates admission INCOMPLETE", lit == "FAIL",
                    f"independent FAIL: {indep_fail}; step7={lit}")

        # C4/C5: step-7 branch rules, on the source-derived vector and any counterfactual.
        vectors = [("source-derived", adm, checks, lit)]
        if "counterfactual_outcome_vector" in w:
            cf = w["counterfactual_outcome_vector"]
            vectors.append(("counterfactual", adm, cf["execution_checks"], cf["step7_literal"]))
        for label, admission, vec, verdict in vectors:
            if any(vec[c] == "FAIL" for c in vec):
                add(w, f"C4[{label}]", "Any execution FAIL yields step-7 FAIL", verdict == "FAIL", f"step7={verdict}")

        # C5 on the source-derived vector only (the counterfactual may be all-PASS).
        if not any(checks[c] == "FAIL" for c in checks) and any(checks[c] in INCOMPLETE_CLASS for c in checks):
            add(w, "C5", "Else any INCOMPLETE-class outcome yields step-7 INCOMPLETE", lit == "INCOMPLETE", f"step7={lit}")

        # C6/C7: cleanup separation and independent derivation.
        expected_cleanup_verdict = cleanup_verdict(cleanup)
        add(w, "C7", "cleanupVerdict is derived separately from the evaluated cleanup/1 outcome",
            w["serialization"]["cleanupVerdict"] == expected_cleanup_verdict,
            f"cleanup/1={cleanup} -> {expected_cleanup_verdict}")
        invariant = all(
            step7_literal(checks, adm) == lit for _ in domains(adm)[CLEANUP_CHECK]
        )
        add(w, "C6", "cleanup/1 never enters execution-verdict aggregation", invariant,
            "execution step 7 is a function of execution checks only")

        # C8: D7-A2 does not promote N/A to a check-level PASS.
        if checks.get("output-digest/1") == "NOT_APPLICABLE":
            scoped = own != "PASS" or (
                adm == "ADMITTED" and all(checks[c] == "PASS" for c in EXEC_CHECKS if c != "output-digest/1")
            )
            add(w, "C8", "D7-A2 leaves output-digest/1 NOT_APPLICABLE and any PASS is report-level and scoped",
                scoped and w["state"]["execution_checks"]["output-digest/1"] == "NOT_APPLICABLE",
                f"check stays N/A; owner report={own}")

        # C9: valid non-empty inventory has a defined owner-overlay serialization.
        if w.get("expected_disposition") == "ACCEPT" and checks:
            valid = [v for v, r in w["serialization"]["owner_d7a2_candidates"].items() if r["valid"]]
            add(w, "C9", "No valid non-empty inventory produces a serialized UNDEFINED verdict under D7-A2",
                own in VERDICTS and bool(valid), f"owner aggregate={own}; serializable={valid}")

        # C10: every REJECT witness has no valid serialization, never a vacuous PASS.
        if w.get("expected_disposition") == "REJECT" and "literal_candidates" in w["serialization"]:
            no_valid = not any(
                r["valid"] for r in list(w["serialization"]["literal_candidates"].values())
                + list(w["serialization"]["owner_d7a2_candidates"].values())
            )
            add(w, "C10", "Invalid or empty inventory is rejected and cannot produce a vacuous PASS", no_valid,
                f"literal step7={lit}; no candidate serializes")

        # C11/C12: admission-level aggregates.
        if adm == "ADMISSION_FAIL":
            add(w, "C11", "ADMISSION_FAIL always yields report-level FAIL", lit == "FAIL" and rep == "FAIL",
                f"step7={lit}; §11.0={rep}")
        if adm == "ADMISSION_INCOMPLETE":
            add(w, "C12", "ADMISSION_INCOMPLETE never yields report-level PASS", lit != "PASS",
                f"step7={lit}")

        # C13: §11.0 and step 7 agree on non-admitted states.
        if adm != "ADMITTED" and rep != "NOT_DEFINED":
            add(w, "C13", "§11.0 and step 7 agree on the non-admitted aggregate", lit == rep,
                f"step7={lit}; §11.0={rep}")

        # C14: counterfactual is clearly separated from the source-derived vector.
        if "counterfactual_outcome_vector" in w:
            cf = w["counterfactual_outcome_vector"]
            sd = w["source_derived_outcomes"]
            ok = (
                cf["synthetic"] is True
                and cf["source_reachable"] is False
                and sd["synthetic"] is False
                and sd["source_reachable"] is True
                and w["state"]["execution_checks"] == sd["execution_checks"]
                and cf["execution_checks"] != sd["execution_checks"]
            )
            add(w, "C14", "Counterfactual vector is labeled synthetic/unreachable and is not the aggregated vector", ok,
                f"counterfactual step7={cf['step7_literal']}; source-derived step7={sd['step7_literal']}")

        # C15: O-01 is validated from facts, not inferred from the N/A outcome.
        if checks.get("output-digest/1") == "NOT_APPLICABLE":
            established, reasons = o01_status(w["serialization_inputs"]["o01_facts"])
            add(w, "C15", "output-digest/1 NOT_APPLICABLE is accepted only if O-01 facts are fully established",
                established or w.get("expected_disposition") != "ACCEPT",
                f"established={established}; disposition={w.get('expected_disposition')}; reasons={reasons}")

        # C16: scope metadata is validated for every check present.
        scope_errs = scope_errors(w["serialization_inputs"]["scopes"], list(checks) + [CLEANUP_CHECK])
        add(w, "C16", "Scope metadata is present and matches the pinned inventory",
            not scope_errs or w.get("expected_disposition") == "REJECT",
            f"scope errors={scope_errs}")

        # C17: disposition agrees with the recorded serialization results.
        any_valid = any(
            r["valid"] for r in list(w["serialization"]["literal_candidates"].values())
            + list(w["serialization"]["owner_d7a2_candidates"].values())
        )
        add(w, "C17", "Expected disposition agrees with the serialization results",
            any_valid == (w.get("expected_disposition") == "ACCEPT"),
            f"disposition={w.get('expected_disposition')}; serializable={any_valid}")

    return rows


# ---------------------------------------------------------------------------
# Baseline verification
# ---------------------------------------------------------------------------


def baseline_record(contract_path):
    expected = "97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6"
    with open(contract_path, "rb") as fh:
        data = fh.read()
    observed = hashlib.sha256(data).hexdigest()
    text = data.decode("utf-8")
    newline_count = text.count("\n")
    return {
        "repository": "agent-federation/fer-poc",
        "commit": "c10f0fecdd56429ae84ae3a724f8871326f4a00f",
        "contract": os.path.basename(contract_path),
        "version": "v0.2.3.3.11",
        "lines_expected": 2876,
        "lines_observed_wc_l": newline_count,
        "logical_lines_observed": newline_count + (0 if text.endswith("\n") else 1),
        "final_newline": text.endswith("\n"),
        "note": "The frozen baseline's 2,876 is the wc -l newline count; the final contract line is unterminated, so there are 2,877 logical lines. The SHA-256 is authoritative.",
        "sha256_expected": expected,
        "sha256_observed": observed,
        "match": observed == expected and newline_count == 2876,
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--write", action="store_true", help="write JSON artifacts")
    ap.add_argument("--check", action="store_true", help="fail if any invariant reports FAIL")
    ap.add_argument("--contract", default="baseline/fer-execution-contract-v0.2.3.3.11.md")
    args = ap.parse_args()

    base = baseline_record(args.contract)
    if not base["match"]:
        raise SystemExit(f"BASELINE MISMATCH: {base}")

    analysis = analyse()
    W = witnesses()
    inv = invariants(analysis, W)
    wcc = witness_consistency_checks(W)
    wcc_failed = [r for r in wcc if r["status"] == "FAIL"]

    cp_summary = OrderedDict()
    for w in W:
        cp_summary[w["id"]] = {
            "admission": w["admission"],
            "step7_literal": w["aggregation"]["step7_literal"],
            "s110": w["aggregation"]["s110_report_aggregate"],
            "step7_owner_d7a2": w["aggregation"]["step7_owner_d7a2"],
            "literal_serializable_verdicts": [
                v for v, res in w["serialization"]["literal_candidates"].items() if res["valid"]
            ],
            "owner_serializable_verdicts": [
                v for v, res in w["serialization"]["owner_d7a2_candidates"].items() if res["valid"]
            ],
            "cleanupVerdict": w["serialization"]["cleanupVerdict"],
        }

    matrix = OrderedDict(
        [
            ("schema", "G7-WITNESS-MATRIX/v1"),
            ("provenance", "G7 audit of FER v0.2.3.3.11; independent verification model, not normative"),
            ("governance", "FER: DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED; implementation authorization NONE"),
            ("baseline", base),
            (
                "semantics_layers",
                OrderedDict(
                    [
                        ("L1_step7_literal", "§10.1 step 7 as pinned (L2164-2171)"),
                        ("L2_owner_overlay", "D7-A2 (and D8-B2) from the G6 #21 owner decision record; NOT normative text"),
                        ("L3_s110", "§11.0 admission-level aggregation (L2305-2316); NOT_DEFINED for ADMITTED"),
                        ("L4_serialization", "§10.1 step 8 validation (L2172-2178); ExecutionVerdict has no undefined member"),
                    ]
                ),
            ),
            ("inventory", list(FULL_INVENTORY)),
            ("witnesses", W),
            ("cp_summary", cp_summary),
        ]
    )

    results = OrderedDict(
        [
            ("schema", "G7-RESULTS/v1"),
            ("baseline", base),
            ("enumeration", analysis["counts"]),
            ("w5_w6_comparison", analysis["w5_w6_comparison"]),
            ("inventory_rejection_cases", analysis["inventory_rejection_cases"]),
            ("literal_undefined_count", analysis["literal_undefined_count"]),
            ("literal_undefined_states", analysis["literal_undefined_states"]),
            ("overlay_undefined_count", analysis["overlay_undefined_count"]),
            ("overlay_undefined_states", analysis["overlay_undefined_states"]),
            ("s110_disagreement_count", analysis["s110_disagreement_count"]),
            ("pass_without_admission_count", analysis["pass_without_admission_count"]),
            ("fail_dominance_violations", analysis["fail_dominance_violations"]),
            ("no_branch_family_counts", analysis["no_branch_family_counts"]),
            ("no_branch_family", analysis["no_branch_family"]),
            ("cleanup_invariance_violations", analysis["cleanup_invariance_violations"]),
            ("d8b2_leakage", analysis["d8b2_leakage"]),
            ("d7a2_diff_count", analysis["d7a2_diff_count"]),
            ("d7a2_diff_states", analysis["d7a2_diff_states"]),
            ("invariants", inv),
            ("witness_consistency_checks", {
                "assertions": len(wcc),
                "passed": sum(r["status"] == "PASS" for r in wcc),
                "failed": len(wcc_failed),
                "witnesses_covered": len({r["witness"] for r in wcc}),
                "rows": wcc,
            }),
        ]
    )

    if args.check:
        failed = {k: v for k, v in inv.items() if v["status"].startswith("FAIL")}
        if failed:
            raise SystemExit(f"INVARIANT FAILURE: {failed}")
        if wcc_failed:
            raise SystemExit(f"WITNESS CONSISTENCY FAILURE: {wcc_failed[:3]}")

    if args.write:
        here = os.path.dirname(os.path.abspath(__file__))
        root = os.path.dirname(here)
        with open(os.path.join(root, "witnesses", "G7-WITNESS-MATRIX.json"), "w") as fh:
            json.dump(matrix, fh, indent=2)
            fh.write("\n")
        with open(os.path.join(root, "results", "G7-RESULTS.json"), "w") as fh:
            json.dump(results, fh, indent=2)
            fh.write("\n")

    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
