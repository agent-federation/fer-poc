# B2 R8-post acceptance evidence reconciliation

**Status:** OWNER ACCEPTANCE RECORDED · **R8-post ACCEPTED (CLOSED), 2026-12-24** · no code, contract, M0 or runtime change.
**Repository:** `agent-federation/fer-poc`, `main` @ `f7fcf40c5feb3a6a8d8a8a682c0343a8afff9955` (PR #54 merged; B2 implementation PR #52 at `bff2818`; PR #53 reconciliation at `f129353`).
**Canonical requirements:** `docs/experimental/b2-readiness-package.md` §8.1 R8-post table; §7 matrix.
**Evidence inspected:** `tests/experimental/predicates-b2.spec.ts`, `tests/experimental/predicates-boundary.spec.ts`, PR #52 / merge-commit CI and SonarCloud results, PR #54 test evidence and merge state.

This document records the owner acceptance of **2026-12-24**, made after PR #52 and PR #54 were merged. It does **not** treat the merge of PR #52 as automatic acceptance and does not claim that acceptance occurred before PR #52 was merged; the earlier pre-acceptance history is preserved in the evidence rows below.

---

## 1. Evidence matrix

| Requirement | Evidence location | What the evidence demonstrates | Status |
|---|---|---|---|
| Executed positive and negative B2 fixtures (`B2-T01`–`B2-T27`) | `tests/experimental/predicates-b2.spec.ts:370`–`:528` | All nine predicates have positive and negative fixtures: `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06`; all four confirmed-absence kinds parameterized; destruction/unknown/failed `CL-06` omission covered. | **VERIFIED** |
| Boundary/integration fixtures (`B2-B01`–`B2-B27`) | `tests/experimental/predicates-b2.spec.ts:206`–`:359`, `:553`–`:752`; `tests/experimental/predicates-boundary.spec.ts:117` | B2-B01–B2-B27 are exercised. **B2-B02 missing required field:** `tests/experimental/predicates-b2.spec.ts:266` (`B2-B02: an absent required descriptor field is rejected with shape-invalid`) deletes `descriptorVersion` (`Object.hasOwn` asserted false) and asserts `b2-descriptor-shape-invalid`; existing wrong-type/unknown-field fixtures at `:254` remain intact. | **VERIFIED** |
| M0 integration — `ADMITTED` | `predicates-b2.spec.ts:560` (`B2-B10`), `:590` (`B2-B11`), `:570` (`B2-B14`), `:616` (`B2-B17/B18`) | Projection `required-unavailable`, M0-G1 preservation, cleanup `providerResponsesOnly`, cleanup check ceiling, and the **B2-B17 M0 capabilities/1 check-level ceiling** are exercised. At `:616` the report check `fer.check.capabilities/1` is asserted `not.toBe('PASS')` and `toBe('INCOMPLETE')`; the existing cleanup `INCOMPLETE`/`unknown` ceiling assertion is retained. | **VERIFIED** |
| M0 integration — `ADMISSION_INCOMPLETE` | `predicates-b2.spec.ts:570` (`B2-B15`), `:590` (`B2-B12`) | Cleanup provider-response limitation survives via `providerResponsesOnly`; capabilities M0-G1 limitation drop is observed. | **VERIFIED** |
| M0 integration — `ADMISSION_FAIL` | `predicates-b2.spec.ts:570` (`B2-B16`), `:605` (`B2-B13`) | CA-08 PASS+limitation keeps the B2 limitation and check FAIL; `CL-06` limitation is dropped as documented M0-G3 behavior. | **VERIFIED** |
| Regression suite | PR #52 CI run `51465415574` job `159041003754` (success); PR #54 merge `f7fcf40c5feb3a6a8d8a8a682c0343a8afff9955`, workflow run `51470702258` (success) | Post-PR #54 merged `main`: CI workflow run `51470702258` → `bun test`: **558 pass, 2 skip, 0 fail**. Historical baseline after PR #52 merge (`bff2818`) was **556 pass, 2 opt-in skipped, 0 fail**. The known M2A-08 diff-scope failure on modified non-MVP branches remains a separate pre-existing limitation, not a B2 regression. | **VERIFIED** |
| Determinism (`B2-B23`) | `predicates-b2.spec.ts:752` ("evaluation is permutation-invariant…"), `:701` (duplicate providerResponses permutation invariance) | Repeated evaluation with the same input returns deeply equal results; permuted B2 arrays return equal results. | **VERIFIED** |
| Mutation (`B2-B24`) | `tests/experimental/predicates-b2.spec.ts:731` (`B2-B24: evaluation with B2 ingress does not mutate request, receipt, ingress or artifact data`); compare `predicates-boundary.spec.ts:84` | The focused test runs `evaluateIndependentPredicates` with non-null `matchingArtifacts(receipt)` and B2 ingress, snapshots `request`, `receipt`, B2 ingress (`providerResponses` and `destructionObservations`) and artifact `data` before the call, and asserts all four input groups are unchanged afterward. | **VERIFIED** |
| Import-boundary (`B2-B25`) | `predicates-boundary.spec.ts:117` ("predicate modules import only allowlisted specifiers"); source inspection of `b2-ingress.ts`, `b2-canonical.ts` | Test scans all predicate modules, including the new B2 files: allowed specifiers only, no `node:` imports, no provider/registry/clock/network/filesystem module imports; predicate modules passed in `bun test tests/experimental`. | **VERIFIED** |
| Pre-merge R8-post gate: full R8 evidence completed and reviewed before implementation PR merge | PR #52 (`reviews` via GitHub API: none; only Sonar bot comment); merge `bff2818`; PR #54 merge `f7fcf40` | Historical gate outcome: PR #52 merged before full R8-post evidence and owner acceptance; the pre-merge review gate was **NOT MET**. PR #54 supplied the three technical evidence gaps afterward. | **NOT MET** |
| Post-merge Owner Acceptance | **Owner Acceptance, 2026-12-24** (§2 below); PR #52 merge `bff2818`; PR #54 merge `f7fcf40` | On **2026-12-24** the owner explicitly accepted the completed evidence on the merged implementation (`bff2818`) and PR #54 evidence (`f7fcf40`). This is a post-merge acceptance record, not a retroactive claim of pre-merge review. | **ACCEPTED** |

Checks reported for PR #54 head (`d02ffc6`):

- `bun run typecheck` → pass.
- `bun test tests/experimental/predicates-b2.spec.ts` → **39 pass, 0 fail**, 204 expect calls.
- `bun test tests/experimental` → **278 pass, 0 fail**, 1091 expect calls, 11 files.
- `bun run check` → **557 pass, 2 opt-in skipped, 1 fail**, 1912 expect calls across 35 files (560 tests) on the PR #54 branch. The single failure is the pre-existing M2A-08 diff-scope guard on non-MVP changes (working-tree changes outside `src/mvp|tests/mvp|scripts/mvp|docs/mvp`), documented at `b2-readiness-package.md` §7 and `b2-design-audit.md` §2.

Baseline `main` after PR #52: **556 pass, 2 opt-in skipped, 0 fail** (`bun run check`, 1944 expect calls, 35 files).
- PR #52 SonarCloud Quality Gate: passed; 0 new issues / 0 accepted issues / 0 security hotspots. Merge-commit SonarCloud check also succeeded.

---

## 2. Owner Acceptance

**Decision: ACCEPTED.**

**Decision date:** 2026-12-24.

The owner explicitly confirmed acceptance of B2 R8-post based on the merged implementation and evidence:

- **B2 implementation:** PR #52, merge commit `bff281870cbde32a1b24b8e80caafcf4cf014669`.
- **R8-post technical evidence gaps:** PR #54, merge commit `f7fcf40c5feb3a6a8d8a8a682c0343a8afff9955`.

Verified technical gaps on which acceptance is based:

1. **B2-B24 — VERIFIED.** Full input immutability test with non-null artifacts and snapshots of `request`, `receipt`, B2 ingress arrays/objects, and artifact `data` at `tests/experimental/predicates-b2.spec.ts:731`.
2. **B2-B02 — VERIFIED.** Negative fixture removes the required `descriptorVersion` property, asserts its absence (`Object.hasOwn` false), and expects `b2-descriptor-shape-invalid` at `tests/experimental/predicates-b2.spec.ts:266`.
3. **B2-B17 — VERIFIED.** M0 report-level `fer.check.capabilities/1` is asserted `INCOMPLETE` and not `PASS` while preserving the cleanup ceiling assertion at `tests/experimental/predicates-b2.spec.ts:616`.

Evidence and test results are recorded in §1 of this document and in `docs/experimental/b2-readiness-package.md` §8.1. The known M2A-08 diff-scope limitation remains a pre-existing limitation, explicitly distinguished from B2 regressions; it does not affect the owner acceptance.

**R8-post status: ACCEPTED (CLOSED).**

## 3. Conclusion

**R8-post is ACCEPTED (CLOSED) by owner decision dated 2026-12-24.** The three technical evidence gaps are VERIFIED by the focused tests above; the historical pre-merge review gate is **NOT MET** (PR #52 merged before full R8-post evidence and owner acceptance), while the post-merge Owner Acceptance is **ACCEPTED**. The historical record is preserved: PR #52 merged before formal acceptance was recorded, and PR #54 supplied the closing technical evidence afterward.

The test count in `docs/experimental/b2-readiness-package.md` is reconciled from 36 to **39** in this change. The known M2A-08 diff-scope guard limitation remains documented and is not reclassified as a B2 regression.

No production code, tests, contract, M0, B3/C, or predicate changes were made.
