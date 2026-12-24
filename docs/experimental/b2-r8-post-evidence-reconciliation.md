# B2 R8-post acceptance evidence reconciliation

**Status:** EVIDENCE RECONCILIATION ONLY · focused test evidence added for three technical gaps · **R8-post remains OPEN**.
**Repository:** `agent-federation/fer-poc`, `main` @ `f1293531abb03e1dc3b6481690074db49834d6d1` (PR #53 merged; B2 implementation PR #52 at `bff2818`).
**Canonical requirements:** `docs/experimental/b2-readiness-package.md` §8.1, R8-post table (`:416`–`:425`); §7 matrix (`:324`–`:390`).
**Evidence inspected:** `tests/experimental/predicates-b2.spec.ts`, `tests/experimental/predicates-boundary.spec.ts`, PR #52 / merge-commit CI and SonarCloud results, PR #52 review state.

This reconciliation does **not** treat the merge of PR #52 as R8-post acceptance. PR #52 merged at `bff2818`; the readiness package still records R8-post as **PENDING**.

---

## 1. Evidence matrix

| Requirement | Evidence location | What the evidence demonstrates | Status |
|---|---|---|---|
| Executed positive and negative B2 fixtures (`B2-T01`–`B2-T27`) | `tests/experimental/predicates-b2.spec.ts:370`–`:528` | All nine predicates have positive and negative fixtures: `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06`; all four confirmed-absence kinds parameterized; destruction/unknown/failed `CL-06` omission covered. | **VERIFIED** |
| Boundary/integration fixtures (`B2-B01`–`B2-B27`) | `tests/experimental/predicates-b2.spec.ts:206`–`:359`, `:553`–`:752`; `tests/experimental/predicates-boundary.spec.ts:117` | B2-B01–B2-B27 are exercised. **B2-B02 missing required field:** `tests/experimental/predicates-b2.spec.ts:266` (`B2-B02: an absent required descriptor field is rejected with shape-invalid`) deletes `descriptorVersion` (`Object.hasOwn` asserted false) and asserts `b2-descriptor-shape-invalid`; existing wrong-type/unknown-field fixtures at `:254` remain intact. | **VERIFIED** |
| M0 integration — `ADMITTED` | `predicates-b2.spec.ts:560` (`B2-B10`), `:590` (`B2-B11`), `:570` (`B2-B14`), `:616` (`B2-B17/B18`) | Projection `required-unavailable`, M0-G1 preservation, cleanup `providerResponsesOnly`, cleanup check ceiling, and the **B2-B17 M0 capabilities/1 check-level ceiling** are exercised. At `:616` the report check `fer.check.capabilities/1` is asserted `not.toBe('PASS')` and `toBe('INCOMPLETE')`; the existing cleanup `INCOMPLETE`/`unknown` ceiling assertion is retained. | **VERIFIED** |
| M0 integration — `ADMISSION_INCOMPLETE` | `predicates-b2.spec.ts:570` (`B2-B15`), `:590` (`B2-B12`) | Cleanup provider-response limitation survives via `providerResponsesOnly`; capabilities M0-G1 limitation drop is observed. | **VERIFIED** |
| M0 integration — `ADMISSION_FAIL` | `predicates-b2.spec.ts:570` (`B2-B16`), `:605` (`B2-B13`) | CA-08 PASS+limitation keeps the B2 limitation and check FAIL; `CL-06` limitation is dropped as documented M0-G3 behavior. | **VERIFIED** |
| Regression suite | PR #52 CI run `51465415574` job `159041003754` (success); merge commit `bff2818` check run `51466136680` (success); local `main` run | On merged `main`: `bun run check` → **556 pass, 2 opt-in skipped, 0 fail**, 1944 expect calls, 35 files. On the PR branch the known pre-existing M2A-08 diff-scope failure was documented (555 pass / 2 skip / 1 fail); it passes on clean `main`. | **VERIFIED** |
| Determinism (`B2-B23`) | `predicates-b2.spec.ts:752` ("evaluation is permutation-invariant…"), `:701` (duplicate providerResponses permutation invariance) | Repeated evaluation with the same input returns deeply equal results; permuted B2 arrays return equal results. | **VERIFIED** |
| Mutation (`B2-B24`) | `tests/experimental/predicates-b2.spec.ts:731` (`B2-B24: evaluation with B2 ingress does not mutate request, receipt, ingress or artifact data`); compare `predicates-boundary.spec.ts:84` | The focused test runs `evaluateIndependentPredicates` with non-null `matchingArtifacts(receipt)` and B2 ingress, snapshots `request`, `receipt`, B2 ingress (`providerResponses` and `destructionObservations`) and artifact `data` before the call, and asserts all four input groups are unchanged afterward. | **VERIFIED** |
| Import-boundary (`B2-B25`) | `predicates-boundary.spec.ts:117` ("predicate modules import only allowlisted specifiers"); source inspection of `b2-ingress.ts`, `b2-canonical.ts` | Test scans all predicate modules, including the new B2 files: allowed specifiers only, no `node:` imports, no provider/registry/clock/network/filesystem module imports; predicate modules passed in `bun test tests/experimental`. | **VERIFIED** |
| Full R8 evidence completed and reviewed before implementation PR merge | PR #52 (`reviews` via GitHub API: none; only Sonar bot comment); merge `bff2818`; `docs/experimental/b2-readiness-package.md:416`–`:425` | PR #52 was merged without a recorded human review or documented R8-post acceptance. The readiness package itself still records R8-post as **PENDING**. Merge of PR #52 is not evidence of acceptance under the task's rules. | **NOT VERIFIED** |

Checks reported for PR #54 head (`d02ffc6`):

- `bun run typecheck` → pass.
- `bun test tests/experimental/predicates-b2.spec.ts` → **39 pass, 0 fail**, 204 expect calls.
- `bun test tests/experimental` → **278 pass, 0 fail**, 1091 expect calls, 11 files.
- `bun run check` → **557 pass, 2 opt-in skipped, 1 fail**, 1912 expect calls across 35 files (560 tests) on the PR #54 branch. The single failure is the pre-existing M2A-08 diff-scope guard on non-MVP changes (working-tree changes outside `src/mvp|tests/mvp|scripts/mvp|docs/mvp`), documented at `b2-readiness-package.md` §7 and `b2-design-audit.md` §2.

Baseline `main` after PR #52: **556 pass, 2 opt-in skipped, 0 fail** (`bun run check`, 1944 expect calls, 35 files).
- PR #52 SonarCloud Quality Gate: passed; 0 new issues / 0 accepted issues / 0 security hotspots. Merge-commit SonarCloud check also succeeded.

---

## 2. Conclusion

**B. Technical evidence gaps 1–3 are closed; R8-post remains insufficient to close solely because human review/acceptance is NOT VERIFIED.**

The three technical gaps are now covered by focused tests:

1. **B2-B24 mutation — VERIFIED.** `tests/experimental/predicates-b2.spec.ts:731` checks full input immutability with non-null artifacts (`request`, `receipt`, B2 ingress, artifact `data`).
2. **B2-B02 missing required field — VERIFIED.** `tests/experimental/predicates-b2.spec.ts:266` removes the required `descriptorVersion` key and asserts `b2-descriptor-shape-invalid`; wrong-type/unknown-field fixtures remain intact.
3. **B2-B17 M0 capabilities ceiling — VERIFIED.** `tests/experimental/predicates-b2.spec.ts:616` asserts the M0 report check `fer.check.capabilities/1` is `INCOMPLETE` (and not `PASS`) while the cleanup ceiling assertion remains.

Remaining requirement:

4. **R8-post evidence review/acceptance is NOT VERIFIED.** PR #52 merged without a recorded human review or documented R8-post acceptance. Owner review and explicit acceptance of the completed evidence are still required; merge alone cannot be treated as acceptance. R8-post is not marked closed or ACCEPTED by this document.

Minor ancillary observation: `docs/experimental/b2-readiness-package.md:324` still says `predicates-b2.spec.ts` contains 36 tests; the suite now contains 39. This should be corrected when the acceptance record is updated.

No production code, contract, M0, B3/C, or predicate changes were made.
