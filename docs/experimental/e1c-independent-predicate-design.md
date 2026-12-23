# E1c design audit — context-independent semantic predicates (B)

**Status:** DESIGN ONLY · no Implementation GO · this document proposes a bounded B-level slice; it changes no code, test, contract or runtime.
**Repo:** `agent-federation/fer-poc` @ `6a950c9` (`main`, E1b merged in PR #42).
**Baseline:** FER execution contract `v0.2.3.3.11`, pinned `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE`.
**Pin evidence:** `audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md` sha256 `97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6`; the E1b design audit records it as byte-identical to `git show c10f0fe:docs/fer-execution-contract-v0.2.3.3.11.md`. The sibling checkout available in this workspace is not at the pinned commit, so this document does not re-verify the pin against it and does not modify it.

---

## 0. Verdict at a glance

| Question | Answer |
| --- | --- |
| What is E1c? | The **B** layer: context-independent semantic predicates over already-validated producer input, producing per-check predicate outcomes for the existing M0 evaluator. |
| How many context-independent predicate obligations were identified? | **69** (55 in the proposed B1 slice, 9 needing a `VerificationInput` ingress, 5 needing digest computation). 16 context-dependent rows are listed only to keep the A/B/C boundary explicit. |
| Can B1 be implemented without changing M0 aggregation, admission semantics, `VerificationReport`, or context-dependent interfaces? | **Yes, mechanically.** B1 feeds the existing `ExecutionCheckInput.independent` / `CleanupEvaluationInput.independent` slots and nothing else. Implementation GO is a separate question: Q1/Q2 (§12.2) are unresolved. |
| Does B1 make M0 fully preserve every §11.0 limitation? | **No.** Three pre-existing M0 aggregation gaps (M0-G1…G3, §7) drop some non-FAIL independent limitations under non-admitted admission. B1 can be implemented without fixing them, but no full §11.0 limitation-preservation claim is possible until a separate M0 change is authorized. |
| Remaining M0 representation gap | `PredicateEvaluation` cannot represent "applicability undetermined". For `capabilities/1` with unconfirmed cleanup, B1 rejects the M0 projection rather than choosing `not-applicable` or `required-unavailable`; see §7.3 and Q9. |
| Are IC-2 and N-6 decided here? | **No.** Both stay explicitly unresolved (§12). |
| Recommendation | **B1 is bounded, but no implementation GO:** Q1/Q2 (§12.2) must be accepted or answered by the owner first, and Q9 before any M0 projection of `capabilities/1`. **HOLD B2** until a `VerificationInput`/capability-descriptor ingress is designed, and **HOLD B3** until a digest/JCS slice is authorized. |

---

## 1. Levels, scope and non-claims

The level vocabulary is inherited from the E1b design audit and is not redefined.

| Level | Meaning | Owner in this design |
| --- | --- | --- |
| **A. Structural validation** | Shape, keys, JSON types, discriminants, required/optional fields, explicit `null`, digest syntax, union pairing. A failure rejects the whole producer input: no report, no verdict. | E1a (`ExecutionRequest`) and E1b (`ExecutionReceipt`), already merged. E1c re-validates nothing. |
| **B. Context-independent semantic predicate** | Deterministic local consistency over validated producer input that yields a check outcome and mandatory limitations. | **E1c** (this document). |
| **C. Context-dependent check** | Needs an admitted `VerifierContext`: registry resolution, trust anchor, provenance, payload binding, policy/status/conformance, validator execution, attestation time, or digest comparison against trusted data. | E2+ (out of scope). |

Rules fixed by this design:

1. E1c consumes only values that an A stage has already validated. It never re-parses wire bytes for `ExecutionRequest` or `ExecutionReceipt`, and it never turns an A rejection into a B `FAIL` (or the reverse).
2. E1c produces **predicate results**, not a `VerificationReport`, not a `verdict`, not a `cleanupVerdict` and not a ledger record. M0 remains the only report constructor.
3. E1c never evaluates or fabricates the context-dependent `PredicateEvaluation` slot.
4. A deferred mandatory predicate yields `INCOMPLETE` (or a design-local `DEFERRED` mapped to `INCOMPLETE`), never `PASS`.
5. E1c is `EXPERIMENTAL / NON-NORMATIVE`; nothing here is a conformance claim against the pinned draft.

---

## 2. Inputs, preconditions and existing interfaces

### 2.1 What E1c consumes

| Input | Type | Origin | Precondition |
| --- | --- | --- | --- |
| `request` | `ValidatedExecutionRequest` | `src/experimental/wire/execution-request.ts` | E1a accepted it (strict schema, path/identifier, limits/defaults, duplicates). |
| `receipt` | `ExecutionReceipt` | `src/experimental/wire/receipt.ts` | E1b accepted it (strict schema + cleanup legality). |
| `artifacts` | `VerificationArtifacts = CollectedArtifact[] \| null` | caller-assembled verifier input (`§9`) | In-memory shape guard only (see §2.3). No provenance or provider authenticity is implied. |

`CollectedArtifact = ArtifactRef & { data: Uint8Array }` is not a wire document; it is an in-memory
verification input. E1c reads `id`, `path`, `digest`, `bytes`, `mediaType` and `data`.

### 2.2 What E1c never consumes

- `VerifierContext` (deployment configuration) in any form: no snapshots, trust anchor, validators or `verificationTime`.
- Registry entries or payloads of any `RegistryEntryType`.
- Trusted stream evidence, destruction observations, provider bindings or provider responses.
- Provider adapters, lifecycle state, ledger records, secrets, network or clock.

These are exactly the C inputs. Their absence is what makes E1c a B stage rather than a half-verifier.

### 2.3 Input preconditions (not FER outcomes)

E1c's public entry point fails closed on caller-contract violations with a design-local
`{ kind: 'rejected', problems }` result. This is **not** the FER structural-rejection domain of
§10.1 step 1 and must never be serialized as a FER outcome.

| Problem code | Condition |
| --- | --- |
| `artifact-shape-invalid` | `artifacts` is neither `null` nor an array of objects carrying `id`/`path`/`mediaType` strings, `digest` matching §3.1 syntax, `bytes` a finite number and `data` a `Uint8Array`. |
| `artifact-value-invalid` | Precondition-level JSON type failure only. Duplicate IDs/paths, a negative/fractional `bytes`, or a metadata mismatch stay **B** predicates (O-07, O-08, OL-08) and are never rejected here. |

Deliberately **not** checked by the precondition guard: duplicates, byte domains, path canonicality,
digest correctness against `data`, or correspondence with `receipt.outputs`. Those are B (or later C)
predicates and moving them into the guard would silently change a semantic outcome into an input
rejection.

### 2.4 Existing M0 interfaces E1c must feed

```ts
// src/experimental/fer-evaluator.ts (unchanged)
type ExecutionCheckInput = {
  id: ExecutionCheckId
  independent: CheckOutcome
  independentLimitations?: readonly Limitation[]
  context: PredicateEvaluation
}

type CleanupEvaluationInput = {
  structural: 'valid' | { invalid: string }
  independent: CheckOutcome
  independentLimitations?: readonly Limitation[]
  evidence?: 'confirmed' | 'unknown' | 'failed'
  evidenceLimitations?: readonly Limitation[]
  providerResponsesOnly?: boolean
  receiptClaim: 'confirmed' | 'unknown' | 'failed'
}
```

E1c fills `independent`, `independentLimitations`, and for cleanup `evidence` only where a B
predicate determines it, plus `receiptClaim`. E1c never fills `context`. `structural` is `'valid'`
because E1b already rejected every invalid receipt.

### 2.5 The `'0.2'` / v0.2.1-shaped payload boundary (IC-2)

E1b's B-2 decision accepts any well-formed `contractVersion` string except the `'0.1'` legacy route;
the `contract/1` predicate judges the value. A receipt labelled `'0.2'` whose payload is
v0.2.1-shaped is **not decided here**:

- E1b's strict schema is the only authorized A behaviour; it may reject the payload for missing
  v0.2.3.3.11 required fields.
- If such a document passes E1b, E1c evaluates only the predicates whose inputs are present. It
  does not synthesize fields and does not assert a `FAIL`/`INCOMPLETE` mapping for the shape.
- §15's "MUST reject them as `FAIL`/`INCOMPLETE`" versus §10.1 step 1's structural rejection remains
  an owner decision. E1c records no new answer.

---

## 3. Predicate inventory

Legend:

- **Inputs:** `R` = `ExecutionRequest`, `K` = `ExecutionReceipt`, `V` = `VerificationInput` subset, `D` = normalized `ProviderCapabilities` descriptor, `C` = admitted `VerifierContext`.
- **Outcome on violation:** the check-level outcome that predicate forces (`FAIL`, `INCOMPLETE`, `NOT_EVALUATED`, `NOT_APPLICABLE`), with the mandatory limitation in the next column.
- **Digest/trust:** `none`, `digest` (needs JCS/SHA-256 or a digest recomputation), `trusted` (needs admitted context/registry/validator), or `digest+trusted`.
- **Slice:** `B1` (proposed), `B2` (needs `VerificationInput` ingress), `B3` (needs digest work), `C`, `A-shadowed` (an A stage already decides it), `A-unimplemented` (A rule with no ingress yet), `unresolved`.

Counts: **94 rows** = 55 B1 + 9 B2 + 5 B3 + 16 C + 4 A-shadowed + 2 A-unimplemented + 3 unresolved.

### 3.1 `contract/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| CT-01 | `request.contractVersion === '0.2'` (§2, §4 step 1, §11.1) | R | `FAIL` | — | none | A-shadowed (E1a rejects) |
| CT-02 | `receipt.contractVersion === '0.2'` (§2, §11.1) | K | `FAIL` | — | none | B1 |
| CT-03 | `receipt.ferVersion` matches `/^\d+\.\d+\.\d+$/` (§2, §11.1) | K | `FAIL` | — | none | B1 |
| CT-04 | `receipt.executionId` / `taskId` / `policyVersion` non-empty (§11.1) | K | `FAIL` | — | none | B1 |
| CT-05 | Capability descriptor strict schema/fields (§11.1; §10.1 step 1) | D | `FAIL` | — | none | A-unimplemented (descriptor ingress) |

Boundary notes:

- `CT-01` is unreachable through the E1a API; it is listed because §11.1 states it, not because E1c can observe it.
- `CT-02` is the B side of B-2: E1b accepts `'0.3'`, `'0.2.1'`, `''`; `contract/1` must `FAIL` them.
- `CT-04` overlaps `task-binding/1` equality, but §11.1 assigns non-emptiness to `contract/1`; each predicate has exactly one owner and the equality stays in `task-binding/1`.

### 3.2 `request-binding/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| RB-01 | `receipt.requestDigest === computeRequestDigest(request)` (§5, §11.1) | R, K | `FAIL` | — | digest | B3 |
| RB-02 | `receipt.policyVersion === request.policyVersion` (§11.1) | R, K | `FAIL` | — | none | B1 |
| RB-03 | `receipt.requestDigest` is a `Digest` (§3.1) | K | (A rejection) | — | none | A-shadowed (E1b) |

`RB-02` is evaluated by the same helper as `TB-03`; §11.1 states the rule in both checks, so both
record it. No limitation is attached.

### 3.3 `task-binding/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| TB-01 | `receipt.executionId === request.executionId` (§11.1) | R, K | `FAIL` | — | none | B1 |
| TB-02 | `receipt.taskId === request.taskId` (§11.1) | R, K | `FAIL` | — | none | B1 |
| TB-03 | `receipt.policyVersion === request.policyVersion` (§11.1) | R, K | `FAIL` | — | none | B1 |
| TB-04 | `receipt.providerExecutionId` non-empty (§3.1, §11.1) | K | `FAIL` | — | none | A-shadowed (B-1: E1b rejects empty) |
| TB-05 | `receipt.actualPlacement.provider` non-empty (§3.3, §11.1) | K | `FAIL` | — | none | B1 |
| TB-06 | `receipt.actualPlacement.slug` non-empty (§3.3, §11.1) | K | `FAIL` | — | none | B1 |

`actualPlacement.providerApiVersion` presence is A (E1b). Its non-emptiness is **not** stated by
the contract and is not invented here. `providerExecutionId` is never compared with request fields
(§11.1).

### 3.4 `placement/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| PL-01 | If `request.placement.providers` is present and non-empty, actual provider is a member (§3.3, §11.1, §4) | R, K | `FAIL` | — | none | B1 |
| PL-02 | If `request.placement.slug` is present, actual slug equals it (§3.3, §11.1) | R, K | `FAIL` | — | none | B1 |
| PL-03 | If `request.placement.configurationDigest` is present, actual digest is present and equal (§3.3, §11.1) | R, K | `FAIL` | — | none | B1 |
| PL-04 | Actual config digest absent and request does not constrain it (§3.3, §11.1) | R, K | `PASS` | `fer.integrity.configuration-unbound` | none | B1 |

An absent or empty `providers` array is "no provider constraint" (§4, §3.3), so PL-01 does not turn
an empty array into an always-failing membership test. `request.placement` absent means all
constraints are absent.

### 3.5 `input-digest/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| ID-01 | Key set of `receipt.inputDigests` equals the request input ID set; no extra and no missing key (§11.1) | R, K | `FAIL` | — | none | B1 |
| ID-02 | Every `receipt.inputDigests[id]` equals the corresponding `request.inputs[].digest` (§11.1) | R, K | `FAIL` | — | none | B1 |

No digest is computed: the request already carries each input digest and the receipt presents its
own value; the predicate is exact string equality.

### 3.6 `output-digest/1`

Rows are listed in §11.3 table order. Under `ADMISSION_INCOMPLETE`, the earliest matching
independent FAIL row wins; under `ADMITTED`, full table order (including C rows) applies.

| ID | §11.3 row | Contract requirement | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OD-01 | O-01 | No output obligation and `artifacts` is `null` or `[]` | R, K, V | `NOT_APPLICABLE` | — | none | B1 |
| OD-02 | O-02 | Duplicate `receipt.outputs[].id` | K | `FAIL` | `fer.integrity.output-duplicate-id` | none | B1 |
| OD-03 | O-02 | Duplicate `receipt.outputs[].path` | K | `FAIL` | `fer.integrity.output-duplicate-path` | none | B1 |
| OD-04 | O-03 | An `expectedOutput.paths` entry is absent from `receipt.outputs` | R, K | `FAIL` | `fer.integrity.expected-output-missing` | none | B1 |
| OD-05 | O-05a | Schema artifact exists but digest differs from `expectedOutput.schema` | C | `FAIL` | `fer.integrity.schema-artifact-digest-mismatch` | trusted | C |
| OD-06 | O-05b | `ValidatorBinding.descriptor.schemaDigest` differs | C | `FAIL` | `fer.integrity.schema-descriptor-mismatch` | trusted | C |
| OD-07 | O-05c | Registry entry digest / snapshot digest / membership fails | C | `FAIL` | `fer.integrity.schema-registry-membership-mismatch` | trusted | C |
| OD-08 | O-05d | Validator binding duplicated/ambiguous or executable binding invalid | C | `FAIL` | `fer.integrity.schema-validator-ambiguous` / `schema-validator-binding-invalid` | trusted | C |
| OD-09 | O-06 | Artifact shares neither ID nor path with any receipt output | V, K | `FAIL` | `fer.integrity.undeclared-artifact` | none | B1 |
| OD-10 | O-07 | Duplicate artifact IDs | V | `FAIL` | `fer.integrity.artifact-duplicate-id` | none | B1 |
| OD-11 | O-07 | Duplicate artifact paths | V | `FAIL` | `fer.integrity.artifact-duplicate-path` | none | B1 |
| OD-12 | O-08 | Corresponding artifact's id/path/bytes/mediaType differs from the receipt output | V, K | `FAIL` | `fer.integrity.artifact-metadata-mismatch` | none | B1 |
| OD-13 | O-09 | Recomputed SHA-256 of artifact bytes differs from the receipt output digest | V, K | `FAIL` | `fer.integrity.output-digest-mismatch` | digest | B3 |
| OD-14 | O-04 | `expectedOutput.schema` present but `expectedOutput.paths` empty/absent | R | `INCOMPLETE` | `fer.integrity.schema-target-undefined` | none | B1 |
| OD-15 | O-05e | Schema artifact missing from trusted snapshot | C | `INCOMPLETE` | `fer.integrity.schema-artifact-unavailable` | trusted | C |
| OD-16 | O-05f | Validator binding missing from `schemaValidators` | C | `INCOMPLETE` | `fer.integrity.schema-validator-missing` | trusted | C |
| OD-17 | O-10 | `artifacts: null` with an output obligation | R, K, V | `NOT_EVALUATED` | `fer.integrity.outputs-not-supplied` | none | B1 |
| OD-18 | O-11 | `artifacts: []` with an output obligation | R, K, V | `INCOMPLETE` | `fer.integrity.outputs-incomplete` | none | B1 |
| OD-19 | O-12 | Supplied artifact ID/path set is a strict subset of the unique receipt output set | V, K | `INCOMPLETE` | `fer.integrity.outputs-incomplete` | none | B1 |
| OD-20 | O-13 parser part | Supplied artifacts whose path is in `expectedOutput.paths`, when `expectedOutput.schema` is present, fail strict UTF-8, JSON parse, duplicate-key or non-finite checks (§11.4) | V, R | `FAIL`; `INCOMPLETE` on an implementation ceiling | `fer.integrity.invalid-utf8` / `invalid-json` / `duplicate-json-key` | none | B1 |
| OD-21 | O-13 schema part | Remote `$ref`, unsupported/unresolved local ref/anchor, invalid schema | C | `FAIL` | `fer.integrity.schema-ref-remote` / `schema-ref-unresolved` / `schema-invalid` | trusted | C |
| OD-22 | O-14 | Schema validator returns `false` | C | `FAIL` | `fer.integrity.schema-validation-failed` | trusted | C |
| OD-23 | O-15 | Validator throws, non-boolean, timeout, abort race, unterminated | C | `FAIL` | `fer.integrity.schema-validator-error` / `schema-validator-timeout` / `schema-validator-unterminated` | trusted | C |
| OD-24 | O-16 | Full exact artifact set, metadata/digests match, schema validation passes | C | `PASS` | — | digest+trusted | C |

B1 selection order (independent rows only): OD-01 → OD-02/03 → OD-04 → OD-09 → OD-10/11 → OD-12 →
OD-14 → OD-17 → OD-18 → OD-19 → OD-20. OD-13 is a deferred independent row: when it would apply,
the independent result is `INCOMPLETE`, never `PASS`.

Consequences recorded, not hidden:

- In B1, `output-digest/1` can be `NOT_APPLICABLE`, `FAIL`, `INCOMPLETE` or `NOT_EVALUATED`, but **never `PASS`** with an output obligation, because O-09 needs digest recomputation.
- O-01 requires knowing `artifacts` is `null`/`[]`; E1c models that explicitly.
- O-13's parser sub-predicate reuses `parseStrictJson` unchanged. Its hard ceilings (64 MiB bytes, depth 256) are an implementation boundary, not a contract rule. Parser-problem mapping: `invalid-utf8` → `invalid-utf8`; `duplicate-key` → `duplicate-json-key`; `invalid-json`, `non-finite-number`, `invalid-unicode-scalar` → `invalid-json` (unpaired surrogates are invalid strings per §5); `depth-exceeded`/`input-too-large` → `INCOMPLETE` with no O-13 limitation, because the contract states no depth/byte ceiling and a false `FAIL` would be worse (recorded as E1C-Q6).
- O-05a–d appear before O-06 in table order. E1c selects among independent rows only; cross-row precedence between C and B rows is not representable in M0 (M0-G2).

### 3.7 `output-limit/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| OL-01 | `outputLimits.maxOutputBytes === request.limits.maxOutputBytes` (§9, §11.0) | R, K | `FAIL` | — | none | B1 |
| OL-02 | `outputLimits.maxStdoutBytes === request.limits.maxStdoutBytes` (resolved default) | R, K | `FAIL` | — | none | B1 |
| OL-03 | `outputLimits.maxStderrBytes === request.limits.maxStderrBytes` (resolved default) | R, K | `FAIL` | — | none | B1 |
| OL-04 | `outputLimits.enforcement !== 'unsupported'` (§9) | K | `FAIL` | — | none | B1 |
| OL-05 | Duplicate receipt output IDs/paths fail before summation (§9) | K | `FAIL` | `fer.integrity.output-duplicate-id` / `output-duplicate-path` | none | B1 |
| OL-06 | `artifactBytes` is a safe non-negative integer and equals the checked sum of unique `receipt.outputs[].bytes` (§9) | K | `FAIL` | — | none | B1 |
| OL-07 | `artifactBytes <= request.limits.maxOutputBytes` (§9) | R, K | `FAIL` | — | none | B1 |
| OL-08 | Every receipt output `bytes` is a non-negative safe integer (§9) | K | `FAIL` | — | none | B1 |
| OL-09 | When an artifact corresponds to an output, `bytes === data.length` (§9, §3.1) | V, K | `FAIL` | — | none | B1 |
| OL-10 | `retainedBytes <= maxStdoutBytes` / `maxStderrBytes` per stream (§9) | R, K | `FAIL` | — | none | B1 |
| OL-11 | `observedBytes >= retainedBytes` per stream (§9) | K | `FAIL` | — | none | B1 |
| OL-12 | `providerTotalBytes`, when present, `>= observedBytes` per stream (§9) | K | `FAIL` | — | none | B1 |
| OL-13 | `completeness.kind === 'adapter_enforced'` proves local truncation (§9) | K | `PASS` | `fer.integrity.stream-truncated` | none | B1 |
| OL-14 | `completeness.kind === 'unknown'` (§9) | K | `INCOMPLETE` | `fer.integrity.stream-completeness-unknown` | none | B1 |
| OL-15 | `completeness.kind === 'provider_reported'`: resolve trusted stream evidence and bind digest/subject/provenance/payload (§9, §11.0) | V, C | `FAIL` / `INCOMPLETE` | `fer.integrity.registry-payload-mismatch` or unknown | trusted | C |
| OL-16 | Malformed local `outputLimits` evidence (§11.0) | K | (A rejection) | — | none | A-shadowed (E1b) |

Boundary notes:

- The **safe-integer/non-negative domain** of `retainedBytes`, `observedBytes` and `providerTotalBytes` is A: E1b's `checkByteCount` rejects explicit `null`, non-numbers, negative, fractional and unsafe values. E1c does not re-own that domain (B-3 decision, §5).
- Range relations (`OL-10`–`OL-12`) and arithmetic (`OL-06`–`OL-08`) remain B under both contract readings and are implemented here.
- `OL-06` is a **checked accumulation**, not a plain `reduce`: after `OL-08` establishes every output `bytes` as a non-negative safe integer, accumulate with `next > Number.MAX_SAFE_INTEGER - sum → FAIL` before adding. `artifactBytes` itself must be a non-negative safe integer. Any overflow, non-safe intermediate sum or non-safe `artifactBytes` yields `output-limit/1 FAIL`; no comparison is made against a rounded float. This implements the §9 "overflowed/unsafe-integer values are `FAIL`" rule.
- `OL-05` is contract-faithful but overlaps O-02: §9 says duplicates are `FAIL` before summation, §11.3 assigns the mandatory codes to O-02. Both checks may be `FAIL`; M0 dedupes identical limitation code+detail. Recorded as E1C-Q5.
- `OL-13`/`OL-14` are local receipt evidence. Provider-reported completeness (`OL-15`) is C. `OL-13`'s `PASS + stream-truncated` is one of the non-FAIL limitations M0 drops under non-admitted admission (M0-G1).

### 3.8 `egress-policy/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| EP-01 | Normalized mode equality between request and receipt (§11.1) | R, K | `FAIL` | — | none | B1 |
| EP-02 | For `allowlist`, destination set equality after sorting (§11.1, §3.1.1) | R, K | `FAIL` | — | none | B1 |

`deny_all`/`allow_all` equality is mode equality (EP-01). Duplicate destinations are already A in both documents.

### 3.9 `lifecycle/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| LC-01 | Terminal status requires `endedAt` (§11.1; all four receipt statuses are terminal) | K | `FAIL` | — | none | B1 |
| LC-02 | `createdAt <= startedAt <= endedAt` whenever the compared timestamps are present (§11.1) | K | `FAIL` | — | none | B1 |
| LC-03 | `status === 'completed'` requires `exitCode` (§11.1) | K | `FAIL` | — | none | B1 |
| LC-04 | `startedAt`/`endedAt` are ISO-8601 with offset (§11.1) | K | `FAIL` | — | none | B1 |
| LC-05 | `endReason` terminal predicate (§11.0 names it; §11.1 defines no rule) | K | unresolved | — | none | unresolved |

`LC-05` is deliberately not implemented: §11.0 lists "endReason" among lifecycle predicates but
§11.1 gives no rule. E1b validates only its string type. No predicate is invented.

### 3.10 `producer-claims/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| PC-01 | Exactly two claims, unique `checkId`, one exit-code and one egress-policy (§3.1, §11.1) | K | `FAIL` | — | none | B1 |
| PC-02 | Exit claim: `exitCode` defined → `PASS` iff `exitCode === 0`, else `FAIL`; `exitCode` undefined → required outcome `NOT_EVALUATED`, anything else `FAIL` (§11.1) | K | `FAIL` | — | none | B1 |
| PC-03 | Egress claim `PASS` iff normalized receipt egress equals the request policy, not the receipt echo (§11.1) | R, K | `FAIL` | — | none | B1 |
| PC-04 | Whenever the exit claim is evaluated, add the consistency-only limitation (§11.1) | K | `PASS` | `fer.trust.producer-claims-consistency-only` | none | B1 |

E1b already rejects unknown `checkId`/`outcome` and a non-2 tuple length; PC-01 owns uniqueness and
one-of-each. The exit claim is never execution proof: PC-04 marks it consistency-only even on
`PASS`. `UNSUPPORTED` cannot satisfy a consistency predicate; it is treated as non-`PASS` (E1C-Q8).

### 3.11 `capabilities/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| CA-01 | Descriptor strict schema/fields (§7, §11.1; §10.1 step 1) | D | (A rejection) | — | none | A-unimplemented (descriptor ingress) |
| CA-02 | `configuration.provider === actualPlacement.provider` (§11.1) | D, K | `FAIL` | — | none | B2 |
| CA-03 | `configuration.slug === actualPlacement.slug` (§11.1) | D, K | `FAIL` | — | none | B2 |
| CA-04 | `configuration.providerApiVersion === actualPlacement.providerApiVersion` (§11.1) | D, K | `FAIL` | — | none | B2 |
| CA-05 | Descriptor `configurationDigest`, when present, equals actual placement and is present there (§11.1) | D, K | `FAIL` | — | none | B2 |
| CA-06 | `capabilityDigest` equality when normalization is context-independent (§3.1, §11.1) | D, K | `FAIL` | — | digest | B3 |
| CA-07 | For `deny_all`/`allowlist`: egress `enforced` required; `reported_only` → `INCOMPLETE`; `unsupported` → `FAIL` (§7, §11.1) | D, R | `INCOMPLETE` / `FAIL` | `fer.trust.egress-not-enforced` | none | B2 |
| CA-08 | For `allow_all`: `reported_only`/`unsupported` → `PASS` + limitation (§7, §11.1) | D, R | `PASS` | `fer.trust.egress-not-enforced` | none | B2 |
| CA-09 | `ttl.value === 'unsupported'` → `FAIL`; other values require deadline enforcement (§7) | D | `FAIL` | — | none (value) / trusted (deadline) | B2 |
| CA-10 | Attestation validity/time/subject/config-digest/scope normalization using `verificationTime` (§7, §11.1) | D, C | `INCOMPLETE` / `FAIL` | `fer.integrity.attestation-not-verified` | trusted | C |
| CA-11 | Normalized assurance and `capabilityDigest` when an attestation is present (§7, §11.1) | D, C | per §7 | per §7 | digest+trusted | C |
| CA-12 | Termination/cleanup assurance compatibility with trusted evidence (§7, §11.1) | D, K, C | `FAIL` / unknown | per §7 | trusted | C |

B2 requires a `ProviderCapabilities` ingress first (CA-01). E1c does not parse the raw descriptor: that is producer structural validation (§10.1 step 1). If B2 is deferred, `capabilities/1` independent is `INCOMPLETE` in B1 with the §14 mandatory limitation `fer.integrity.capability-descriptor-unbound`: an unbound descriptor cannot establish capability success.

### 3.12 `cleanup/1`

| ID | Contract requirement (source) | Inputs | Outcome on violation | Mandatory limitation | Digest/trust | Slice |
| --- | --- | --- | --- | --- | --- | --- |
| CL-01 | Confirmed evidence with `execution_lookup` subject in a receipt (§7, §8.1, §11.0) | K | `FAIL` (independent) | `fer.integrity.cleanup-failed` (added by M0) | none | B1 |
| CL-02 | Valid `FailedEvidence.teardown_failed` → failed (§8.1, §11.0) | K | `FAIL` (independent) | `fer.integrity.cleanup-failed` (added by M0) | none | B1 |
| CL-03 | `UnknownEvidence` kinds (`ambiguous_404`, `insufficient_absence`, `teardown_unknown`, `ownership_unverified`) → unknown (§8.1) | K | evidence `unknown` | `fer.integrity.cleanup-unconfirmed` (added by M0) | none | B1 |
| CL-04 | Duplicate `destructionObservations[].observationId` → `FAIL` (§8.1 SA-03, §11.0) | V | `FAIL` (independent) | `fer.integrity.destruction-observation-invalid` | none | B2 |
| CL-05 | Carried `destructionObservationDigest` mismatch against recomputation over supplied observation fields (§8.1, §11.0) | V, K | `FAIL` (independent) | `fer.integrity.destruction-observation-invalid` | digest | B3 |
| CL-06 | Confirmation whose response bytes/observations come solely from caller-supplied `providerResponses` → unknown (§8.1 R7-05, §10.1 step 5, §11.0) | V, K | evidence `unknown` | `fer.trust.provider-response-unauthenticated` (+ `cleanup-unconfirmed` from M0) | none | B2 |
| CL-07 | Trusted registry policy/shape/schema/conformance/status, provenance, payload binding, responseDigest policy, trusted confirmation (§8.1, §10.1 step 5, §11.0) | V, K, C | `FAIL` / `INCOMPLETE` | per §10.1 table | trusted | C |
| CL-08 | `responseDigest` integrity recomputation (§8.1) | V | `FAIL` / unknown | per §10.1 table | digest | B3 |
| CL-09 | `policyRef` encodes `registryId@version#entryId` (§8.1, N-7) | K | unresolved | — | none | unresolved |
| CL-10 | `registryRef.entryType === 'absence_policy'` for absence evidence (§8.1, N-6) | K | unresolved | — | none | unresolved |
| CL-11 | Lookup/observed absence visibility (`minProbes`, consistency window, ordered observations, policy binding) (§8.1) | V, K, C | unknown | `fer.integrity.policy-unavailable` / `cleanup-unconfirmed` | trusted | C |

Cleanup mapping to M0:

- `CL-01` and `CL-02` set `independent: 'FAIL'`; M0's `aggregateCleanup` then adds
  `cleanup-failed` and forces `cleanupVerdict:'failed'` under every admission. This is the SA-09
  dominance path.
- `CL-03` sets `evidence: 'unknown'`, leaving `independent: 'PASS'`.
- For `ConfirmedEvidence` other than destruction, E1c cannot confirm: `independent` is
  `INCOMPLETE` because `CL-05` (digest) and `CL-07` (trusted) are deferred, and `evidence` stays
  undefined. M0 then yields `INCOMPLETE`/`unknown`; it never reaches step-6 claim consistency.
- `CL-04`/`CL-06` need the `VerificationInput` ingress (B2). `CL-05`/`CL-08` need digest work (B3).
- `CL-09`/`CL-10` stay outside the implementation: N-6/N-7 are unresolved, and N-6 specifically requires a separate owner decision.

---

## 4. Dependency matrix

### 4.1 By input

| Check | `ExecutionRequest` | `ExecutionReceipt` | `VerificationInput` | Capability descriptor | `VerifierContext` |
| --- | --- | --- | --- | --- | --- |
| `contract/1` | CT-01 (A) | CT-02–04 | — | CT-05 (A) | — |
| `request-binding/1` | RB-01, RB-02 | RB-01–03 | — | — | — |
| `task-binding/1` | TB-01–03 | TB-01–06 | — | — | — |
| `placement/1` | PL-01–04 | PL-01–04 | — | — | — |
| `input-digest/1` | ID-01–02 | ID-01–02 | — | — | — |
| `output-digest/1` | OD-01, OD-04, OD-14, OD-17–20 | OD-01–04, OD-09–13, OD-17–19 | OD-09–13, OD-17–20 | — | OD-05–08, OD-15–16, OD-21–24 |
| `output-limit/1` | OL-01–03, OL-07, OL-10 | OL-01–14 | OL-09, OL-15 | — | OL-15 |
| `egress-policy/1` | EP-01–02 | EP-01–02 | — | — | — |
| `lifecycle/1` | — | LC-01–05 | — | — | — |
| `producer-claims/1` | PC-03 | PC-01–04 | — | — | — |
| `capabilities/1` | CA-07–08 | CA-02–06, CA-12 | CA-01–12 (descriptor) | CA-01–12 | CA-10–12 |
| `cleanup/1` | — | CL-01–03 | CL-04–06, CL-08, CL-11 | — | CL-07, CL-11 |

### 4.2 By dependency class

| Class | Predicates | Consequence |
| --- | --- | --- |
| Pure local, no digest, no trust | CT-02–04, RB-02, TB-01–03, TB-05–06, PL-01–04, ID-01–02, OD-01–04, OD-09–12, OD-14, OD-17–20, OL-01–14, EP-01–02, LC-01–04, PC-01–04, CL-01–03 | **B1** |
| Needs `VerificationInput` ingress | CA-02–05, CA-07–09, CL-04, CL-06 | **B2** |
| Needs digest/JCS work | RB-01, OD-13, CA-06, CL-05, CL-08 | **B3** |
| Needs admitted context/registry/validator | OD-05–08, OD-15–16, OD-21–24, OL-15, CA-10–12, CL-07, CL-11 | **C** |
| Already decided by A | CT-01, RB-03, TB-04, OL-16 | shadowed |
| A rule with no ingress yet | CT-05, CA-01 | descriptor ingress |
| No stated rule / unresolved value constraint | LC-05, CL-09, CL-10 | unresolved |

### 4.3 Digest usage, stated exactly

E1c B1 computes **no** SHA-256 and performs **no** JCS. It compares digest *strings* for equality
(`ID-02`, `PL-03`, `CA-05` when descriptor available) and computes byte **lengths** for artifacts
(`OL-09`). No hash-like operation occurs in B1; `OD-20` parses bytes but does not hash them.

---

## 5. Owner decisions B-1/B-2/B-3

These were decided in E1b and are recorded in the merged ingress. E1c **consumes** the decisions and does not reopen them.

| Decision | Recorded resolution (as implemented) | E1c consequence |
| --- | --- | --- |
| **B-1** | Empty `providerExecutionId` is a structural rejection (`provider-execution-id-empty`). `actualPlacement.provider`/`slug` non-emptiness stays a B predicate. | TB-04 is A-shadowed and is not claimed as E1c coverage. TB-05/TB-06 are B1 and must **not** be moved into an ingress guard. |
| **B-2** | Missing/wrong-type `contractVersion` is structural. `'0.1'` routes to the legacy path. Every other well-formed string is accepted structurally and judged by `contract/1`. | CT-02 is B1 and fails `'0.3'`, `'0.2.1'`, `''`. IC-2's v0.2.1-shaped case is untouched. |
| **B-3** | Explicit `null` and non-number JSON types are structural. Negative/fractional/unsafe integers for `providerTotalBytes`/`retainedBytes`/`observedBytes` are structural (`checkByteCount`). Range relations stay B. | OL-10–OL-12 are B1. E1c must not re-classify the safe-integer domain as a predicate. |

No E1c predicate depends on reopening these decisions. If a future reviewer wants a different
boundary, that is a new owner decision and a change to E1b, not a silent E1c choice.

---

## 6. A/B/C boundary locks

Each row is a case where the same value could plausibly be judged at two levels. The lock states what E1c does, and a test in §10 asserts it.

| Case | A behaviour (current) | B behaviour (E1c) | E1c lock |
| --- | --- | --- | --- |
| Empty `receipt.providerExecutionId` | Rejected by E1b | Would be `task-binding/1 FAIL` | A wins; no B test constructs it. |
| `receipt.actualPlacement.provider: ''` | Accepted by E1b | `task-binding/1 FAIL` | B wins; boundary test. |
| `receipt.contractVersion: '0.3'` | Accepted by E1b | `contract/1 FAIL` | B wins; boundary test. |
| `receipt.contractVersion: '0.1'` | Legacy route, no receipt | Not evaluated | A route; E1c unreachable. |
| `contractVersion: '0.2'` with v0.2.1 payload | E1b strict schema decides | Undefined | IC-2: no test asserts an E1c outcome. |
| `providerTotalBytes: -1` / `1.5` / `2**53` | Rejected by E1b | Would be local-domain `FAIL` | A wins; no B test. |
| `providerTotalBytes < observedBytes` | Accepted by E1b | `output-limit/1 FAIL` | B wins; boundary test. |
| `retainedBytes > maxStdoutBytes` | Accepted by E1b | `output-limit/1 FAIL` | B wins; boundary test. |
| `receipt.outputs[].bytes: -1` | Accepted by E1b (plain number) | `output-limit/1 FAIL` (OL-08) | B wins; boundary test. |
| Duplicate receipt output ID/path | Accepted by E1b | O-02 `FAIL` and OL-05 `FAIL` | B wins; boundary test. |
| Confirmed evidence with `execution_lookup` subject | Accepted by E1b | `cleanup/1 FAIL` | B wins; boundary test. |
| Duplicate destruction `observationId` | Accepted by E1b | `cleanup/1 FAIL` | B2; boundary test deferred. |
| Carried destruction digest mismatch | Accepted by E1b | `cleanup/1 FAIL` | B3; deferred. |
| `registryRef.entryType: 'policy_status'` | Accepted by E1b | Not evaluated | N-6 unresolved; no E1c predicate. |
| `policyRef` with no `@version#entry` | Accepted by E1b | Not evaluated | N-7 unresolved. |
| `cleanup: 'not_attempted'` | Rejected by E1b | None | A wins. |
| `receipt.limitations` claiming success | Accepted by E1b | Never read as evidence | E1c ignores producer limitations except as data. |
| `producerClaims` exit claim `PASS` with exit code 7 | Accepted by E1b | `producer-claims/1 FAIL` | B wins. |

---

## 7. M0 mapping and aggregation constraints

### 7.1 Field mapping

| M0 field | E1c source | Notes |
| --- | --- | --- |
| `ExecutionCheckInput.id` | check ID | Exactly the 11 §11 execution IDs, in contract order. |
| `.independent` | combined predicate outcome | FAIL > INCOMPLETE > UNSUPPORTED > NOT_EVALUATED > PASS; deferred ⇒ INCOMPLETE. |
| `.independentLimitations` | predicate limitations | Deduplicated by code+detail, deterministic order. |
| `capabilities/1` independent limitations | `fer.integrity.capability-descriptor-unbound` when descriptor ingress is deferred (§14) | Carried in `ExecutionCheckInput.independentLimitations` for `fer.check.capabilities/1`; M0-G1 drops it under `ADMISSION_INCOMPLETE` because the check is mixed and the outcome is not FAIL. |
| `.context` | **derived applicability, never evaluated** | `required-unavailable` only when a C predicate is identified as applicable; `not-applicable` only when no C predicate can apply. For `capabilities/1` with unconfirmed cleanup the state is undetermined and the projection rejects (no value). Derivation in §7.3. A C stage may later replace it with `evaluated`. |
| `CleanupEvaluationInput.structural` | `'valid'` | E1b guarantees it; E1c never receives an invalid receipt. |
| `.independent` | combined cleanup predicates | CL-01/CL-02 → `FAIL`; CL-03 → `PASS`; confirmed evidence → `INCOMPLETE`. |
| `.independentLimitations` | predicate limitations | M0 adds `cleanup-failed`/`cleanup-unconfirmed`. |
| `.evidence` | `'unknown'` for `UnknownEvidence`; `'failed'` for `teardown_failed`; otherwise undefined | E1c never claims `'confirmed'`; confirmation is C. |
| `.evidenceLimitations` | evidence-level limitations | Empty in B1. |
| `.providerResponsesOnly` | B2 (CL-06) | Not produced in B1. |
| `.receiptClaim` | `receipt.cleanup.cleanup` | Producer claim, never trusted as a result. |

### 7.2 M0 aggregation constraints (recorded, not fixed here)

| ID | Constraint | Evidence | Effect on E1c |
| --- | --- | --- | --- |
| **M0-G1** | `aggregateExecutionCheck` preserves `independentLimitations` for mixed checks under `ADMISSION_INCOMPLETE` only when `independent === 'FAIL'`; for a non-FAIL independent outcome the check becomes `INCOMPLETE` with admission limitations only. | `src/experimental/fer-evaluator.ts`, `ADMISSION_INCOMPLETE` branch | Predicates such as OD-14/17/18/19, OL-13/14 (and CA-07 in B2) carry mandatory limitations on non-FAIL outcomes. E1c preserves them in its own result; an M0 report under `ADMISSION_INCOMPLETE` does not. Full §11.0 limitation preservation through M0 needs a separate M0 change. |
| **M0-G2** | M0 combines `independent` and `context` by outcome rank and concatenates both limitation lists; §11.3 requires the earliest matching table row to win. | `aggregateExecutionCheck`, `combineOutcomes` | Cross-row precedence between a C `FAIL` (e.g., O-05a) and a B `FAIL` (e.g., O-06) is not representable. E1c only guarantees earliest-row selection **within** the independent rows. |
| **M0-G3** | `aggregateCleanup` under `ADMISSION_FAIL` does not carry `providerResponsesOnly`'s `fer.trust.provider-response-unauthenticated`. | `aggregateCleanup`, `ADMISSION_FAIL` branch | B2 limitation may be dropped under admission FAIL. Not a B1 issue. |
| **M0-G4** | `aggregateCleanup` ignores `evidence` under non-admitted admission. | same | E1c must put any determinable cleanup failure into `independent` (CL-01/CL-02) rather than relying on `evidence`. This design does exactly that. |
| **M0-G5** | `validateEvaluationInput` rejects `cleanup.independent === 'PASS'` with no `evidence` under `ADMITTED`. | `validateEvaluationInput` | E1c always supplies `unknown`/`failed` when independent is PASS. |

M0-G1–G3 are pre-existing prototype gaps. E1c does not change M0, and this document does not claim
they are fixed.

### 7.3 Context applicability derived from B1 inputs

`required-unavailable` is not a default. It is set only when the available
`request`/`receipt`/`artifacts` fields identify a context-dependent predicate that applies. The
`capabilities/1` C predicates are **conditional**, not unconditional: attestation predicates depend
on a descriptor attestation being present, and termination/assurance compatibility depends on
confirmed cleanup evidence.

| Check | Applicable C predicate | Derived from | `required-unavailable` when | `not-applicable` when |
| --- | --- | --- | --- | --- |
| `output-digest/1` | O-05a–f, O-13 schema refs, O-14/O-15/O-16 (§11.3/§11.4) | `request.expectedOutput.schema` | schema is present and O-01 does not match | no schema, or O-01 matches |
| `output-limit/1` | Trusted `ProviderStreamEvidence` resolution, digest/subject/provenance/payload binding (§9) | `receipt.outputLimits.stdout/stderr.completeness.kind` | either stream is `provider_reported` | both streams are `adapter_enforced` or `unknown` |
| `capabilities/1` | Termination/cleanup assurance compatibility (§7, §11.1): confirmed evidence needs a compatible termination value and normalized assurance at or above `documented` | `receipt.cleanup.evidence.kind` (no descriptor needed) | receipt cleanup is `confirmed` (any `ConfirmedEvidence` kind) | receipt cleanup is `unknown` or `failed` |
| `capabilities/1` | Attestation validity/time/subject/scope and normalized assurance/`capabilityDigest` (§7, §11.0) | `ProviderCapabilities` descriptor | **B2 only:** a claim carries an attestation whose validity uses `verificationTime` | **B2 only:** no such attestation |

**B1 capability knowledge state.** When cleanup is not confirmed, B1 cannot determine whether an
attestation is present, because there is no descriptor ingress. It therefore cannot truthfully say
either `not-applicable` or `required-unavailable` for the check as a whole. `PredicateEvaluation`
has no "applicability undetermined" state, so B1 does not fabricate one:

- confirmed cleanup → `required-unavailable` (the termination/assurance C predicate definitely applies);
- otherwise → the **M0 projection is not produced**: the adapter returns the input problem
  `capability-context-applicability-undetermined`. The E1c check result itself is still produced:
  `capabilities/1 INCOMPLETE` with `fer.integrity.capability-descriptor-unbound`.

`not-applicable` is never used as an outcome-neutral placeholder. The smallest prerequisite is an
owner decision on the missing state: either accept a documented conservative mapping for
undetermined applicability (the fail-closed candidate is `required-unavailable`, explicitly
labelled as an approximation), or authorize a small M0 extension adding an explicit
"applicability-undetermined" variant to `PredicateEvaluation`. B1 chooses neither; until the
decision, the projection rejects rather than misstates.

No M0 function is changed by this derivation: where it does project, the adapter only fills the
existing `PredicateEvaluation` field with `not-applicable` or `required-unavailable`, never
`evaluated`.

---

## 8. Proposed minimal implementation slice (B1)

### 8.1 In scope

**B1 = the 55 predicates over `request` + `receipt` + `artifacts` that need neither a new `VerificationInput` ingress nor digest computation.**

Check-by-check:

| Check | B1 predicates | Independent outcome in B1 |
| --- | --- | --- |
| `contract/1` | CT-02, CT-03, CT-04 | `FAIL` if any fails; else `INCOMPLETE` (CT-05 descriptor pending) |
| `request-binding/1` | RB-02 | `FAIL` if it fails; else `INCOMPLETE` (RB-01 digest pending) |
| `task-binding/1` | TB-01, TB-02, TB-03, TB-05, TB-06 | `PASS` or `FAIL` |
| `placement/1` | PL-01–PL-04 | `PASS` (possibly with `configuration-unbound`) or `FAIL` |
| `input-digest/1` | ID-01, ID-02 | `PASS` or `FAIL` |
| `output-digest/1` | OD-01–OD-04, OD-09–OD-12, OD-14, OD-17–OD-20 | `NOT_APPLICABLE` (O-01), `FAIL`, `INCOMPLETE` or `NOT_EVALUATED`; never `PASS` with an obligation (O-09 pending) |
| `output-limit/1` | OL-01–OL-14 | `FAIL`, `INCOMPLETE` or `PASS`; provider completeness is C |
| `egress-policy/1` | EP-01, EP-02 | `PASS` or `FAIL` |
| `lifecycle/1` | LC-01–LC-04 | `PASS` or `FAIL` |
| `producer-claims/1` | PC-01–PC-04 | `PASS` (with consistency-only) or `FAIL` |
| `capabilities/1` | none | `INCOMPLETE` + `fer.integrity.capability-descriptor-unbound` (B2/C pending) |
| `cleanup/1` | CL-01–CL-03 | `FAIL` (CL-01/CL-02), `PASS` + evidence `unknown` (CL-03), or `INCOMPLETE` for confirmed evidence (CL-05/C pending) |

The slice is independently testable: every predicate is a pure function of three in-memory values,
and the whole surface runs offline with no credentials. OD-12 and OD-19 are B1 predicates, but the
correspondence and set readings they depend on are Q1/Q2: they are **not** implementation rules
until the owner accepts them, and they block B1 implementation GO.

### 8.2 Explicitly deferred

| Slice | Contents | Why deferred | Prerequisite |
| --- | --- | --- | --- |
| **B2** | CA-02–05, CA-07–09; CL-04, CL-06 | Needs `ProviderCapabilities` and `VerificationInput` fields that have no structural ingress in this repository. | A separate A design/implementation for the descriptor and the `VerificationInput` subset. |
| **B3** | RB-01, OD-13, CA-06, CL-05, CL-08 | Needs §5 canonicalization + JCS + SHA-256 (and §8 digest preimages). | A separately authorized digest/JCS slice. |
| **C (E2+)** | OD-05–08, OD-15–16, OD-21–24, OL-15, CA-10–12, CL-07, CL-11 | Needs admitted `VerifierContext`, registry resolution, validators, provenance and trusted evidence. | The §2.1 admission design. |
| **Unresolved** | LC-05, CL-09, CL-10 | No normative rule (LC-05) or an open owner decision (N-6, N-7). | Owner specification. |

B1 does not depend on B2/B3/C and must not import their types.

---

## 9. Module boundaries and API (proposed, not implemented)

### 9.1 Modules

| File | Contents | Imports allowed |
| --- | --- | --- |
| `src/experimental/predicates/types.ts` | `PredicateId`, `PredicateOutcome`, `PredicateResult`, `IndependentCheckResult`, `IndependentCleanupResult`, `IndependentEvaluationInput/Result`, input problem codes | `../fer-types.ts`; type-only `../fer-evaluator.ts`; `../wire/execution-request.ts`; `../wire/receipt.ts` |
| `src/experimental/predicates/combine.ts` | deterministic predicate precedence (FAIL > INCOMPLETE > UNSUPPORTED > NOT_EVALUATED > PASS; `NOT_APPLICABLE` excluded), limitation dedupe, normalized egress set, timestamp predicate, exact equality helpers | `../fer-types.ts` only |
| `src/experimental/predicates/envelope.ts` | CT, RB-02, TB, PL, ID, EP, LC, PC | `types.ts`, `combine.ts` |
| `src/experimental/predicates/output-limit.ts` | OL-01–OL-14 | `types.ts`, `combine.ts`, `../wire/receipt.ts` |
| `src/experimental/predicates/output-digest.ts` | OD independent rows + §11.3 independent row precedence; `../wire/strict-json.ts` for OD-20 | `types.ts`, `combine.ts`, `../wire/strict-json.ts` |
| `src/experimental/predicates/cleanup.ts` | CL-01–CL-03 and the M0 cleanup projection | `types.ts`, `combine.ts`, `../wire/receipt.ts` |
| `src/experimental/predicates/to-m0.ts` | `toExecutionCheckInputs`, `toCleanupEvaluationInput`: type-only adapters that fill the M0 slots | `../fer-evaluator.ts` (type-only), `../fer-types.ts` |
| `src/experimental/predicates/index.ts` | public surface | all above |

No file may import `fer-evaluator.ts` at runtime. `to-m0.ts` is the only file that names M0 types,
and only as types.

### 9.2 Public API

```ts
import type { CheckOutcome, ExecutionCheckId, Limitation } from '../fer-types.ts'
import type { CleanupEvaluationInput, CleanupEvidenceOutcome, ExecutionCheckInput } from '../fer-evaluator.ts'
import type { ValidatedExecutionRequest } from '../wire/execution-request.ts'
import type { ExecutionReceipt } from '../wire/receipt.ts'

/** Stable predicate IDs from §3 (e.g. 'CT-02'); a closed union in the implementation. */
export type PredicateId = string

/** Design-local predicate outcome. `DEFERRED` is not a FER CheckOutcome. */
export type PredicateOutcome = 'PASS' | 'FAIL' | 'INCOMPLETE' | 'NOT_EVALUATED' | 'NOT_APPLICABLE' | 'DEFERRED'

export type PredicateResult = {
  id: PredicateId
  check: ExecutionCheckId
  outcome: PredicateOutcome
  limitations: readonly Limitation[]
  detail?: string
}

export type IndependentCheckResult = {
  id: ExecutionCheckId
  independent: CheckOutcome
  independentLimitations: readonly Limitation[]
  predicates: readonly PredicateResult[]
}

export type CollectedArtifact = {
  id: string
  path: string
  digest: `sha256:${string}`
  bytes: number
  mediaType: string
  data: Uint8Array
}
export type VerificationArtifacts = readonly CollectedArtifact[] | null

export type IndependentCleanupResult = {
  independent: CheckOutcome
  independentLimitations: readonly Limitation[]
  evidence?: CleanupEvidenceOutcome
  evidenceLimitations?: readonly Limitation[]
  providerResponsesOnly?: boolean
  receiptClaim: CleanupEvidenceOutcome
  predicates: readonly PredicateResult[]
}

export type IndependentEvaluationInput = {
  request: ValidatedExecutionRequest
  receipt: ExecutionReceipt
  artifacts: VerificationArtifacts
}

export type IndependentInputProblem = { code: string; detail: string }
export type IndependentEvaluationResult =
  | { kind: 'rejected'; problems: readonly IndependentInputProblem[] }
  | {
      kind: 'evaluated'
      checks: readonly IndependentCheckResult[]   // exactly 11, §11 order
      cleanup: IndependentCleanupResult
    }

export function evaluateIndependentPredicates(
  input: IndependentEvaluationInput,
): IndependentEvaluationResult

export function toExecutionCheckInputs(
  result: Extract<IndependentEvaluationResult, { kind: 'evaluated' }>,
): ExecutionCheckInput[]

export function toCleanupEvaluationInput(
  result: Extract<IndependentEvaluationResult, { kind: 'evaluated' }>,
): CleanupEvaluationInput
```

Hard API properties:

- no `VerificationReport`, `verdict`, `cleanupVerdict`, ledger or provider type in the result;
- no context outcome is fabricated or evaluated; `toExecutionCheckInputs` derives applicability
  from the available request/receipt fields per §7.3, sets `required-unavailable` only when a
  context-dependent predicate is identified as applicable, and rejects the projection
  (`capability-context-applicability-undetermined`) rather than assigning a value it cannot justify;
- `ok/evaluated` means "B predicates evaluated", never "verified" or "conformant";
- deterministic: no clock, randomness, I/O, mutation of input; repeated calls return equal values;
- deferred predicates are visible as `DEFERRED`, never silently `PASS`.

### 9.3 Precedence inside one check

E1c combines predicate outcomes with the same order M0 uses for verdict purposes:
`FAIL > INCOMPLETE > UNSUPPORTED > NOT_EVALUATED > PASS`. `NOT_APPLICABLE` is not a success value
and is only valid for `output-digest/1` under O-01. `DEFERRED` contributes `INCOMPLETE` to the M0
outcome. No B1 predicate emits `UNSUPPORTED`; the rank is kept so the combination matches M0
exactly. The ranking among `INCOMPLETE`/`UNSUPPORTED`/`NOT_EVALUATED` is an experimental tie-break;
§11 treats them all as non-success. A differential test asserts that E1c's combination agrees with
M0's per-check aggregation on the same predicate outcomes.

---

## 10. Test matrix

All fixtures are hand-authored from the contract, not generated from the implementation. Digests
are the §5.1 example digests or syntactically valid constants; no test computes SHA-256.

### 10.1 Positive cases

| Case | Fixture | Expected |
| --- | --- | --- |
| E1C-P01 | Minimal valid request + receipt with confirmed `provider_confirmed_destruction` evidence + `artifacts:null`, no output obligation | O-01 `NOT_APPLICABLE`; task/placement/input/egress/lifecycle/claims `PASS`; contract/request-binding/capabilities `INCOMPLETE`; cleanup independent `INCOMPLETE` (digest/C pending, no evidence claimed) |
| E1C-P02 | Full artifact set, metadata matches, no schema | O-06–O-08, O-12 none; output-digest `INCOMPLETE` (O-09 deferred) |
| E1C-P03 | `request.placement` absent | placement `PASS` + `configuration-unbound` when actual digest absent |
| E1C-P04 | `request.placement.providers: []` | placement `PASS` (empty means no constraint) |
| E1C-P05 | `request.placement` slug + config digest, actual matches | placement `PASS`, no limitation |
| E1C-P06 | `inputDigests` exactly mirrors request inputs | input-digest `PASS` |
| E1C-P07 | Egress `allowlist` with permuted destination order | egress `PASS` (set equality) |
| E1C-P08 | `status:'completed'`, all timestamps ordered, `exitCode:0` | lifecycle `PASS` |
| E1C-P09 | Exit claim `PASS` with `exitCode:0`, egress claim `PASS` | producer-claims `PASS` + `producer-claims-consistency-only` |
| E1C-P10 | `exitCode` undefined, exit claim `NOT_EVALUATED` | producer-claims `PASS` + consistency-only |
| E1C-P11 | `adapter_enforced` truncation | output-limit `PASS` + `stream-truncated` |
| E1C-P12 | `completeness:'unknown'` | output-limit `INCOMPLETE` + `stream-completeness-unknown` |
| E1C-P13 | `provider_reported`, all local bounds pass | output-limit independent `PASS` (C slot unavailable) |
| E1C-P14 | `artifacts:[]` with an obligation | O-11 `INCOMPLETE` + `outputs-incomplete` |
| E1C-P15 | Unknown evidence `ambiguous_404` | cleanup independent `PASS`, evidence `unknown` |
| E1C-P16 | `teardown_failed` | cleanup independent `FAIL` |
| E1C-P17 | Confirmed evidence `documented_absent` (no provider responses) | cleanup independent `INCOMPLETE`, no evidence claimed |
| E1C-P18 | Descriptor ingress deferred | `capabilities/1` independent `INCOMPLETE` + `fer.integrity.capability-descriptor-unbound` |
| E1C-P19 | `output-limit/1` with `provider_reported` completeness, local predicates pass | independent `PASS`; derived context `required-unavailable` |
| E1C-P20 | `output-limit/1` with both streams `adapter_enforced`/`unknown` | independent `PASS`/`INCOMPLETE`; derived context `not-applicable` |
| E1C-P21 | `output-digest/1` no schema, full artifact set | independent `INCOMPLETE` (O-09); derived context `not-applicable` |
| E1C-P22 | `output-digest/1` schema and paths present, full artifact set | independent `INCOMPLETE` (O-09); derived context `required-unavailable` |

### 10.2 Negative cases (one per predicate group)

| Case | Predicate | Fixture delta | Expected |
| --- | --- | --- | --- |
| E1C-N-CT01 | CT-02 | `receipt.contractVersion:'0.3'` (E1b-accepted) | contract `FAIL` |
| E1C-N-CT02 | CT-03 | `ferVersion:'0.2'` | contract `FAIL` |
| E1C-N-CT03 | CT-04 | `receipt.taskId:''` | contract `FAIL` |
| E1C-N-RB01 | RB-02 | receipt `policyVersion` differs | request-binding `FAIL` |
| E1C-N-TB01 | TB-01 | receipt `executionId` differs | task-binding `FAIL` |
| E1C-N-TB02 | TB-02 | receipt `taskId` differs | task-binding `FAIL` |
| E1C-N-TB03 | TB-03 | receipt `policyVersion` differs | task-binding `FAIL` |
| E1C-N-TB04 | TB-05 | `actualPlacement.provider:''` | task-binding `FAIL` |
| E1C-N-TB05 | TB-06 | `actualPlacement.slug:''` | task-binding `FAIL` |
| E1C-N-PL01 | PL-01 | providers `['e2b']`, actual `sandcovery` | placement `FAIL` |
| E1C-N-PL02 | PL-02 | request slug differs | placement `FAIL` |
| E1C-N-PL03 | PL-03 | request config digest present, actual absent | placement `FAIL` |
| E1C-N-ID01 | ID-01 | `inputDigests` has an extra/missing key | input-digest `FAIL` |
| E1C-N-ID02 | ID-02 | a digest value differs | input-digest `FAIL` |
| E1C-N-OD01 | OD-02 | duplicate receipt output ID | O-02 `FAIL` + `output-duplicate-id` |
| E1C-N-OD02 | OD-03 | duplicate receipt output path | O-02 `FAIL` + `output-duplicate-path` |
| E1C-N-OD03 | OD-04 | expected path missing | O-03 `FAIL` + `expected-output-missing` |
| E1C-N-OD04 | OD-09 | artifact matches no output | O-06 `FAIL` + `undeclared-artifact` |
| E1C-N-OD05 | OD-10/11 | duplicate artifact ID/path | O-07 `FAIL` + matching code |
| E1C-N-OD06 | OD-12 | artifact `mediaType` differs | O-08 `FAIL` + `artifact-metadata-mismatch` |
| E1C-N-OD07 | OD-14 | schema present, paths absent | O-04 `INCOMPLETE` + `schema-target-undefined` |
| E1C-N-OD08 | OD-17 | `artifacts:null` with obligation | O-10 `NOT_EVALUATED` + `outputs-not-supplied` |
| E1C-N-OD09 | OD-19 | one of two outputs supplied | O-12 `INCOMPLETE` + `outputs-incomplete` |
| E1C-N-OD10 | OD-20 | schema-target artifact with invalid UTF-8 | O-13 `FAIL` + `invalid-utf8` |
| E1C-N-OD11 | OD-20 | schema-target artifact with duplicate key | O-13 `FAIL` + `duplicate-json-key` |
| E1C-N-OD12 | OD-20 | schema-target artifact with non-finite number | O-13 `FAIL` + `invalid-json` |
| E1C-N-OL01 | OL-01 | receipt `maxOutputBytes` differs | output-limit `FAIL` |
| E1C-N-OL02 | OL-02/03 | log budget maxima differ | output-limit `FAIL` |
| E1C-N-OL03 | OL-04 | `enforcement:'unsupported'` | output-limit `FAIL` |
| E1C-N-OL04 | OL-06 | `artifactBytes` ≠ sum | output-limit `FAIL` |
| E1C-N-OL05 | OL-07 | `artifactBytes > maxOutputBytes` | output-limit `FAIL` |
| E1C-N-OL06 | OL-08 | output `bytes:-1` (E1b-accepted) | output-limit `FAIL` |
| E1C-N-OL07 | OL-09 | artifact `bytes` ≠ `data.length` | output-limit `FAIL` |
| E1C-N-OL08 | OL-10 | `retainedBytes > maxStdoutBytes` | output-limit `FAIL` |
| E1C-N-OL09 | OL-11 | `observedBytes < retainedBytes` | output-limit `FAIL` |
| E1C-N-OL10 | OL-12 | `providerTotalBytes < observedBytes` | output-limit `FAIL` |
| E1C-N-OL11 | OL-06 | two outputs with `bytes: Number.MAX_SAFE_INTEGER - 1` and `bytes: 2` (each a safe integer), `artifactBytes` set to the rounded float sum | output-limit `FAIL`; the checked accumulation never compares against a rounded sum |
| E1C-N-EP01 | EP-01 | receipt egress mode differs | egress `FAIL` |
| E1C-N-EP02 | EP-02 | allowlist destination differs | egress `FAIL` |
| E1C-N-LC01 | LC-01 | terminal status without `endedAt` | lifecycle `FAIL` |
| E1C-N-LC02 | LC-02 | `startedAt > endedAt` | lifecycle `FAIL` |
| E1C-N-LC03 | LC-03 | `completed` without `exitCode` | lifecycle `FAIL` |
| E1C-N-LC04 | LC-04 | `startedAt:'2026-01-01'` (no time/offset) | lifecycle `FAIL` |
| E1C-N-PC01 | PC-01 | duplicate exit claims | producer-claims `FAIL` |
| E1C-N-PC02 | PC-02 | exit claim `PASS` with `exitCode:7` | producer-claims `FAIL` |
| E1C-N-PC03 | PC-02 | `exitCode` absent, exit claim `PASS` | producer-claims `FAIL` |
| E1C-N-PC04 | PC-03 | egress claim `PASS`, receipt egress ≠ request | producer-claims `FAIL` (not merely receipt echo) |
| E1C-N-CL01 | CL-01 | confirmed evidence with `execution_lookup` | cleanup independent `FAIL` |
| E1C-N-CL02 | CL-02 | `teardown_failed` | cleanup independent `FAIL` |

### 10.3 Boundary-lock cases

| Case | Asserts |
| --- | --- |
| E1C-B01 | `providerExecutionId:''` is rejected by `validateExecutionReceipt`; E1c is never called (B-1 lock). |
| E1C-B02 | `providerTotalBytes:-1`/`1.5`/unsafe is rejected by E1b; E1c never sees it (B-3 lock). |
| E1C-B03 | `retainedBytes:-1` and `observedBytes:-1` are rejected by E1b (B-3 lock). |
| E1C-B04 | `contractVersion:'0.3'` is accepted by E1b and then `contract/1 FAIL` (B-2 lock). |
| E1C-B05 | `contractVersion:'0.1'` returns the legacy route and no E1c call (B-2 lock). |
| E1C-B06 | `actualPlacement.provider:''` is accepted by E1b and `task-binding/1 FAIL` (B-1 lock). |
| E1C-B07 | `registryRef.entryType:'policy_status'` is accepted by E1b and produces no E1c predicate (N-6 lock). |
| E1C-B08 | A v0.2.1-shaped payload labelled `'0.2'` has no asserted E1c outcome (IC-2 lock). |
| E1C-B09 | Duplicate receipt output IDs are accepted by E1b and produce O-02 + OL-05 `FAIL`. |
| E1C-B10 | A confirmed `execution_lookup` subject is accepted by E1b and produces `cleanup/1 FAIL`. |
| E1C-B11 | `receipt.limitations` claiming success never changes an E1c outcome. |
| E1C-B12 | A deferred predicate (O-09) yields `INCOMPLETE`, never `PASS`. |

### 10.4 M0 integration cases

These cases call the existing `aggregateExecutionCheck`/`aggregateCleanup`/`evaluate` unchanged; no M0 function is modified.

| Case | Admission | Check state (E1c result) | Derived context (§7.3) | Expected outcome |
| --- | --- | --- | --- | --- |
| E1C-M01 | any | `toExecutionCheckInputs` on a B1 result | per §7.3 | exactly 11 checks in §11 order, valid outcomes, context never `evaluated` |
| E1C-M02 | ADMITTED | output-limit `provider_reported`, local `PASS` | required-unavailable | check `INCOMPLETE` |
| E1C-M03 | ADMITTED | output-limit `adapter_enforced`, local `PASS` + `stream-truncated` | not-applicable | check `PASS` + `stream-truncated` |
| E1C-M04 | ADMITTED | output-limit `unknown` completeness, independent `INCOMPLETE` + `stream-completeness-unknown` | not-applicable | check `INCOMPLETE` + limitation |
| E1C-M05 | ADMITTED | output-digest schema present, independent `INCOMPLETE` (O-09) | required-unavailable | check `INCOMPLETE` |
| E1C-M06 | ADMITTED | output-digest no schema, independent `INCOMPLETE` (O-09) | not-applicable | check `INCOMPLETE`, no context limitation |
| E1C-M07 | ADMISSION_INCOMPLETE | output-limit `adapter_enforced`, local `PASS` + `stream-truncated` | not-applicable | check `INCOMPLETE` + admission limitation; `stream-truncated` dropped by M0-G1 (documented gap) |
| E1C-M08 | ADMISSION_INCOMPLETE | output-limit `provider_reported`, local `PASS` | required-unavailable | check `INCOMPLETE` + admission limitation |
| E1C-M09 | ADMISSION_INCOMPLETE | output-limit independent `FAIL` | either | check `FAIL` + independent FAIL limitation + admission limitation |
| E1C-M10 | ADMISSION_FAIL | output-digest O-01 | not-applicable | check `NOT_APPLICABLE` (D8-B2 narrow exception) |
| E1C-M11 | ADMISSION_FAIL | output-digest schema present, independent `INCOMPLETE` | required-unavailable | check `FAIL` (context-dependent part forced) |
| E1C-M12 | ADMISSION_FAIL | output-limit `adapter_enforced`, local `PASS` + `stream-truncated` | not-applicable | check `FAIL`; independent/context/admission limitations retained |
| E1C-M13 | ADMITTED | full B1 result with confirmed cleanup evidence (contract/request-binding/output-digest/capabilities/cleanup `INCOMPLETE`) | per §7.3 | report `INCOMPLETE`; `cleanupVerdict:'unknown'` |
| E1C-M14 | ADMISSION_INCOMPLETE | full B1 result with confirmed cleanup and one independent `FAIL` (e.g. task-binding) | per §7.3 | report `FAIL` |
| E1C-M15 | ADMISSION_FAIL | full B1 result with confirmed cleanup | per §7.3 | report `FAIL`; `cleanupVerdict:'failed'` |
| E1C-M16 | ADMITTED | cleanup confirmed evidence, independent `INCOMPLETE` | n/a (cleanup has no `PredicateEvaluation`) | `cleanup/1 INCOMPLETE`, `cleanupVerdict:'unknown'`, never `confirmed` |
| E1C-M17 | any | cleanup independent `FAIL` | n/a | `cleanupVerdict:'failed'` |
| E1C-M18 | ADMITTED | cleanup confirmed; capabilities `INCOMPLETE` + `capability-descriptor-unbound` | required-unavailable | check `INCOMPLETE`; report limitations contains `fer.integrity.capability-descriptor-unbound` |
| E1C-M19 | ADMISSION_INCOMPLETE | cleanup confirmed; capabilities `INCOMPLETE` + `capability-descriptor-unbound` | required-unavailable | check `INCOMPLETE` + admission limitation; descriptor-unbound dropped (M0-G1), documented gap |
| E1C-M20 | ADMITTED | cleanup unknown; capabilities `INCOMPLETE` + `capability-descriptor-unbound` | undetermined | projection rejected: `capability-context-applicability-undetermined`; no M0 call and no fabricated `not-applicable` |

### 10.5 Determinism and boundary tests

| Case | Asserts |
| --- | --- |
| E1C-D01 | Repeated calls on the same input return deeply equal results. |
| E1C-D02 | The input objects (including artifact `data`) are not mutated. |
| E1C-D03 | Permuting receipt output/artifact arrays changes no predicate result (set semantics where the contract says set; duplicates are separately detected). |
| E1C-D04 | Every limitation code emitted is either a §14 known code or matches `^fer\.[a-z0-9.-]+$`. |
| E1C-D05 | The source import graph of `src/experimental/predicates/**` contains only allowlisted specifiers (§13). |
| E1C-D06 | No `Date.now`, `new Date()` without an argument, `Math.random`, `crypto`, `node:fs`, network or provider reference appears in the predicates tree. |

---

## 11. Explicit exclusions

- No implementation in this change: this document only.
- No change to M0 (`fer-evaluator.ts`), `VerificationReport`, admission semantics, `fer-report.ts`, `fer-types.ts` or existing context-dependent interfaces.
- No contract change and no pinned-contract edit.
- No digest or JCS implementation (`requestDigest`, `receiptDigest`, `reportDigest`, `entryDigest`, `registryDigest`, `contextDigest`, `policyDigest`, `responseShapeDigest`, `artifactDigest`, `responseDigest`, `destructionObservationDigest`, `capabilityDigest`).
- No registry, trust anchor, provenance, governance, absence-policy, response-shape or validator implementation.
- No cryptographic operation, key handling, signature or issuer trust.
- No scheduling, lifecycle orchestration, provider integration, Sandcovery/E2B call, PAP/DSH/federation work or deployment.
- No v0.1 verifier/contract change and no legacy-path work.
- No resolution of IC-2, N-6 or N-7.
- No new owner decision: the open items in §12 are recommendations for review, not decisions taken here.

---

## 12. Unresolved ambiguities and owner decisions

### 12.1 Contract-level, explicitly unresolved

| ID | Ambiguity | Contract evidence | Status |
| --- | --- | --- | --- |
| **IC-2** | (a) well-formed unsupported `contractVersion`; (b) `'0.2'` with a v0.2.1-shaped payload | §11.1 `contract/1`; §15; §10.1 step 1 | **Unresolved.** E1b routes `'0.1'` to legacy and accepts other strings. E1c evaluates CT-02 for (a) but asserts nothing for (b). |
| **N-6** | `registryRef.entryType` must be `absence_policy` for absence evidence: A or B? | §8.1 | **Unresolved and outside this implementation.** E1c never reads `entryType`. A separate owner decision is required. |
| **N-7** | `policyRef` grammar `registryId@version#entryId` | §8.1 | **Unresolved.** E1c never parses `policyRef` (CL-09). |

### 12.2 Design-local questions (unresolved; Q1/Q2 gate B1 GO, Q9 gates M0 projection)

These need a documented reading to implement, but do not change a contract-level A/B/C boundary. **Status: all UNRESOLVED.** A proposed reading is not an implementation rule until the owner accepts it; nothing below is applied as contract text.

| ID | Question | Proposed reading (NOT accepted) | Blocks B1 GO? | Reason |
| --- | --- | --- | --- | --- |
| E1C-Q1 | Artifact correspondence is non-unique: an artifact's ID matches output X and its path matches output Y (§11.3 "corresponds when its ID or its path matches"). | Never `PASS`: treat it as O-08 `FAIL` (`artifact-metadata-mismatch`) because no single receipt output is the correspondence target. | **Yes** | O-08 outcome is undefined without a rule. |
| E1C-Q2 | O-12 "ID/path set" is a set of pairs or a union of IDs and paths. | Require a bijective correspondence to a strict subset of receipt outputs (the only reading that makes "partial artifacts" meaningful). Cross-matching falls back to Q1. | **Yes** | O-12 outcome is undefined without a rule. |
| E1C-Q3 | `createdAt` ISO-8601 validity: §11.1 names only `startedAt`/`endedAt`; the §11 table says "timestamps valid". | B1 validates only the two contract-named fields; `createdAt` stays unvalidated until the owner decides. | No | The stated contract rule is fully covered by LC-04 on `startedAt`/`endedAt`; validating `createdAt` would be an invention. |
| E1C-Q4 | `endReason` predicate: §11.0 names it, §11.1 defines no rule. | Do not implement (LC-05); E1b's string type is the only rule. | No | Nothing is invented. |
| E1C-Q5 | Duplicate receipt outputs: O-02 owns the §11.3 codes, §9 says `FAIL` before summation. | Both `output-digest/1` and `output-limit/1` `FAIL` with the same code; M0 dedupes identical code+detail. | No | Every reading yields `FAIL`. |
| E1C-Q6 | `parseStrictJson` hard depth ceiling 256 for O-13 parser checks. | Reuse the parser unchanged with the hard ceilings; a depth-exceeded document yields `INCOMPLETE` (no O-13 limitation), not a false `FAIL`. Extending the parser is a separate change. | No | Worst case is `INCOMPLETE`, never a false `PASS`. |
| E1C-Q7 | Egress claim `UNSUPPORTED`/`NOT_EVALUATED` semantics (§11.1 defines only `PASS` iff equality). | Any non-`PASS` outcome fails the claim-consistency predicate. | No | Conservative: cannot produce `PASS`. |
| E1C-Q8 | `task-binding/1` "actualPlacement complete" beyond provider/slug non-empty. | Do not invent a rule for `providerApiVersion` non-emptiness; presence is A. | No | No rule is invented. |
| E1C-Q9 | `PredicateEvaluation` cannot represent "capabilities applicability undetermined" (no descriptor ingress, cleanup not confirmed). | Owner decision: accept a documented conservative mapping (candidate: `required-unavailable`, labelled an approximation) or authorize a small M0 extension with an explicit variant. | **Blocks M0 projection** | B1 must not fabricate either value; §7.3 rejects instead. |

---

## 13. Import/dependency boundary requirements

For the future `src/experimental/predicates/**`:

**Allowed**

- `../fer-types.ts` — `CheckOutcome`, `ExecutionCheckId`, `Limitation`, check inventory/scope.
- `../wire/execution-request.ts` and `../wire/receipt.ts` — **types only** (and pure helpers only if needed).
- `../wire/strict-json.ts` — `parseStrictJson` for OD-20 only.
- `../fer-evaluator.ts` — **type-only** imports (`ExecutionCheckInput`, `CleanupEvaluationInput`, `CleanupEvidenceOutcome`) in `to-m0.ts` and `types.ts`.
- `bun:test` in tests.

**Forbidden**

- Runtime import of `fer-evaluator.ts` or `fer-report.ts` (no reuse of M0 aggregation, no report construction).
- `src/providers/**`, `src/lifecycle.ts`, `src/ledger.ts`, `src/store.ts`, `src/run.ts`, `src/adapter.ts`, `src/verifier.ts`, `src/contract.ts`, `src/errors.ts`, `src/mvp/**`.
- `node:fs`, `node:path` (not needed), `node:crypto`, `node:child_process`, `node:net`, `node:http`, any network or provider SDK.
- Any import of `pap-verifier` or PAP types.
- Any global clock/randomness: `Date.now`, `new Date()` with no argument, `Math.random`, `performance.now`.
- Mutating input: parameters are `readonly`, arrays are copied before sorting, artifact `data` is never written.

`Date.parse` on a supplied timestamp string is allowed: it is a pure function of the input.
No I/O, no environment, no filesystem, no secrets, no network.

---

## 14. Acceptance criteria for the future B1 implementation

1. Every predicate in §3 that is marked B1 appears in code with its stable ID and a contract citation.
2. Every B1 predicate has at least one positive and one negative fixture; every negative fixture asserts the exact check outcome and mandatory limitation.
3. Boundary locks §6 are asserted; no A-rejected value is presented as a B outcome and no B outcome is moved into the input guard.
4. `output-digest/1` independent-row selection follows §11.3 table order among independent rows, and a deferred row yields `INCOMPLETE`, never `PASS`.
5. `cleanup/1` independent `FAIL` dominates admission `INCOMPLETE` through the unchanged M0; `evidence:'confirmed'` is never produced by E1c.
6. The 11 execution checks plus `cleanup/1` are always produced; no report, verdict or `cleanupVerdict` type is constructible from the E1c API.
7. M0 aggregation, admission semantics, `VerificationReport`, `fer-report.ts` and the pinned contract are unchanged; the full existing suite stays green.
8. M0-G1–G3 are reproduced by tests as documented gaps, not silently fixed or hidden.
9. IC-2 and N-6 have no asserted behavior; B-1/B-2/B-3 boundary tests agree with E1b.
10. The import-boundary test (§10.5 E1C-D05/D06) passes.
11. `bun run check` passes and the new tests are deterministic and offline.
12. `OL-06` uses checked accumulation; the `MAX_SAFE_INTEGER` overflow fixture (E1C-N-OL11) yields `output-limit/1 FAIL`.
13. `capabilities/1` `INCOMPLETE` carries `fer.integrity.capability-descriptor-unbound` in `ExecutionCheckInput.independentLimitations`.
14. Context applicability is derived per §7.3; no mixed check receives `required-unavailable` by default, and E1C-M02–M19 pass with M0 unchanged.
15. Q1/Q2 are accepted by the owner before any B1 implementation GO; until then no code is written.
16. `capabilities/1` context is never `not-applicable` as a placeholder: confirmed cleanup → `required-unavailable`; unconfirmed cleanup → projection rejection `capability-context-applicability-undetermined` until Q9 is decided.

---

## 15. Recommendation

| Item | Recommendation | Reason |
| --- | --- | --- |
| **B1** | **NO IMPLEMENTATION GO YET.** B1 is bounded and ready for owner review, but Q1/Q2 (§12.2) must be accepted or answered first. | It is 55 predicates over already-validated `request`/`receipt`/`artifacts`, needs no M0, admission, report or context-interface change, and is independently testable; two O-08/O-12 readings are still undefined. |
| **Q1/Q2** | **Owner decision required before B1 code.** | They change `output-digest/1` outcomes and cannot be silently chosen. |
| **Q9 / capabilities context** | **Prerequisite:** owner decision or small M0 extension. | `PredicateEvaluation` has no "undetermined" state; B1 cannot derive attestation applicability without descriptor ingress. |
| **B2** | **HOLD.** | It needs `ProviderCapabilities` and `VerificationInput` structural ingress, which is a separate A design and would otherwise blur the A/B boundary. |
| **B3** | **HOLD.** | It needs §5 canonicalization, JCS and SHA-256; that is a separately authorized digest slice. |
| **C (E2+)** | **HOLD.** | It needs the admitted `VerifierContext` and trusted evidence. |
| **IC-2 / N-6 / N-7** | **Keep unresolved.** | Only the owner can decide them; E1c asserts no behavior. |
| **M0-G1–G3** | **Record, do not fix here.** | They are pre-existing prototype gaps; fixing them changes M0 aggregation and is outside E1c. |

Net: E1c-B1 is the smallest coherent B slice that can be designed without touching the existing
evaluator's behavior, but **no implementation GO is granted**: Q1/Q2 are unresolved readings that
change `output-digest/1` outcomes. It does not close any C-level gap, does not decide IC-2 or N-6,
and does not by itself establish a normative conformance claim.
