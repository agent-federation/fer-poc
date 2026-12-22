# G7 source-to-model traceability map

**Baseline:** `agent-federation/fer-poc` @ `c10f0fecdd56429ae84ae3a724f8871326f4a00f`,
`docs/fer-execution-contract-v0.2.3.3.11.md`, v0.2.3.3.11, 2,876 lines (`wc -l`),
SHA-256 `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`.

**Kinds:** `SOURCE` = normative pinned text; `OWNER` = owner-selected semantic position from the
G6 #21 decision record (not normative, not ratified); `MODEL` = a modeling choice or assumption
documented in the report; `DERIVED` = a rule derived from the pinned text by combining clauses.

Line numbers are from the pinned 2,876-line file. This map covers WP-A of G7.

## 1. Inventory and admission

| Model element | Pinned clause (line) | Kind | Note |
|---|---|---|---|
| 11-check execution inventory | §11 `CheckId` + inventory table (L2184–2246) | SOURCE | `contract/1` … `capabilities/1`; exactly one per row |
| `cleanup/1` separate scope | §11 (L2246), §10 `VerificationReport` rules (L1990–1998) | SOURCE | cleanup-scope; never changes execution `verdict` |
| Full inventory mandatory in every report | §11 intro (L2184–2196), §10.1 step 8 (L2172–2178) | SOURCE | missing/duplicate/unknown/scope-mismatched IDs invalid |
| `NOT_APPLICABLE` only for `output-digest/1` under O-01 | §11 (L2196–2200), §11.3 definitions (L2425–2434) | SOURCE | no other check may be N/A |
| Admission statuses `ADMITTED` / `ADMISSION_INCOMPLETE` / `ADMISSION_FAIL` | §2.1 SA-08 matrix (L269–289) | SOURCE | FAIL admission conditions dominate INCOMPLETE |
| Mid-verification mutation ⇒ all FAIL, discard evidence | §2.1 (L289), §10.1 step 4 (L2097–2104), §11.0 (L2316–2319) | SOURCE | `verdict:'FAIL'`, `cleanupVerdict:'failed'` |
| Producer structural rejection (no report) | §10.1 step 1 (L2065–2070), §2.1 SA-08 first row (L279–281) | SOURCE | outside verdict aggregation |
| `NOT_APPLICABLE` permitted only for `output-digest/1` under O-01 | §11 (L2192), §11.3 definitions (L2425–2434), O-01 (L2461) | SOURCE | N/A on any other execution check or on `cleanup/1` invalidates the report |
| O-01 applicability facts | §11.3 obligation definition (L2427–2434), O-01 (L2461), §11 (L2192) | SOURCE | no paths, no schema, no receipt outputs, `artifacts` null/[] |
| O-01 facts are explicit inputs, not inferred from the check outcome | corrective G7-C2 | MODEL | `o01_facts` is carried in the serialization inputs; missing/unknown facts never establish O-01 |
| Per-check `scope` metadata is required | §11 (L2186–2194), `VerificationCheck` (L2225–2231), inventory scope column (L2210–2246) | SOURCE | missing/unknown/duplicate/mismatched scope is rejected |
| Report rejection on disagreement | §10.1 step 8 (L2172–2178), §11 verdict rules (L2248–2279) | SOURCE | verdict, cleanup mapping, inventory and applicability must all agree |
| Trusted O-01 source context | §11 (L2186–2192: applicability/scope from request/receipt, not the report producer), §11.3 (L2427–2434), O-01 (L2461) | SOURCE for the facts and provenance; MODEL for the `{value, source, status}` record | report-controlled facts are never authoritative |
| Serialized `checks` is an ordered array | §10 `VerificationReport` (L1970–1981), `VerificationCheck` (L2225–2231) | SOURCE | duplicate IDs are detectable only on the array |
| Closed outcome/verdict/admission enums | §10 types (L1964–1981), §11 (L2225–2231), §14 limitation registry (L2685–2750) | SOURCE | unknown values invalidate independently of the aggregate |
| Report-controlled O-01 annotations are untrusted | derivative of §11 (L2186–2192) | MODEL | recorded, never consulted; validity is invariant to them (C18) |

## 2. §10.1 pipeline

| Model element | Pinned clause (line) | Kind | Note |
|---|---|---|---|
| Independent predicate evaluation for every admission | §10.1 step 3 (L2080–2087), SA-09 (L291–305) | SOURCE | never terminated by admission failure |
| Context-dependent resolution prohibited unless `ADMITTED` | §10.1 step 4 (L2088–2104) | SOURCE | no trusted success under non-admitted context |
| Exact independent outcomes retained | §10.1 step 5 preamble (L2112–2114) | SOURCE | “retained” is undefined by the contract (D1) |
| Retention ≠ promotion to check outcome | G6 #21 owner record, D1-C | OWNER | promotion only by an explicit rule |
| `ADMISSION_INCOMPLETE` check aggregation | §10.1 step 5 (L2115–2120), §11.0 (L2307–2313) | SOURCE | independent FAIL → check FAIL; context-dependent with no FAIL → INCOMPLETE; independent checks normal |
| `ADMISSION_FAIL` check aggregation | §10.1 step 5 (L2121–2124), §11.0 (L2314–2316) | SOURCE | context-dependent checks forced FAIL |
| `ADMITTED` aggregation | §10.1 step 5 (L2125–2126), §11.0 (L2317–2319) | SOURCE | normal per-predicate evaluation |
| Cleanup aggregation and claim consistency | §10.1 step 5 condition table (L2127–2144), step 6 (L2145–2163), §11.0 (L2303) | SOURCE | `failed` > `unknown` > `confirmed` |
| `cleanupVerdict` mapping | §10 report table (L1998–2004), §10.1 step 6 (L2145–2163) | SOURCE | PASS→confirmed, INCOMPLETE→unknown, FAIL→failed |
| Step 7 branches | §10.1 step 7 (L2164–2171) | SOURCE | FAIL → INCOMPLETE → PASS guarded by all-PASS + ADMITTED |
| Step 8 serialization/consistency | §10.1 step 8 (L2172–2178) | SOURCE | disagreeing report is invalid and MUST be rejected |
| Execution verdict rules (restated) | §11 verdict rules (L2248–2279) | SOURCE | same three-branch shape; no totalization |
| `ExecutionVerdict` union has no undefined member | §10 type block (L1966–1981) | SOURCE | `'PASS' \| 'FAIL' \| 'INCOMPLETE'` |

## 3. §11.0 predicate dependency matrix

| Model element | Pinned clause (line) | Kind | Note |
|---|---|---|---|
| Per-predicate classification (independent/context-dependent/mixed) | §11.0 intro (L2281–2298) | SOURCE | not all-or-nothing per check |
| §11.1 predicate details, all 11 execution checks | §11.1 (L2329–2386): `contract/1` L2329; `request-binding/1` L2331; `task-binding/1` L2333; `placement/1` L2336; `input-digest/1` L2340; `output-digest/1` L2342; `output-limit/1` L2348; `egress-policy/1` L2358; `lifecycle/1` L2361; `producer-claims/1` L2364; `capabilities/1` L2370 | SOURCE | each check's predicate list and failure semantics |
| `output-digest/1` aggregation | §11.0 row (L2300), §11.3 SA-09 classification (L2443–2457) | SOURCE | independent FAIL earliest row; O-01 N/A if no context predicate; else INCOMPLETE; ADMISSION_FAIL exception “unless no context-dependent predicate applies” |
| `output-limit/1` aggregation | §11.0 row (L2301), §11.1 detail (L2348–2368) | SOURCE | ADMISSION_INCOMPLETE: FAIL else INCOMPLETE; ADMISSION_FAIL: FAIL |
| `capabilities/1` aggregation | §11.0 row (L2302), §11.1 detail (L2370–2386) | SOURCE | ADMISSION_INCOMPLETE: FAIL / INCOMPLETE (egress `reported_only`); ADMISSION_FAIL: FAIL |
| `cleanup/1` aggregation | §11.0 row (L2303), §11.1 detail (L2388–2412) | SOURCE | ADMISSION_INCOMPLETE: FAIL else INCOMPLETE/unknown; ADMISSION_FAIL: FAIL/failed |
| §11.0 aggregation bullets | §11.0 L2305–2319 | SOURCE | non-admitted aggregates; `ADMITTED` has no separate aggregate bullet |
| `ADMITTED` §11.0 layer = `NOT_DEFINED` | absence in §11.0 L2305–2319 | MODEL | the model refuses to invent an admitted §11.0 aggregate; step 7 is the only admitted aggregate |

## 4. §11.3 output-digest precedence

| Model element | Pinned clause (line) | Kind | Note |
|---|---|---|---|
| Top-to-bottom first match | §11.3 (L2420–2423), precedence rules (L2483–2497) | SOURCE | complete enumeration of matching rows |
| O-01 `NOT_APPLICABLE`, “no impact” | §11.3 O-01 (L2461) | SOURCE | the “no impact” cell does not by itself define step-7 behavior under non-admitted context |
| O-16 `PASS` | §11.3 O-16 (L2496) | SOURCE | PASS only when full exact set/metadata/digests and schema validation (if applicable) pass |
| O-16 classification | G6 #21 owner record, D6-PER-PRED | OWNER | predicate-level: no schema ⇒ schema validation N/A; schema required ⇒ context-dependent |
| Overall verdict mapping | §11.3 (L2495–2497) | SOURCE | FAIL→execution FAIL; INCOMPLETE/NOT_EVALUATED→execution INCOMPLETE; PASS/N/A do not by themselves change verdict |

## 5. Owner-selected semantic positions (G6 #21 decision record)

These are **not** normative amendments and are modeled only as an explicitly labeled overlay.

| Position | Where used in G7 | Effect in the model |
|---|---|---|
| D4-A report-level fail-closed | L1/L3 | report FAIL under `ADMISSION_FAIL`; independent results not erased |
| D1-C retention ≠ promotion | witness `recorded_independent_outcome` vs `check_outcome` | independent outcomes recorded; only explicit rules promote |
| D5-YES check PASS may coexist with report FAIL | CP-07 | check-level `output-digest/1 = PASS`, report `FAIL` |
| D8-B2 narrow output-digest exception | CP-04, CP-07, ADMISSION_FAIL domain | exception confined to `output-digest/1`; no generalization to `output-limit/1`, `capabilities/1`, `cleanup/1` |
| D6-PER-PRED O-16 predicate-level | CP-05, CP-06 | schema validation N/A vs context-dependent, per predicate |
| D7-A2 O-01 N/A neutral only in all-checks-PASS | CP-01, WP-C | `NOT_APPLICABLE` stays a check outcome; report aggregate becomes `PASS` only when ADMITTED and all other applicable checks PASS |
| Non-empty execution inventory | CP-10, `require_complete` | empty inventory is invalid; no vacuous PASS |

## 6. Model assumptions (not source)

| Assumption | Why | Consequence if wrong |
|---|---|---|
| Reachability = product of per-check outcome domains | exact cross-check correlations are not derivable without concrete request/receipt bytes | the enumerated set is a superset; “no no-branch state” results remain sound for the true subset, counts are upper bounds |
| Abstract outcome labels (`PASS`/`FAIL`/`INCOMPLETE`/`NOT_EVALUATED`/`NOT_APPLICABLE`) | no concrete payloads modeled | predicate-level records are labels, not byte-level fixtures |
| D7-A2 applied only to a complete inventory | owner record: A2 does not authorize a vacuous PASS; §11 requires the full inventory | without the guard an empty inventory would vacuously PASS (shown in CP-10) |
| `§11.0` layer returns `NOT_DEFINED` for `ADMITTED` | §11.0 has no admitted aggregate bullet | the alternative would invent a rule not in the source |
| Mutation modeled as terminal all-FAIL | §2.1/§10.1 step 4 | mutation timing and partial evidence are abstracted |
| Cleanup outcome varied independently of execution outcomes | cleanup predicates are separate (§11.0) | used only to test verdict invariance |
| Limitation codes only where the source assigns one | §14 open registry | no code is invented for unassigned check-specific failures |
| Counterfactual vectors are synthetic and never aggregated as source-derived | corrective G7-C1; a counterfactual is by definition not a computed source result | only `source_derived_outcomes` feed the top-level aggregation of ADV-04/ADV-05 |
| `valid_inventory` is derived from the §11 inventory rule (exact 12 IDs, N/A only for `output-digest/1` under O-01) | §11 intro (L2184–2200) | an invalid inventory can never be presented as aggregable |
| Witness consistency harness | model check over the §11.0/§11.1 aggregation rules, not a new source clause | 101 assertions over all 16 witnesses |
