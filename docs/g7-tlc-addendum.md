# G7-TLC addendum — independent TLA+/TLC cross-check

**Supplements:** `docs/g7-audit-report.md` (G7, issue #22 / PR #23)
**Package:** `audits/g7/tla/`
**Baseline:** `c10f0fecdd56429ae84ae3a724f8871326f4a00f`
**Contract SHA-256:** `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`

This addendum records a bounded formal-verification cross-check. It is not a
new audit stage, does not re-open an owner decision, and does not change the G7
verdict.

## What TLC verified

An independently authored TLA+ specification (`audits/g7/tla/G7TLC.tla`)
encodes the aggregation rules from the pinned clause text: literal §10.1
step 7, the D7-A2 owner overlay, §11.0 admission aggregation, and the §10.1
step-8 serialization boundary. TLC exhaustively explored the 15,873-state
execution product (11,520 admitted · 3,072 admission-incomplete · 1,280
admission-fail · 1 separate mutation-abort state) in two configurations.

| Result | Literal semantics | D7-A2 overlay |
|---|---|---|
| Distinct states | 15,873 | 15,873 |
| Undefined aggregate | **1** (W1-O01) | **0** |
| Other no-branch states | none | none |
| FAIL dominance | preserved | preserved |
| Empty inventory | rejected by the boundary | rejected by the boundary |
| Cleanup separation | preserved | preserved |
| D7-A2 changes | — | exactly the W1-O01 class |

The literal run deliberately checks the property "every state has a defined
verdict" and produces the expected counterexample: admitted context,
`output-digest/1 = NOT_APPLICABLE`, all other execution checks `PASS`. The
`LiteralUndefinedShape` invariant proves no other state can violate it. Under
D7-A2 the same property is clean over all states, while
`D7A2NeutralityScope` proves the overlay differs from literal semantics only at
that class and `W1O01D7A2Report` proves the W1-O01 report serializes as `PASS`
with the check-level outcome still `NOT_APPLICABLE`.

The eleven required properties (`TLC-01`–`TLC-11`) and the CP-01–CP-10
aggregate table are checked by named invariants; the mapping and raw logs are
in `audits/g7/tla/README.md` and `audits/g7/tla/results/`.

## Agreement with G7

TLC and the G7 Python model agree on every compared quantity: 15,873 states,
one literal undefined state (W1-O01), zero undefined states under D7-A2, one
state changed by D7-A2, zero FAIL-dominance, cleanup-invariance, D8-B2 or
§11.0-disagreement violations, and the CP-01–CP-10 aggregates. No model was
changed to force agreement, and no existing G7 result was rewritten.

## Assumptions and over-approximations

- The product over per-check outcome domains is an **over-approximation** of
  source reachability. Universal negative results are sound a fortiori; a
  witness is only as strong as its domain justification.
- Outcomes are abstract labels. The model says nothing about concrete
  request/receipt bytes or byte-level reachability.
- O-01 is a Boolean input to the serialization boundary; trusted-context
  provenance is not modeled here.
- `ReportValid` is an **abstract consistency predicate, not a complete
  implementation of §10.1 step 8**. The 12-element wire inventory, per-check
  scope, duplicate/unknown check IDs, mandatory limitations, canonicalization
  and report digest are omitted and remain covered by the G7 Python
  adversarial cases.
- Mid-verification mutation is a separate abort scenario, not a fourth
  admission classification; the internal state label is not a wire enum.
- `cleanup/1` is not a state variable; its independence is checked by
  quantification over its domain at every state.
- D7-A2 and D8-B2 are owner-selected overlays, not normative contract text.

## Source traceability and normative status

The model reads the frozen contract copy at the pinned hash (§2.1 SA-08,
§10.1 steps 4–8, §11, §11.0, §11.3) and the published G7 report and
traceability map. The pinned contract and frozen G1–G6 artifacts are unchanged.
The TLA+ files are additive and outside the frozen G7 package manifest.

FER remains **DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED**.
Implementation authorization: **NONE**.
