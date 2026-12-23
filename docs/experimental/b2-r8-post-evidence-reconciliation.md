# B2 R8-post acceptance evidence reconciliation

**Status:** EVIDENCE RECONCILIATION ONLY · no code, test, contract, M0 or runtime change · **R8-post remains OPEN**.
**Repository:** `agent-federation/fer-poc`, `main` @ `bff281870cbde32a1b24b8e80caafcf4cf014669` (PR #52 merged).
**Canonical requirements:** `docs/experimental/b2-readiness-package.md` §8.1, R8-post table (`:416`–`:425`); §7 matrix (`:324`–`:390`).
**Evidence inspected:** `tests/experimental/predicates-b2.spec.ts`, `tests/experimental/predicates-boundary.spec.ts`, PR #52 / merge-commit CI and SonarCloud results, PR #52 review state.

This reconciliation does **not** treat the merge of PR #52 as R8-post acceptance. PR #52 merged at `bff2818`; the readiness package still records R8-post as **PENDING**.

---

## 1. Evidence matrix

| Requirement | Evidence location | What the evidence demonstrates | Status |
|---|---|---|---|
| Executed positive and negative B2 fixtures (`B2-T01`–`B2-T27`) | `tests/experimental/predicates-b2.spec.ts:360`–`:518` | All nine predicates have positive and negative fixtures: `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06`; all four confirmed-absence kinds parameterized; destruction/unknown/failed `CL-06` omission covered. | **VERIFIED** |
| Boundary/integration fixtures (`B2-B01`–`B2-B27`) | `tests/experimental/predicates-b2.spec.ts:205`–`:339`, `:543`–`:750`; `tests/experimental/predicates-boundary.spec.ts:117` | B2-B01, B03–B10, B12–B16, B18–B23, B25–B27 are exercised. **Gap:** B2-B02's "descriptor missing required field" case is claimed by test name at `:253`, but `technical: undefined` creates a wrong-type path rather than an actually missing required key; no test removes a required descriptor field. | **PARTIAL** |
| M0 integration — `ADMITTED` | `predicates-b2.spec.ts:550` (`B2-B10`), `:580` (`B2-B11`), `:560` (`B2-B14`), `:606` (`B2-B17/B18`) | Projection `required-unavailable`, M0-G1 preservation, cleanup `providerResponsesOnly`, and cleanup check ceiling are exercised. **Gap:** for `B2-B17`, `:606` asserts the independent `capabilities` outcome is not `PASS`, but does not assert the M0 report check outcome for `capabilities/1` is never `PASS`. | **PARTIAL** |
| M0 integration — `ADMISSION_INCOMPLETE` | `predicates-b2.spec.ts:560` (`B2-B15`), `:580` (`B2-B12`) | Cleanup provider-response limitation survives via `providerResponsesOnly`; capabilities M0-G1 limitation drop is observed. | **VERIFIED** |
| M0 integration — `ADMISSION_FAIL` | `predicates-b2.spec.ts:560` (`B2-B16`), `:595` (`B2-B13`) | CA-08 PASS+limitation keeps the B2 limitation and check FAIL; `CL-06` limitation is dropped as documented M0-G3 behavior. | **VERIFIED** |
| Regression suite | PR #52 CI run `51465415574` job `159041003754` (success); merge commit `bff2818` check run `51466136680` (success); local `main` run | On merged `main`: `bun run check` → **556 pass, 2 opt-in skipped, 0 fail**, 1944 expect calls, 35 files. On the PR branch the known pre-existing M2A-08 diff-scope failure was documented (555 pass / 2 skip / 1 fail); it passes on clean `main`. | **VERIFIED** |
| Determinism (`B2-B23`) | `predicates-b2.spec.ts:718` ("evaluation is permutation-invariant…"), `:688` (duplicate providerResponses permutation invariance) | Repeated evaluation with the same input returns deeply equal results; permuted B2 arrays return equal results. | **VERIFIED** |
| Mutation (`B2-B24`) | `predicates-b2.spec.ts:718`; compare `predicates-boundary.spec.ts:84` | The B2 test verifies only `b2` arrays remain unchanged and passes `artifacts = null`; it does not snapshot or verify `request`, `receipt`, or artifact `data` with B2 ingress active. The B1 mutation test checks receipt and artifact data but does not use the B2 ingress or snapshot `request`. No executed test covers the full B2-B24 input set (`request`, `receipt`, `b2`, artifacts `data`) together. | **PARTIAL** |
| Import-boundary (`B2-B25`) | `predicates-boundary.spec.ts:117` ("predicate modules import only allowlisted specifiers"); source inspection of `b2-ingress.ts`, `b2-canonical.ts` | Test scans all predicate modules, including the new B2 files: allowed specifiers only, no `node:` imports, no provider/registry/clock/network/filesystem module imports; predicate modules passed in `bun test tests/experimental`. | **VERIFIED** |
| Full R8 evidence completed and reviewed before implementation PR merge | PR #52 (`reviews` via GitHub API: none; only Sonar bot comment); merge `bff2818`; `docs/experimental/b2-readiness-package.md:416`–`:425` | PR #52 was merged without a recorded human review or documented R8-post acceptance. The readiness package itself still records R8-post as **PENDING**. Merge of PR #52 is not evidence of acceptance under the task's rules. | **NOT VERIFIED** |

Current reproducible checks on merged `main`:

- `bun test tests/experimental/predicates-b2.spec.ts` → **37 pass, 0 fail**, 194 expect calls.
- `bun run check` → **556 pass, 2 opt-in skipped, 0 fail**, 1944 expect calls across 35 files.
- PR #52 SonarCloud Quality Gate: passed; 0 new issues / 0 accepted issues / 0 security hotspots. Merge-commit SonarCloud check also succeeded.

---

## 2. Conclusion

**B. Evidence is insufficient to close R8-post.**

Specific gaps and what would close each:

1. **B2-B24 mutation evidence is partial.** Existing tests cover either B1 evaluation inputs or B2 arrays in isolation. Add a focused test running B2 ingress **with non-null artifacts**, snapshotting `request`, `receipt`, B2 ingress arrays/objects, and artifact `data` before and after `evaluateIndependentPredicates`, asserting all remain unchanged.
2. **B2-B02 descriptor missing-required-field fixture is not executed.** Add a negative fixture that removes a required descriptor key (for example `descriptorVersion` or `configuration.provider`) and asserts `b2-descriptor-shape-invalid`; the current `technical: undefined` case exercises wrong typing, not absence.
3. **B2-B17 check-level capabilities ceiling is not directly asserted.** Extend the existing `capabilities and cleanup never falsely complete…` test to assert the M0 report's `fer.check.capabilities/1` outcome is `INCOMPLETE` or `FAIL`, never `PASS` (cleanup's ceiling is already asserted).
4. **R8-post evidence review/acceptance is not recorded.** PR #52 merged without a human review or documented R8-post acceptance. Owner review and explicit acceptance of the completed evidence are still required; merge alone cannot be treated as acceptance.

Minor ancillary observation: `docs/experimental/b2-readiness-package.md:324` still says `predicates-b2.spec.ts` contains 36 tests; the merged suite now contains 37. This should be corrected when the acceptance record is updated.

No documentation patch is proposed while these gaps remain open. No production code, tests, contract, M0, B3/C, or predicates were changed.
