# E1c B2 design audit

**Status:** DESIGN AUDIT ONLY · no B2 Implementation GO · no code, test, contract, M0 or runtime change.
**Repository:** `agent-federation/fer-poc`, `main` @ `344198d47e572fbe020c35eb74b4bf8541de37f8`, working tree clean at audit start.
**Pinned contract:** FER execution contract `v0.2.3.3.11`, pinned at `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE`. Pinned copy `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md`; its sha256 was re-verified during this audit as `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`.
**B1 baseline:** B1 is implemented and merged in `344198d` (PR #47). Its post-merge assurance was closed as PASS WITH LIMITATIONS; that assurance is owner-supplied context and is not recorded in this repository (searched `docs/`, `audits/`, `README.md`).
**Evidence tags:** **[FACT]** verified in the repository or the pinned contract copy; **[ANALYSIS]** the author's reading; **[RECOMMENDATION]** proposal only, not a decision.

---

## 1. Executive verdict

**READY FOR OWNER DECISIONS.**

[ANALYSIS] B2 is source-identifiable: the merged E1c design audit defines it as exactly nine predicates (`CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06`), each traceable to a contract row, and the count is stated explicitly (`docs/experimental/e1c-independent-predicate-design.md:132`, `:379`, `:538`). No B2 predicate is currently implemented: the capability check is a placeholder that defers `CA-01`–`CA-09`, and the cleanup check defers `CL-06` only on one path and never mentions `CL-04`.

[ANALYSIS] The audit is not **BLOCKED**: every open item has concrete alternatives and the inventory itself is settled. It is not **INSUFFICIENT SOURCE EVIDENCE**: the sources establish predicate membership and most semantics; what is missing is (a) the A-stage structural ingress for `ProviderCapabilities` and the relevant `VerificationInput` arrays, and (b) owner answers to the semantic splits recorded in §5. B2 implementation remains blocked until those are resolved, but the audit can hand the owner a complete decision set.

No decision below is taken by this document, and no implementation is authorized.

---

## 2. Source baseline and exact revisions inspected

| Artifact | Revision / state | Role in this audit | Verified |
| --- | --- | --- | --- |
| `agent-federation/fer-poc` `main` | `344198d47e572fbe020c35eb74b4bf8541de37f8` (HEAD, clean at audit start) | Implementation baseline | [FACT] `git rev-parse HEAD` |
| `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md` | pinned copy of contract @ `c10f0fe…` | Canonical contract text for every §/line citation | [FACT] sha256 `97c5bca7…90ef0f6` recomputed |
| `docs/experimental/e1c-independent-predicate-design.md` | merged in PR #43; unchanged on `main` | Canonical B1/B2/B3/C inventory and E1c design | [FACT] §3 counts, §4.2, §8.2 |
| `docs/experimental/e1c-owner-decisions-q1-q2-q9.md` | merged in PR #44/#45 | Accepted `Q1-A`, `Q2-A`; `Q9-B` design direction only | [FACT] header and §3.5 |
| `docs/experimental/b1-readiness-assessment.md` | merged before B1 implementation | B1 scope, M0 gaps, B2 boundary statements | [FACT] §2, §4 |
| `docs/experimental/e1b-receipt-ingress-design-audit.md` | merged in PR #41 | A/B decisions B-1–B-3 and the IC-2/N-6/N-7 ambiguity records | [FACT] §decision tables |
| `src/experimental/predicates/**` | at `344198d` | Current B1 implementation and deferred lists | [FACT] read |
| `src/experimental/fer-evaluator.ts`, `fer-types.ts` | at `344198d` | M0 interfaces, aggregation, limitations | [FACT] read |
| `src/experimental/wire/receipt.ts`, `execution-request.ts` | at `344198d` | Current A-stage validation boundary | [FACT] read |
| `tests/experimental/**` | at `344198d` | B1 coverage of deferred lists and `providerResponsesOnly` | [FACT] grep/read |
| Test baseline (reported run) | `bun run check` (= `bun run typecheck && bun test`, `package.json`) at `344198d`, on `main`, full local checkout, clean working tree, `origin/main`/`main` ref present, no `SANDCOVERY_API_KEY` | Current suite state | [FACT] **519 pass, 2 opt-in skips, 0 fail, 34 files** |

**Test-baseline reconciliation (the 519-pass figure and the recorded M2A-08 failure).** [FACT] The three observations below are the same mechanism under different conditions, not competing results:

- **Reported run (this audit):** `bun run check` (= `bun run typecheck && bun test`) in `/home/zaebee/projects/agent-federation/fer-poc`, on `main` @ `344198d`, full local checkout, clean working tree (no modified or untracked files), `origin/main`/`main` present, no `SANDCOVERY_API_KEY` → **519 pass, 2 opt-in skips (Sandcovery e2e/idempotency), 0 fail**, 34 files.
- **Same document committed on `docs/b2-design-audit`:** `bun run check` → **518 pass, 2 skips, 1 fail**; the only failure is `M2A-08 scope and invariants hold for the M2a branch`. That test diffs `merge-base(origin/main, HEAD)..HEAD` and rejects any path outside `src/mvp/`, `tests/mvp/`, `scripts/mvp/`, `docs/mvp/` (`tests/mvp/m2a-acceptance.spec.ts:227`–`:250`); `docs/experimental/b2-design-audit.md` is outside those prefixes.
- **Recorded in `b1-readiness-assessment.md` §6:** M2A-08 fails whenever the working tree contains changes outside `src/mvp|tests/mvp|scripts/mvp|docs/mvp` relative to local `main`, passes with them stashed, and skips in a shallow CI checkout with no base ref.

[ANALYSIS] M2A-08 is an M2a diff-scope guard, not a regression caused by B2. The 519-pass figure is valid only for a clean tree at the baseline commit; the branch figure is expected for any non-MVP documentation change. Neither result replaces the other.

Not inspected, deliberately: closed PR threads and historical discussions (no concrete contradiction required them), sibling checkouts (the design audit already records that the workspace sibling is not at the pin), and `docs/fer-v0.2.3.3.11-review-package.md` (the contract's normative conformance inventory, T-01–T-127, is **not present in this repository**; see §7).

---

## 3. B2 predicate inventory

### 3.1 Definition and count

[FACT] The E1c design audit defines the slice vocabulary (`docs/experimental/e1c-independent-predicate-design.md:130`) and counts the rows: **94 = 55 B1 + 9 B2 + 5 B3 + 16 C + 4 A-shadowed + 2 A-unimplemented + 3 unresolved** (`:132`). The B2 membership is restated in §4.2 (`:379`, "Needs `VerificationInput` ingress | CA-02–05, CA-07–09, CL-04, CL-06") and §8.2 (`:538`).

[ANALYSIS] The operative B2 membership rule is therefore: *a predicate that needs a structural ingress for data carried outside the current `request`/`receipt`/`artifacts` triple (capability descriptor, provider responses, destruction observations), needs no digest/JCS computation, and needs no admitted `VerifierContext`.* This rule is a reading of the design's slice columns; it is not a new contract rule.

[FACT] No row's slice membership is unresolved: all nine are explicitly labelled B2 in the merged design. What is unresolved is their detailed semantics (§3.3, §5, §8), not their membership.

### 3.2 Inventory of the nine predicates

Columns: **Evaluates** = source-backed condition; **Why B2** = the slice rationale; **Partial in code** = current representation at `344198d`; **Owner decision** = blocking decision in §5; **Expected semantics** = what the source states (predicate level) and, separately, the check-level reading.

| ID | Evaluates (source) | Why B2, not B1/B3/C | Partial in current code | Owner decision | Expected semantics |
| --- | --- | --- | --- | --- | --- |
| **CA-02** | `capabilities.configuration.provider === receipt.actualPlacement.provider` (§11.1 `capabilities/1`; descriptor type §7 `:1076`) | Needs descriptor `D` (only in `VerificationInput`, §9 `:1932`); no digest; no `VerifierContext` | Named only in `DEFERRED_CAPABILITY_PREDICATES` (`src/experimental/predicates/capabilities.ts:20`); not evaluated | B2-D1, B2-D2, B2-D3 | [FACT] violation → `FAIL` (design `:311`). [ANALYSIS] no violation → `PASS`; `capabilities/1` check-level can be `FAIL` or `INCOMPLETE`, never `PASS` in B2 |
| **CA-03** | `capabilities.configuration.slug === receipt.actualPlacement.slug` (§11.1) | Same as CA-02 | Same deferred list | B2-D1, B2-D2, B2-D3 | [FACT] violation → `FAIL` (`:312`). [ANALYSIS] otherwise `PASS` |
| **CA-04** | `capabilities.configuration.providerApiVersion === receipt.actualPlacement.providerApiVersion` (§11.1) | Same as CA-02 | Same deferred list | B2-D1, B2-D2, B2-D3 | [FACT] violation → `FAIL` (`:313`). [ANALYSIS] otherwise `PASS`; non-emptiness of either value is not stated (see U8) |
| **CA-05** | Descriptor `configurationDigest`, **when present**, equals `actualPlacement.configurationDigest` and is present there (§11.1) | Same as CA-02; string equality only, no digest computation | Same deferred list | B2-D1, B2-D2, B2-D3 | [FACT] violation → `FAIL` (`:314`). [ANALYSIS] absent descriptor digest → no constraint; whether that is `PASS` or an omitted predicate is unresolved (U5) |
| **CA-07** | For `request.egress.mode` `deny_all`/`allowlist`: egress `enforced` required; `reported_only` → `INCOMPLETE` + `fer.trust.egress-not-enforced`; `unsupported` → `FAIL` (§7 `:1173`–`:1177`; §11.1) | Needs descriptor `D`; no digest; no context | Same deferred list | B2-D1, B2-D2, B2-D3 | [FACT] `reported_only` → `INCOMPLETE` + limitation; `unsupported` → `FAIL` (`:316`). [ANALYSIS] `enforced` → `PASS`. Under M0 `ADMISSION_INCOMPLETE` the limitation is dropped for this mixed check (M0-G1) |
| **CA-08** | For `request.egress.mode` `allow_all`: `enforced` → `PASS`; `reported_only`/`unsupported` → `PASS` + `fer.trust.egress-not-enforced` (§7; §11.1) | Same as CA-07 | Same deferred list | B2-D1, B2-D2, B2-D3 | [FACT] `reported_only`/`unsupported` → `PASS` + limitation (`:317`). [ANALYSIS] this is a `PASS` carrying a mandatory limitation; M0-G1 can drop it |
| **CA-09** | `ttl.value === 'unsupported'` → `FAIL`; other values are acceptable only if the corresponding deadline is enforced (§7 `:1178`–`:1180`) | Descriptor value predicate is B2; the deadline-enforcement part is listed as "trusted" in the design row (`:318`) | Same deferred list | B2-D4 | [FACT] `unsupported` → `FAIL`. [ANALYSIS] for `provider_enforced`/`fer_enforced`/`both` the source does not define a B2 outcome; a deferred predicate maps to `INCOMPLETE`, never `PASS` |
| **CL-04** | Duplicate `destructionObservations[].observationId` → `cleanup/1` independent `FAIL` + `fer.integrity.destruction-observation-invalid` (§8.1 SA-03 `:1739`; §11.0 `:2303`) | Needs `VerificationInput.destructionObservations`; uniqueness is local, no digest, no context | Not represented anywhere in `src/experimental/predicates/` or tests | B2-D2, B2-D5 | [FACT] duplicate → `FAIL` + `destruction-observation-invalid`; M0 adds `fer.integrity.cleanup-failed` (§8.1 `:1739`–`:1743`). [ANALYSIS] no duplicate → `PASS`; scope is unresolved (unconditional vs destruction-only) |
| **CL-06** | A confirmation whose response bytes/observations come solely from caller-supplied `providerResponses` → evidence `unknown` + `fer.trust.provider-response-unauthenticated` (+ `fer.integrity.cleanup-unconfirmed` from M0) (§8.1 R7-05 `:1698`–`:1705`; §10.1 step 5; §11.0) | Needs `VerificationInput.providerResponses`; §11.0 lists it as context-independent; no digest recomputation (that is CL-08/B3) | `providerResponsesOnly` slot exists in `types.ts:50`, M0 `CleanupEvaluationInput` (`fer-evaluator.ts:138`) and `to-m0.ts:84`; `cleanup.ts:34` defers `CL-06` for non-destruction confirmed evidence. No predicate | B2-D2, B2-D6 | [FACT] condition present → evidence `unknown` + limitation, never confirmed (`:334`; §8.1). [ANALYSIS] independent outcome stays `PASS`; M0 then yields `INCOMPLETE`/unknown. Condition absent → no effect; `PASS` vs `NOT_APPLICABLE` is unresolved (U6) |

Count: **9** [FACT, matching design `:132`/`:379`].

### 3.3 Notes on semantics the source does not settle

- **Check-level `NOT_APPLICABLE` is unavailable for B2.** [FACT] M0 `validateEvaluationInput` permits `NOT_APPLICABLE` only for `output-digest/1` (`src/experimental/fer-evaluator.ts:262`–`:267`), and `combinePredicates` returns it only when it is the sole predicate outcome (`src/experimental/predicates/combine.ts`, final lines). [ANALYSIS] Any "not applicable" B2 predicate must therefore be omitted or represented as `PASS`; it cannot be serialized as `NOT_APPLICABLE`.
- **CA-08 is a `PASS` that carries a mandatory limitation.** [FACT] It follows the same pattern as B1's `PL-04`, `OL-13` and `PC-04`; [ANALYSIS] the M0 limitation-preservation gaps apply to it.
- **CL-06 does not produce an independent outcome.** [FACT] The design row records "evidence `unknown`", not a `CheckOutcome` (`:334`), and §7.1 maps `.providerResponsesOnly` separately (`:452`). [ANALYSIS] it is the only B2 predicate shaped this way, so its "expected result semantics" are evidence-level, not predicate-level.
- **CA-09 straddles B2 and C in one row.** [FACT] The design marks its trust column "none (value) / trusted (deadline)" (`:318`). This audit does not resolve the split (B2-D4).

### 3.4 Boundary rows: nothing reclassified, nothing pulled in

[FACT] B1's inventory is 55 predicates (`docs/experimental/b1-readiness-assessment.md:41`–`:52`, `e1c-independent-predicate-design.md:132`). The B2 rows above were already B2 in the merged design before B1 was implemented; no B1 predicate is moved into B2 by this audit, and B1's implementation does not claim any of them.

The remaining design rows stay outside B2:

| Rows | Design slice | Why not B2 |
| --- | --- | --- |
| `CT-05`, `CA-01` | A-unimplemented (descriptor ingress) | Structural schema, not a B predicate unless B2-D3 decides otherwise |
| `CA-06` | B3 | Needs normalized descriptor + digest computation |
| `CA-10`–`CA-12` | C | Need admitted `VerifierContext` / `verificationTime` / trusted evidence |
| `CL-05`, `CL-08` | B3 | Need digest recomputation |
| `CL-07`, `CL-11` | C | Trusted registry, provenance, policy, visibility |
| `CL-09` | Unresolved (N-7) | No accepted `policyRef` grammar |
| `CL-10` | Unresolved (N-6) | `entryType` A/B classification undecided |
| `CL-01`–`CL-03` | B1 (implemented) | Already in the B1 slice |
| `RB-01`, `OD-13` | B3 | Digest work |
| `OD-05`–`OD-08`, `OD-15`–`OD-16`, `OD-21`–`OD-24`, `OL-15` | C | Trusted context / validators / registry |
| `CT-01`, `RB-03`, `TB-04`, `OL-16` | A-shadowed | Already decided by A |
| `LC-05` | Unresolved | §11.0 names `endReason`; §11.1 states no rule |

[ANALYSIS] This table is the check that B3/C work was not implicitly pulled into B2: the only B2 rows are the nine that need ingress without digest or context.

---

## 4. Dependency and boundary map

| Relationship | Classification | Evidence | What B2 may assume / must not assume |
| --- | --- | --- | --- |
| **B2 ↔ A ingress** (`ProviderCapabilities` + `VerificationInput` subset) | **Required dependency** | [FACT] Design `:323` ("B2 requires a `ProviderCapabilities` ingress first (CA-01)… that is producer structural validation (§10.1 step 1)"); `:538`; contract §9 `:1932` (`VerificationInput` type) and §10.1 step 1 `:2066` (strict schema of `VerificationInput` rejects the whole input) | May assume validated descriptor/evidence values once an A ingress exists. Must not assume any such ingress exists today: `src/experimental` has no `ProviderCapabilities`, `VerificationInput`, `AbsenceResponseEvidence` or `ProviderDestructionObservation` type [FACT, grep]. |
| **B2 ↔ M0** | **Required dependency** (interface), with documented gaps | [FACT] Design §7.1/§7.2 (`:445`–`:465`); B1 readiness §4 (`:98`); `fer-evaluator.ts` `aggregateExecutionCheck`, `aggregateCleanup`, `validateEvaluationInput` | May assume the existing `ExecutionCheckInput`/`CleanupEvaluationInput` slots and unchanged M0. Must not assume M0 preserves non-FAIL limitations under `ADMISSION_INCOMPLETE` (M0-G1), carries `providerResponsesOnly` under `ADMISSION_FAIL` (M0-G3), or can represent undetermined capabilities applicability (Q9-B is design-only; the projection rejection is in force). |
| **B2 ↔ IC-2** | **Explicitly out of scope** | [FACT] Design §2.5 (`:108`) and §12.1 (`:829`); IC-2 concerns receipt `contractVersion` / v0.2.1-shaped payloads. B2 predicates read descriptor and evidence fields, not receipt `contractVersion`. `ProviderCapabilities.descriptorVersion:'0.2'` (§7 `:1076`) is a separate version axis from wire `contractVersion`. | May assume IC-2 is not a B2 input. Must not assert any IC-2 behavior. Interface note only: IC-2's resolution changes whether a v0.2.1-shaped receipt reaches B2 at all (reachability), not what B2 evaluates. |
| **B2 ↔ N-6** | **Explicitly out of scope** for B2 predicate membership | [FACT] Design §12.1 (`:830`); the N-6 carrier is `CL-10` (`registryRef.entryType === 'absence_policy'`), which reads only the receipt and is therefore receipt-only, not B2. Neither `CL-04` nor `CL-06` reads `registryRef.entryType`. | May assume N-6 does not gate the nine predicates. Must not resolve N-6 or claim `CL-10`. Reachability note: N-6=A (structural) would reject some absence evidence before B2; N-6=B would add a predicate outside B2. |
| **B2 ↔ N-7** | **Explicitly out of scope** for B2; the C counterpart remains unresolved | [FACT] Design §12.1 (`:831`); the N-7 carrier is `CL-09` (`policyRef` grammar), receipt-only. `CL-06`'s trusted counterpart (`CL-07`, C) resolves policy evidence by `policyRef` (§8.1 `:1652`), so N-7 blocks C confirmation, not the B2 providerResponses-only determination. | May assume N-7 does not gate the nine predicates. Must not parse `policyRef` or claim `CL-09`. |
| **B2 ↔ B3** | **Optional/conditional dependency** (shared ingress; disjoint predicates) | [FACT] Design §4.2 (`:379`) separates the two groups; `CA-06`, `CL-05`, `CL-08`, `RB-01`, `OD-13` are B3 (`:315`, `:333`, `:336`). | B2 does not depend on B3 to evaluate its nine predicates. If B3 is implemented later it would reuse the same descriptor/destruction observation/provider response ingress, and `CA-06`'s digest preimage depends on B2-D1's normalization answer. Must not assume `capabilities/1` can ever be `PASS` or `cleanup/1` confirmed in B2 alone (B3 and C rows remain). |
| **B2 ↔ C** | **Optional/conditional downstream dependency** (the CA-09 value/deadline split inside it is unresolved) | [FACT] Design `:318` (CA-09 "trusted (deadline)"), `:319`–`:321` (CA-10–12 C), `:335`–`:339` (CL-07/CL-11 C); contract §7 `:1178`–`:1180`; §10.1 steps 4–5 (`:2088`–`:2144`). | B2 can evaluate its context-independent predicates without `VerifierContext`; C is needed only for the trusted/deadline-dependent continuation and full check completion. B2 must not fabricate C evidence: it must not resolve registry/trust/provenance/validators/`verificationTime`, produce `confirmed`, or claim capability success. The CA-09 deadline part and CL-06's trusted counterpart are C interfaces that B2 only assumes. |

---

## 5. Owner-decision register

Each item is a question for the owner. [ANALYSIS] The alternatives and consequences are drawn from the sources; none is selected here. "Blocking" states what cannot proceed without an answer.

### B2-D1 — Descriptor input state and normalization

**Question:** What exactly is the `capabilities` value B2 receives: the raw `ProviderCapabilities` descriptor, or a descriptor with attestation validation/downgrade already applied; and if normalized, who normalizes it, given that attestation validity depends on `verificationTime`?

**Source facts:** [FACT] Contract §9 declares `capabilities: ProviderCapabilities // normalized descriptor (after attestation validation)` (`:1936`); §7 defines normalization (attestation validity, assurance downgrade, canonical scope) using `verificationTime` (`:1123`–`:1165`); §11.0 puts descriptor schema/placement/egress/TTL values in the context-independent column and attestation validity/assurance normalization in the context-dependent column (`:2302`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | B2 receives the raw descriptor; attestation fields are ignored by B2 | Keeps B2 context-free; CA-06/B3 and C must redo normalization; `CA-07`/`CA-08` read raw claim values |
| (b) | Caller supplies an already-normalized descriptor | B2 sees normalized assurance/egress, but the value is context-derived and producer-suppliable; the B/C boundary blurs |
| (c) | Two-phase: B2 applies only time-independent normalization steps, C completes | Requires an exact list of which steps are time-independent; the sources do not provide one |
| (d) | Owner-defined | Unknown |

**Affected:** `CA-02`–`CA-05`, `CA-07`–`CA-09`; also `CA-06` (B3), `CA-10`–`CA-12` (C) and the `capabilityDigest` preimage.
**Blocking:** all B2 capability predicates.

### B2-D2 — `VerificationInput` subset and structural ownership

**Question:** Which `VerificationInput` fields does B2 accept, in what exact shape, and is their strict validation an A structural rejection or a B predicate?

**Source facts:** [FACT] §9 defines `VerificationInput = {request, receipt, artifacts, capabilities, providerResponses, providerBindings, destructionObservations, streamEvidence}` (`:1932`–`:1943`); §10.1 step 1 requires strict-schema parsing of producer-controlled `VerificationInput` and rejects the entire producer input on failure (`:2066`); the E1c design distinguishes a design-local precondition guard (artifacts) from FER structural rejection (`:84`–`:90`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Minimal subset `{capabilities, providerResponses, destructionObservations}` with strict A schemas in the §10.1 step-1 domain | Matches the nine predicates and keeps A/B clean; requires writing new strict schemas (none exist in the repo) |
| (b) | Full contract `VerificationInput` (including request/receipt) with strict A schema | Duplicates already-validated request/receipt and pulls in unused arrays |
| (c) | Minimal subset with a design-local shape guard (B2 entry rejects malformed values like the artifacts guard) | Treats malformed producer input as an E1c input problem; §10.1 step 1 says producer `VerificationInput` failures reject the input |
| (d) | Owner-defined | Unknown |

**Affected:** all nine predicates, the E1c entry-point signature and the error model.
**Blocking:** all B2.

### B2-D3 — Descriptor schema classification (`CT-05` / `CA-01`)

**Question:** Is the `ProviderCapabilities` strict schema an A structural rejection or a context-independent B predicate (owned by `contract/1` or `capabilities/1`)?

**Source facts:** [FACT] The E1c design marks `CT-05` and `CA-01` "A-unimplemented (descriptor ingress)" (`:142` for `CT-05`, `:310` for `CA-01`); §11.0 lists "Strict request/receipt/capability-descriptor schema" under `contract/1`'s context-independent predicates (`:2285`); §10.1 step 1 requires strict schema parsing of `VerificationInput` (`:2066`). These are not obviously the same predicate, and the design does not reconcile them.

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | A structural rejection | Malformed descriptor → no report; `contract/1`/`capabilities/1` never see it |
| (b) | B predicate under `contract/1` | Malformed descriptor → `contract/1 FAIL` |
| (c) | B predicate under `capabilities/1` | Malformed descriptor → `capabilities/1 FAIL` |
| (d) | Split: envelope/shape A, semantic field constraints B | Two owners; needs an exact field split |
| (e) | Owner-defined | Unknown |

**Affected:** `CT-05`, `CA-01`, `CA-02`–`CA-09`, `contract/1`, `capabilities/1`.
**Blocking:** all B2.

### B2-D4 — `CA-09` TTL value versus deadline enforcement

**Question:** For `ttl.value` other than `'unsupported'`, may B2 produce any outcome, or must it defer to C because §7 accepts the value only if the corresponding deadline is enforced?

**Source facts:** [FACT] §7 requires `provider`/`fer`/`both` to have the corresponding deadline enforced, otherwise `FAIL` (`:1178`–`:1180`); §7.1 defines execution-deadline versus cleanup-budget separation (`:1434`–`:1477`); the design marks `CA-09` B2 with "none (value) / trusted (deadline)" (`:318`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | B2 evaluates only `unsupported → FAIL`; other values are deferred (`INCOMPLETE`) until C | `capabilities/1` can never be `PASS` in B2; no invented deadline evidence |
| (b) | B2 evaluates deadline enforcement from context-free request data | Only possible if a source defines such a field/rule; none was found |
| (c) | Move all of `CA-09` to C except the `unsupported` FAIL | Same practical outcome as (a), different ownership label |
| (d) | Owner-defined | Unknown |

**Affected:** `CA-09`, `capabilities/1`.
**Blocking:** `CA-09` only.

### B2-D5 — `CL-04` duplicate-observation scope

**Question:** Does a duplicate `destructionObservations[].observationId` FAIL `cleanup/1` unconditionally, or only when the receipt's evidence is a confirmed destruction (or cites an observation)?

**Source facts:** [FACT] §8.1 SA-03: `verificationInput.destructionObservations` MUST have unique `observationId`; duplicate makes `cleanup/1` FAIL with `fer.integrity.destruction-observation-invalid` + `fer.integrity.cleanup-failed` (`:1739`–`:1743`); §11.0 lists it among context-independent cleanup predicates without qualification (`:2303`); design `CL-04` (`:332`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Unconditional: any duplicate in `destructionObservations` FAILs | Literal §11.0 reading; a duplicate unrelated to the receipt's evidence still fails cleanup |
| (b) | Only when the receipt evidence is `provider_confirmed_destruction` | Narrower; requires a rule the sources do not state |
| (c) | Only when the duplicated observations are cited by the evidence | Narrower still; requires a selection rule |
| (d) | Owner-defined | Unknown |

**Affected:** `CL-04`, `cleanup/1`; interacts with `CL-05` (B3).
**Blocking:** `CL-04`.

### B2-D6 — `CL-06` "solely from providerResponses"

**Question:** What exactly establishes that a confirmation's response bytes/observations come "solely from caller-supplied `providerResponses`"?

**Source facts:** [FACT] §8.1 R7-05 (`:1698`–`:1705`); §10.1 step 5 condition table (`:2126`); §11.0 (`:2303`); design `CL-06` (`:334`). The evidence object carries no source tag, and `providerResponses` entries are `{operation, providerApiVersion, status, bodyBase64}` (§9 `:1925`–`:1930`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Match the confirmation's response bytes to a supplied `providerResponses` entry by operation/API version/status/body; a match means providerResponses-only | Needs a matching rule the sources do not specify (what if both a response entry and a trusted observation exist?) |
| (b) | Require an explicit source binding in `VerificationInput` | Adds data not in the contract shape |
| (c) | Treat every absence-kind confirmation as providerResponses-only in this revision, since no authenticated alternative exists | Conservative, but may mark confirmations that use other evidence |
| (d) | Defer to C | Conflicts with §11.0's context-independent classification of the condition |
| (e) | Owner-defined | Unknown |

**Affected:** `CL-06`, `cleanup/1`, M0-G3 exposure.
**Blocking:** `CL-06`.

### B2-D7 — `capabilities/1` projection with a descriptor available

**Question:** With a descriptor available, does the existing `capability-context-applicability-undetermined` projection rejection remain for unconfirmed cleanup, or is the `Q9-B` M0 representation (or `Q9-A` approximation) a prerequisite for B2?

**Source facts:** [FACT] `to-m0.ts:48`–`:55` rejects the projection whenever cleanup is not confirmed, regardless of descriptor availability; the owner record accepts `Q9-B` as a **design direction only** and preserves the rejection until an M0 change is separately authorized (`e1c-owner-decisions-q1-q2-q9.md` §3.5); this audit makes no M0 change.

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Keep the rejection unchanged; accept that `capabilities/1` cannot be projected for unconfirmed cleanup | Predicate code remains testable at the predicate layer; M0 integration is limited exactly as today |
| (b) | Authorize the `Q9-B` M0 change first | New M0 variant, aggregation and admission semantics; separate scope |
| (c) | Adopt `Q9-A` (`required-unavailable` approximation) | Not accepted; would assert applicability that may not exist |
| (d) | Owner-defined | Unknown |

**Affected:** `capabilities/1` projection, M0.
**Blocking:** M0 integration of `capabilities/1`, not the predicate evaluation itself.

### B2-D8 — M0 limitation preservation (M0-G1 / M0-G3)

**Question:** Are M0-G1 (mixed-check non-FAIL independent limitations dropped under `ADMISSION_INCOMPLETE`) and M0-G3 (`providerResponsesOnly` limitation dropped under `ADMISSION_FAIL`) accepted as documented gaps for B2, or must an M0 fix be authorized first?

**Source facts:** [FACT] `aggregateExecutionCheck` (`fer-evaluator.ts:353`–`:400`) returns `INCOMPLETE` with admission limitations only for a mixed check whose independent outcome is non-FAIL; `aggregateCleanup` (`:443`–`:470`) omits `fer.trust.provider-response-unauthenticated` in the `ADMISSION_FAIL` branch. Design §7.2 records both (`:459`–`:461`); B1 readiness records M0-G3 (`:98`).

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Accept and document the gaps | `CA-07`'s `INCOMPLETE` limitation, `CA-08`'s `PASS` limitation and `CL-06`'s provider-response limitation may be absent from M0 reports; no full §11.0 preservation claim |
| (b) | Authorize an M0 fix | M0 scope change; needs its own design and authorization |
| (c) | Re-slice B2 to contain only predicates whose limitations M0 preserves | Narrows B2; may leave `CA-07`/`CA-08`/`CL-06` out |
| (d) | Owner-defined | Unknown |

**Affected:** `CA-07`, `CA-08`, `CL-06`, M0.
**Blocking:** report-level B2 claims.

### B2-D9 — B2 success ceiling and re-slicing

**Question:** Does the owner accept a B2 slice whose predicates may individually `PASS` but whose `capabilities/1` check can never be `PASS` (`CA-06`/B3 and `CA-10`–`CA-12`/C remain) and whose `cleanup/1` check can never be confirmed (`CL-05`/`CL-08`/B3 and `CL-07`/`CL-11`/C remain), or should B2 be re-sliced or merged?

**Source facts:** [FACT] Design §4.2 (`:379`), §8.2 (`:538`), §3.11/§3.12; B1 readiness `:52`.

| Alternative | Rule | Consequence |
| --- | --- | --- |
| (a) | Accept B2 as a predicate-level slice: individual B2 predicates may `PASS` (including `PASS` with a mandatory limitation, e.g. `CA-08`), while `capabilities/1` and `cleanup/1` cannot claim full completion because B3/C predicates remain deferred (check-level `INCOMPLETE` unless a B2 predicate `FAIL`s) | Scope is precise at both levels; tests must distinguish predicate-level `PASS` from check-level completion and must not assert `capabilities/1` `PASS` or `cleanup/1` confirmed |
| (b) | Merge B2 with B3 | Larger slice; digest/JCS authorization needed |
| (c) | Merge B2 into C | Requires admitted context for predicates that §11.0 calls context-independent |
| (d) | Re-slice by check rather than by input dependency | Different inventory; needs a new design |
| (e) | Owner-defined | Unknown |

**Affected:** all nine predicates and their check-level expectations.
**Blocking:** B2 GO scope.

### 5.1 Ordinary implementation details (not owner semantic decisions)

[ANALYSIS] These should be settled in the B2 implementation design but do not require an owner ruling:

- File layout (`capabilities.ts`, `cleanup.ts`, shared `types.ts`/`combine.ts` reuse).
- Whether deferred IDs are reported through the existing `deferred` array.
- Exact `detail` strings and limitation dedupe.
- Which supplied `VerificationInput` arrays are sorted locally versus required canonical (they are set-like for `CL-04`; `CL-06` matching may care).
- Fixture construction and the exact M0 projection test matrix.

### 5.2 Optional future scope extension (not a decision, not a blocker)

[ANALYSIS] `AdapterConfiguration.egressMode` (§7 `:1070`) has no predicate in §11.1 or the E1c inventory. A consistency rule between it and `request.egress.mode` would be a **new** predicate outside the nine-predicate inventory; it is not required to close B2, and no owner decision is requested for it here.

---

## 6. Implementation-readiness criteria

[RECOMMENDATION] A separate B2 Implementation GO should not be requested until all of the following evidence exists.

| # | Criterion | Required evidence |
| --- | --- | --- |
| R1 | Closed, owner-approved inventory | The nine IDs (or an owner-approved re-slice), each with its contract row and B2 rationale; no additions without an owner record. |
| R2 | Blocking decisions answered | `B2-D1`–`B2-D9` recorded as accepted owner decisions, in a decision record like the Q1/Q2/Q9 record; agent recommendations do not count. |
| R3 | A ingress defined | Exact `ProviderCapabilities` and `VerificationInput`-subset schemas, field lists, strictness, rejection codes, and whether rejection is A (no report) or B (`FAIL`); no B2 predicate receives unvalidated producer values. |
| R4 | Descriptor state contract | Raw versus normalized (or two-phase) decided and documented; the fields B2 reads are listed; C's continuation is explicit. |
| R5 | Per-predicate semantics | For each of the nine: violation outcome, non-violation outcome, mandatory limitation(s), `INCOMPLETE`/deferred behavior, and check-level aggregation. `NOT_APPLICABLE` is explicitly excluded for `capabilities/1` and `cleanup/1` (M0 validation). |
| R6 | M0 compatibility | No M0 change; `capability-context-applicability-undetermined` unchanged; M0-G1/G2/G3 either reproduced by tests as documented gaps or fixed only under a separate authorization; `Q9-B` not implemented. |
| R7 | Contract compatibility | Pinned contract unchanged and non-normative; no digest/JCS; no registry, trust, provenance, validator or `verificationTime` resolution; no IC-2/N-6/N-7 resolution. |
| R8 | Regression and boundary coverage | Existing suite green on a clean tree at `344198d` (519 pass / 2 skips / 0 fail; the M2A-08 diff-scope test fails on any branch carrying non-MVP changes, see §2); at least one positive and one negative fixture per B2 predicate; A/B locks (descriptor rejected at A versus B `FAIL`); duplicate-observation case; `providerResponsesOnly` under `ADMITTED`, `ADMISSION_INCOMPLETE` and `ADMISSION_FAIL`; all three egress modes for `CA-07`/`CA-08`; `CA-09` TTL values; unchanged capabilities projection rejection; determinism and no input mutation. |
| R9 | Explicit exclusions | B3 (`CA-06`, `CL-05`, `CL-08`, `RB-01`, `OD-13`), C (`CA-10`–`CA-12`, `CL-07`, `CL-11`, `OL-15`, `OD-05`–`OD-08`, `OD-15`–`OD-16`, `OD-21`–`OD-24`), unresolved (`LC-05`, `CL-09`, `CL-10`), and any A row not decided in R3 are listed as out of scope. |
| R10 | Owner GO | A separate B2 Implementation GO; this audit does not grant it. |

---

## 7. Explicit non-goals and known limitations

**Non-goals of this audit** (all held):

- No source, test, schema or runtime change.
- No change to the pinned contract or normative claim.
- No B2, B3 or C implementation.
- No M0 change, including the Q9-B direction and the existing `capability-context-applicability-undetermined` rejection.
- No resolution of M0-G1/G2/G3.
- No resolution of IC-2, N-6 or N-7.
- No general architecture redesign.
- No PR, no publication, no GitHub comment.
- B1 completion is not treated as authorization for B2/B3/C.

**Known limitations of this audit:**

1. [FACT] The normative conformance inventory referenced by contract §16 (`docs/fer-v0.2.3.3.11-review-package.md`, T-01–T-127) is not in this repository, so B2 predicates cannot be mapped to T-vectors locally.
2. [FACT] The pin commit `c10f0fe…` is taken from the design documents; only the local pinned copy's sha256 was re-verified here. No sibling checkout at the pin was inspected.
3. [FACT] The B1 post-merge assurance ("PASS WITH LIMITATIONS") is owner-supplied; no repository record of it was found.
4. [ANALYSIS] The B2 count is a design-document fact; the contract itself never uses the B1/B2/B3 slice names. Any disagreement with the contract would surface as an owner decision, not as a silent reclassification.
5. [FACT] No `ProviderCapabilities` or `VerificationInput` type exists in this repository today, so every B2 predicate is currently unreachable from code.

---

## 8. Unresolved questions that cannot be answered from available sources

| ID | Question | Why the sources do not answer it |
| --- | --- | --- |
| U1 | What exact structural shape does `ProviderCapabilities` have in this repository? | The contract declares the type (§7 `:1076`), but no repo schema or ingress exists. |
| U2 | Is `capabilities` at B2 raw or normalized? | §9 says normalized; attestation validity needs `verificationTime`; §11.0 splits the predicates. See B2-D1. |
| U3 | What does "the corresponding deadline is enforced" mean, and where is it evidenced? | §7.1 defines deadline/budget separation, but no `VerificationInput` or `VerifierContext` field was found that records enforcement. See B2-D4. |
| U4 | How is "solely from `providerResponses`" determined? | The evidence object has no source tag and the contract gives no matching algorithm. See B2-D6. |
| U5 | When a descriptor `configurationDigest` is absent, is `CA-05` `PASS`, omitted, or something else? | The design row only defines the "when present" violation; M0 forbids `NOT_APPLICABLE` outside `output-digest/1`. |
| U6 | When the `CL-06` condition is absent, is the predicate `PASS` or `NOT_APPLICABLE`? | The design only records the condition-present effect; M0 forbids check-level `NOT_APPLICABLE` for cleanup. |
| U7 | Is `CL-04` unconditional? | §8.1 states a global uniqueness rule; §11.0 lists it without qualification; the design row gives no scope. See B2-D5. |
| U8 | Must `providerApiVersion` be non-empty for `CA-04`? | Neither §11.1 nor the design states it; the analogous receipt question is design Q8, left unimplemented. Equality of two empty strings would otherwise pass. |
| U9 | Does B2 receive the contract-shaped `VerificationInput` (with `request`/`receipt`) or the repo-shaped separated values? | The repo already separates request and receipt; the contract nests them. See B2-D2. |
| U10 | Which T-vectors cover B2? | The review package is absent from this repository. |
| U11 | What is the exact check-level outcome when a B2 predicate passes but B3/C predicates remain deferred? | The design states per-check expectations only for B1 (§8.1); a B2 check outcome is an inference from deferred ⇒ `INCOMPLETE`. |

`AdapterConfiguration.egressMode` is deliberately not listed: no source defines a predicate for it, and a consistency rule would be an optional future scope extension (§5.2), not a B2 blocker.

---

## 9. Audit completion check

| Completion criterion | Where satisfied |
| --- | --- |
| Every proposed B2 predicate has a traceable source and scope rationale, or is explicitly unresolved | §3.2 (all nine traceable), §5 (unresolved semantics per predicate), §8 |
| No B1 predicate silently reclassified as B2 | §3.4 |
| No B3/C work implicitly pulled into B2 | §3.4 boundary table |
| Dependencies on M0, IC-2, N-6 and N-7 explicit | §4 |
| Every required owner decision phrased as a concrete question | §5 (`B2-D1`–`B2-D9`) |
| No implementation or normative change made | §7; only this local document was written |

**Audit verdict: READY FOR OWNER DECISIONS.** The next owner decisions are `B2-D1`–`B2-D9`. No B2 Implementation GO is implied.
