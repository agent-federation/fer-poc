# FER v0.2.3.3.5 review package

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.
**Baseline:** v0.2.3.3.4 `d7c4e44`; v0.2.3.3.4 documents are unchanged.
**Implementation authorization:** NONE.

This package records R-A03/precedence corrections on top of v0.2.3.3.4
(N-01–N-24, X-01–X-20). It does not close the audit, implement, test in runtime, validate providers
or authorize deployment.

## 1. Files changed

- `docs/fer-execution-contract-v0.2.3.3.5.md` — fixture/precedence patch.
- `docs/fer-v0.2.3.3.5-review-package.md` — this package.

No v0.2.3.3.4 or earlier document, runtime code, adapter, test, package file, RFC #46, DSH #35 or
architecture-gate change.

## 2. Normative change summary

- Absence policies are immutable, versioned verifier inputs with policy digests, response digest
  inputs, validity/revocation, provider/API/operation/subject binding and observation-window
  predicates.
- Recovery persists `providerExecutionId`/binding before terminate; idempotency key lifetime,
  unexpected-resource and multiple-result behavior are defined.
- Output accounting reconciles `artifactBytes` with `receipt.outputs`, per-artifact bytes/data,
  provider-reported totals and stream completeness; `INCOMPLETE` is a check outcome.
- Known-ID cleanup requires a validated `ProviderResourceBinding`; intent corruption may permit
  cleanup only when ownership binding validates.
- Descriptor configuration, attestation subject/validity and report `executionId` are bound.
- Lifecycle deadlines are split; updates use record version/CAS/merge semantics.
- Limitation registry is open but stable; truncation/ownership/binding codes are registered.
- Check-set conditional presence, duplicate artifacts, schema-only outputs, inspect mapping,
  multiple lookup results and timeout eventual completion are deterministic.

## 2.1 F-01–F-04 targeted dispositions

| F | Sev | Problem | Normative change | Section | Test | Status | Residual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | High | Digest over self-generated stream evidence was not provenance | Unified `EvidenceProvenance`/`VerificationTrust`; provider stream evidence requires trusted-registry/external provenance; unverified cannot establish complete | §2.1, §9, §11 | T-54, T-58 | CLOSED at contract level | Provider provenance artifact availability |
| F-02 | High | Policy/schema/conformance/status provenance was metadata-only | Schema/conformance/status artifacts with provenance, registry digest/anchor, trusted vs untrusted modes, historical policy/status checks | §2.1, §8, §11 | T-55, T-60 | CLOSED at contract level | Trusted registry/external policy evidence |
| F-03 | High | Destruction observation digest was self-generated provenance | Destruction observation carries `EvidenceProvenance`; verified provenance required; self-generated digest is unknown/INCOMPLETE | §2.1, §7, §8, §11 | T-56, T-59 | CLOSED at contract level | Provider response/provenance availability |
| F-04 | Medium | Binding did not bind resource generation/tag | `resourceGeneration`/`executionIdTag` in binding, `resourceIdReuse` capability, revalidation before destructive operation | §7, §12 | T-57 | CLOSED at contract level | Provider ID reuse/reuse guarantee |

| F-05 | High | External verification result was producer-resolvable/self-asserted | `external_verified` explicitly **DEFERRED**; no external verifier context exists; producer `result:'verified'` is unverified/INCOMPLETE; extension types documented but not accepted | §2.3 | T-62, T-66, T-67 | DEFERRED | External verifier trust boundary not defined in FER |
| F-06 | High | Producer-supplied `VerificationTrust` could establish its own trust context | `VerifierContext` separated from producer `VerificationInput`; anchor/registry/schema validators/verification time are verifier deployment inputs; producer overrides rejected; one immutable context per operation | §2.1 | T-63, T-68, T-70 | CLOSED at contract level | Local deployment trust remains an explicit assumption |
| F-07 | Medium | Registry entry identity/digest preimage/membership underspecified | `RegistryEntry`/`RegistrySnapshot`, exact entry digest preimage, registry digest over sorted identities, type+ID uniqueness, membership/historical snapshot rules | §2.1, §2.2 | T-64, T-65, T-69, T-71 | CLOSED at contract level | Registry operational correctness remains deployment responsibility |

| F-08 | High | T-61 let external provenance satisfy PASS while §2.3 deferred it | T-61 limited to trusted registry; external_verified remains INCOMPLETE; T-77 explicitly rejects self-consistent external result | §2.3, T-61/T-77 | T-77 | CLOSED at contract level | External verifier remains deferred |
| F-09 | High | VerifierContext immutability only structural | `contextDigest`, deep-frozen snapshot, validator descriptors, digest recheck, deterministic validator rules | §2.1, §2.2 | T-68, T-78, T-79, T-80, T-82, T-83 | CLOSED at contract level | Runtime freeze/clone remains implementation obligation |
| F-10 | Medium | Trust-anchor origin/limits underspecified | Explicit deployment origin, opaque anchor, no FER authentication, local compromise outside guarantee, no federation trust authority | §2.4 | T-63, T-81 | CLOSED at contract level | Local deployment trust is a residual assumption |

| F-11 | High | Source-context mutation and snapshot mutation were conflated | Source mutation after snapshot has no effect; snapshot/nested mutation or contextDigest mismatch FAIL | §2.1 | T-78, T-82 | CLOSED at contract level | Runtime isolation/deep-copy obligation |
| F-12 | High | Validator descriptor did not bind executable artifact | `implementationRef`/`implementationDigest`; deployment validates executable binding; implementation fixed; descriptor/function substitution rejected | §2.1 | T-79, T-83 | CLOSED at contract level | Deployment artifact resolution remains external |
| F-13 | Medium | Registry/context domain separators unexplained | Registry entry/registry remain `v0.2.3.3` intentionally and need no rehash; contextDigest keeps `v0.2.3.3.1` domain but v0.2.3.3.1 context digests must be recomputed because validator fields entered the preimage; domains independent | §2.5 | T-84 | CLOSED at contract level | Format compatibility assumption |

| M-01 | Output decision contradiction | One authoritative §11.3 table; §9/§11/§11.1/§10 reference it; exact precedence and distinct NOT_APPLICABLE/NOT_EVALUATED/INCOMPLETE/FAIL/PASS | §9, §11, §11.3, §10 | T-10, T-85–T-89 | PARTIALLY_RESOLVED pending independent review |
| M-02 | Schema resolution/JSON semantics undefined | `expectedOutput.schema` is a Digest keyed to `VerifierContext.schemaValidators`; trusted schema artifact/membership; Draft 2020-12; no remote refs; format annotation; duplicate-key/invalid-JSON/exception/timeout rules; exact bytes separated | §4, §5, §11.4 | T-85–T-87 | PARTIALLY_RESOLVED pending independent review |

F-11–F-13 are preserved unchanged: source/snapshot mutation distinction, validator executable binding and registry/context digest domains remain authoritative.

| R-A01 | Schema integrity classification | Missing artifact/validator = INCOMPLETE; artifact digest mismatch, descriptor/key mismatch, registry membership mismatch = FAIL | §11.3 O-05a–f, §11.4 | T-85, T-90 | ADDRESSED at contract level |
| R-A02 | Validator timeout boundary | Async signal-aware validator in deployment-owned interruptible boundary; same-event-loop timer invalid; unterminatable execution FAIL/not PASS | §11.4 | T-86, T-91 | ADDRESSED at contract level; deployment assumption |
| R-A03 | Reproducible fixtures | Base fixtures with concrete bytes/digests plus per-case deltas; combined precedence cases; no execution claimed | Review package §2.3 | T-10, T-92 | ADDRESSED at contract level |

These are contract-level dispositions, not implementation or independent approval.

### 2.2.1 Fixture bases

All fixture inputs are defined against these bases; the matrix below specifies the mutation/delta.
Concrete byte digests are SHA-256 of the exact UTF-8 bytes shown.

**Base-0 (no obligation):**

- request: `expectedOutput: {paths: [], schema: null}`;
- receipt: `outputs: []`;
- artifacts: `null` or `[]` per fixture;
- no schema/validator.

**Base-A (plain output):**

- request: `expectedOutput: {paths: ["/tmp/fer/out.txt"], schema: null}`;
- receipt output: `{id:"out", path:"/tmp/fer/out.txt", bytes:5, mediaType:"text/plain", digest:"sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2"}`;
- artifact: same metadata; bytes `done\n`; actual/recomputed digest
  `sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2`.

**Base-B (JSON/schema output):**

- request: `expectedOutput: {paths: ["/tmp/fer/out.json"], schema: "sha256:e9238182a8ca27929800a9ba0e45dd70054ef745da258804501fe7593a574e1d"}`;
- schema artifact exact bytes:
  `{"$schema":"https://json-schema.org/draft/2020-12/schema","type":"object","required":["ok"],"properties":{"ok":{"type":"boolean"}},"additionalProperties":false}`
  digest `sha256:e9238182a8ca27929800a9ba0e45dd70054ef745da258804501fe7593a574e1d`;
- validator binding: descriptor `schemaDigest` equal to that digest; implementationRef/digest fixed;
- receipt output: `{id:"out-json", path:"/tmp/fer/out.json", bytes:12, mediaType:"application/json", digest:"sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726"}`;
- artifact: bytes `{"ok":true}\n`; digest same as receipt.

**Schema variants:** remote-ref schema bytes
`{"$schema":"https://json-schema.org/draft/2020-12/schema","$ref":"https://example.com/schema.json"}`
digest `sha256:9b8143b1c3fb131969a1e3eca4f634989d2aee932c8bab84f720dc3160afda78`;
unresolved-local-ref schema bytes
`{"$schema":"https://json-schema.org/draft/2020-12/schema","$defs":{"x":{"type":"boolean"}},"$ref":"#/$defs/missing"}`
digest `sha256:fae0c0d45a6d83fe76ff70d7e5544d9f929207a5d249a497d6d8908846ffb472`.

**Invalid output variants:** `{"ok":false}\n` digest
`sha256:db8c4a0c90cdbbbda90af1d70d35adedce6ec6fb928a309e48992f548e425cea`;
`not-json\n` digest `sha256:60498ebafa3f473a2a72c1242e8c3202bf50a6d81dfc721958be1550f46faf33`;
duplicate-key JSON `{"ok":true,"ok":false}\n` digest
`sha256:8c6fc4f8d6be77cbf6f6a7c99eb04de1f0051dc32b6efc94b32f149adb14523d`.

The fixture matrix below is complete when read with these bases. Any fixture not naming a base uses
Base-A (or Base-0 for FIX-O-01/02).
**Base-A2 (two outputs, for partial/missing-output precedence):**

- request: `expectedOutput: {paths: ["/tmp/fer/out.txt","/tmp/fer/second.txt"], schema: null}`;
- receipt outputs: Base-A `out` plus
  `{id:"out2", path:"/tmp/fer/second.txt", bytes:7, mediaType:"text/plain", digest:"sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4"}`;
- artifacts: Base-A `out` plus `{id:"out2", path:"/tmp/fer/second.txt", bytes:7, mediaType:"text/plain", digest:"sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4", data:"second\\n"}`.

**Schema/validator constants:**

- `SCHEMA_B = sha256:e9238182a8ca27929800a9ba0e45dd70054ef745da258804501fe7593a574e1d`;
- `SCHEMA_B_ENTRY = sha256:af29e00b4192d0d0dd8b43dbb83e28a585f2fc4bb0372362eabed16e3e4b0700`;
- `REGISTRY_B = sha256:49a6e504607d0c6f91e84b34fa50b739f65b7ddad5ade70a4535f38e49142bc6`;
- `VALIDATOR_B_IMPL = sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92`;
- `VALIDATOR_B_REF = deployment://validator/json-schema-2020-12/1.0.0`;
- `HANG_IMPL = sha256:56cd64e265da696fbde74f3c82f9782bf86ee8ac103f43c84f5022ef37fbde4e`;
- `UNTERM_IMPL = sha256:a5300cb48e79629cda3a69b3a821c4a3ff15fb818263b2fd2685a0680026b69f`;
- `ZERO = sha256:0000000000000000000000000000000000000000000000000000000000000000`.

**Materialized deltas for previously ambiguous fixtures:**

| ID | Base/delta (exact) | Expected |
| --- | --- | --- |
| FIX-O-05 | Base-A2 with artifacts only `out`; receipt has `out` and `out2` | O-12 INCOMPLETE |
| FIX-O-19 | Base-B artifact bytes `not-json\n` (9 bytes, digest `sha256:60498ebafa3f473a2a72c1242e8c3202bf50a6d81dfc721958be1550f46faf33`); label is invalid JSON, not malformed UTF-8 | O-13 FAIL |
| FIX-O-23 | Base-A with artifacts `out` plus undeclared `{id:"extra", path:"/tmp/fer/extra.txt", bytes:1, data:"x"}` and duplicate `out` | O-06 FAIL (undeclared before duplicate) |
| FIX-O-24 | Base-A2 receipt with duplicate `out` and missing `/tmp/fer/second.txt`; artifacts only `out` | O-02 FAIL |
| FIX-O-25 | Base-A with expected path `/tmp/fer/out.txt` removed from receipt; artifact `out` bytes `bad\n` | O-03 FAIL |
| FIX-O-26 | Base-B with schema artifact `artifactDigest = ZERO` while expected schema is SCHEMA_B; artifacts null | O-05a FAIL |
| FIX-O-27 | Base-B with empty `schemaValidators`; artifacts null | O-05f INCOMPLETE |
| FIX-O-29 | Base-B with no `schema_artifact` entry; artifacts null | O-05e INCOMPLETE |
| FIX-O-30 | Base-B descriptor `schemaDigest = ZERO`; artifacts null | O-05b FAIL |
| FIX-O-31 | Base-B registry entry digest `ZERO` / REGISTRY_B mismatch; artifacts null | O-05c FAIL |
| FIX-O-32 | Base-B `implementationDigest = ZERO` while descriptor `validatorDigest = VALIDATOR_B_IMPL` | O-05d FAIL |
| FIX-O-33 | Base-B validator `implementationRef=deployment://validator/hang/1`, `implementationDigest=HANG_IMPL`; validator loops; boundary aborts at 5 s | O-15 FAIL |
| FIX-O-34 | Base-B validator `implementationRef=deployment://validator/unterminatable/1`, `implementationDigest=UNTERM_IMPL`; boundary cannot terminate | O-15 FAIL/no PASS |
| FIX-O-35 | Base-B with no schema artifact entry and one undeclared artifact `extra` | O-06 FAIL (structural precedes O-05e) |
| FIX-O-36 | Base-B artifact bytes `//4=` (2 bytes, digest `sha256:b3d510ef04275ca8e698e5b3cbb0ece3949ef9252f0cdc839e9ee347409a2209`), malformed UTF-8 | O-13 FAIL |


### 2.3 Output fixture matrix (T-10)

All fixtures are normative specifications. None have been executed.

| ID | Case | Input / mutation | `output-digest/1` | Mandatory limitations | Verdict impact |
| --- | --- | --- | --- | --- | --- |
| FIX-O-01 | No obligation | no paths/schema/receipt outputs; artifacts null | NOT_APPLICABLE | none | none |
| FIX-O-02 | No obligation, empty | same; artifacts `[]` | NOT_APPLICABLE | none | none |
| FIX-O-03 | Null with obligation | paths present; artifacts null | NOT_EVALUATED | outputs-not-supplied | INCOMPLETE |
| FIX-O-04 | Empty with obligation | paths present; artifacts `[]` | INCOMPLETE | outputs-incomplete | INCOMPLETE |
| FIX-O-05 | Partial set | one of two outputs supplied | INCOMPLETE | outputs-incomplete | INCOMPLETE |
| FIX-O-06 | Missing expected path | expected path absent from receipt outputs | FAIL | expected-output-missing | FAIL |
| FIX-O-07 | Extra artifact | artifact not declared in receipt | FAIL | undeclared-artifact | FAIL |
| FIX-O-08 | Duplicate artifact ID | two supplied artifacts same ID | FAIL | artifact-duplicate-id | FAIL |
| FIX-O-09 | Duplicate artifact path | two supplied artifacts same path | FAIL | artifact-duplicate-path | FAIL |
| FIX-O-10 | Duplicate receipt output | receipt has duplicate output ID/path | FAIL | output-duplicate-id/path | FAIL |
| FIX-O-11 | Metadata mismatch | id/path/bytes/mediaType differs | FAIL | artifact-metadata-mismatch | FAIL |
| FIX-O-12 | Digest mismatch | recomputed SHA-256 differs | FAIL | output-digest-mismatch | FAIL |
| FIX-O-13 | Missing schema validator | schema digest has no binding | INCOMPLETE | schema-validator-missing (O-05f) | INCOMPLETE |
| FIX-O-14 | Schema target undefined | schema present, paths empty | INCOMPLETE | schema-target-undefined | INCOMPLETE |
| FIX-O-15 | Valid schema | full set, valid JSON/schema | PASS | none | no impact |
| FIX-O-16 | Invalid output | schema returns false | FAIL | schema-validation-failed | FAIL |
| FIX-O-17 | Validator exception | validator throws | FAIL | schema-validator-error | FAIL |
| FIX-O-18 | Validator timeout | exceeds `VALIDATOR_TIMEOUT_MS` | FAIL | schema-validator-timeout | FAIL |
| FIX-O-19 | Invalid JSON | malformed UTF-8 JSON | FAIL | invalid-json | FAIL |
| FIX-O-20 | Duplicate JSON keys | duplicate object key | FAIL | duplicate-json-key | FAIL |
| FIX-O-21 | Remote `$ref` | remote ref encountered | FAIL | schema-ref-remote | FAIL |
| FIX-O-22 | Unresolved local `$ref` | missing local target | FAIL | schema-ref-unresolved | FAIL |
| FIX-O-23 | Combined: extra artifact + duplicate ID | Base-A + undeclared second artifact + duplicate | FAIL | undeclared-artifact (O-06 first) | FAIL |
| FIX-O-24 | Combined: duplicate receipt output + expected path missing | Base-A receipt duplicate and missing expected path | FAIL | output-duplicate-id (O-02) | FAIL |
| FIX-O-25 | Combined: missing expected path + digest mismatch | Base-A path removed; supplied bytes wrong | FAIL | expected-output-missing (O-03) | FAIL |
| FIX-O-26 | Combined: schema digest mismatch + artifacts null | Base-B schema digest replaced | FAIL | schema-artifact-digest-mismatch (O-05a) | FAIL |
| FIX-O-27 | Combined: validator missing + artifacts null | Base-B with no binding | INCOMPLETE | schema-validator-missing (O-05f) | INCOMPLETE |
| FIX-O-28 | Combined: extra artifact with no obligation | Base-0 + one artifact | FAIL | undeclared-artifact (O-06) | FAIL |
| FIX-O-29 | Missing schema artifact | Base-B no schema entry | INCOMPLETE | schema-artifact-unavailable (O-05e) | INCOMPLETE |
| FIX-O-30 | Descriptor mismatch | Base-B descriptor schemaDigest=ZERO | FAIL | schema-descriptor-mismatch (O-05b) | FAIL |
| FIX-O-31 | Registry membership mismatch | Base-B entry digest ZERO | FAIL | schema-registry-membership-mismatch (O-05c) | FAIL |
| FIX-O-32 | Invalid executable binding | Base-B implementationDigest=ZERO | FAIL | schema-validator-binding-invalid (O-05d) | FAIL |
| FIX-O-33 | Timeout abort | Base-B hang validator; boundary aborts | FAIL | schema-validator-timeout (O-15) | FAIL |
| FIX-O-34 | Unterminatable validator | Base-B unterm validator; cannot kill | FAIL/no PASS | schema-validator-unterminated (O-15) | FAIL |
| FIX-O-35 | Missing schema + extra artifact | Base-B no schema entry + undeclared artifact | FAIL | undeclared-artifact (O-06) | FAIL |
| FIX-O-36 | Malformed UTF-8 | Base-B bytes `//4=` | FAIL | invalid-json (O-13) | FAIL |
| FIX-O-29 | Missing schema artifact | Base-B schema digest absent from registry | INCOMPLETE | schema-artifact-unavailable (O-05e) | INCOMPLETE |
| FIX-O-30 | Descriptor schemaDigest mismatch | Base-B descriptor points elsewhere | FAIL | schema-descriptor-mismatch (O-05b) | FAIL |
| FIX-O-31 | Registry membership mismatch | Base-B entry digest/snapshot invalid | FAIL | schema-registry-membership-mismatch (O-05c) | FAIL |
| FIX-O-32 | Invalid executable binding | Base-B implementation digest/descriptor mismatch | FAIL | schema-validator-binding-invalid (O-05d) | FAIL |
| FIX-O-33 | Timeout, boundary aborts | Base-B validator hangs; deployment boundary aborts at 5 s | FAIL | schema-validator-timeout (O-15) | FAIL |
| FIX-O-34 | Boundary cannot terminate | Base-B validator ignores abort; cannot kill | FAIL/no PASS | schema-validator-unterminated (O-15) | FAIL |
| FIX-O-35 | Missing schema artifact + extra artifact | Base-B no schema entry + undeclared artifact | FAIL | undeclared-artifact (O-06) | FAIL |
| FIX-O-36 | Malformed UTF-8 | Base-B artifact bytes `//4=` | FAIL | invalid-json (O-13) | FAIL |

`exact_bytes` is not an output-artifact comparison: output integrity uses id/path/bytes/mediaType and
recomputed digest; schema validation parses output JSON. `ResponseShape.exact_bytes` applies only to
provider absence responses.

## 2.2 Trust boundary and data flow

```text
producer/evidence ──► VerificationInput ──► verifier
                                            │
deployment/control plane ──► VerifierContext ┘
                                            │
                              trusted anchor = VerifierContext.trustAnchorRef
                              exact snapshot = registrySnapshots[(id,version)]
                              schema validators = VerifierContext.schemaValidators
                              verification time = VerifierContext.verificationTime
```

- `VerificationInput` is producer-controlled evidence; it cannot contain a trusted `VerifierContext`.
- `VerifierContext` is verifier-deployment configuration, provisioned outside the evidence bundle.
- `trusted_registry` is accepted only with anchor + exact snapshot + entry digest/membership.
- `external_verified` is deferred; no external verifier is configured in v0.2.3.3.5.
- Issuer trust is external; FER validates only local anchor/config/evidence relationships.
- A registry cannot authenticate its own anchor; self-generated digests are integrity-only.

## 3. High findings

Status is contract-level; no implementation is claimed.

### N-01 — Absence policy verification

- **Wrong:** `policyRef` was a string; `AbsencePolicy` was not a verifier input; `responseDigest`
  had undefined bytes.
- **Changed:** §8 `AbsencePolicyRegistry` verifier input, immutable `policyDigest`, `responseDigest`
  over exact `{operation, providerApiVersion, status, bodyBase64}`, validity/revocation, operation/
  subject/provider/API/conformance/assurance binding; `cleanup/1` resolves and validates it.
- **Counterexample rejected:** arbitrary `policyRef`/digest cannot pass without a matching registered
  policy and recomputed response digest; missing/expired/revoked policy → unknown/INCOMPLETE.
- **Test:** T-32, T-50.
- **Provider guarantee:** policy values/shapes/visibility remain provider-specific and require
  conformance evidence.

### N-02 — Observed absence probes

- **Wrong:** one probe and zero window could confirm.
- **Changed:** `observed_absent_after_termination` uses ordered observations; policy
  `visibility.minProbes >= 2`, `consistencyWindowMs > 0`; first/last difference and all accepted
  responses must match; conflict → unknown.
- **Counterexample rejected:** one probe/zero window fails `cleanup/1`.
- **Test:** T-33.
- **Provider guarantee:** probe count/window policy remains provider-specific.

### N-03 — Lookup absence under eventual consistency

- **Wrong:** lookup absence could confirm cleanup without a consistency/visibility policy.
- **Changed:** lookup absence is a `RecoveryOutcome.absent` subject `execution_lookup`; it means "not
  associated", not destruction. Confirmation requires a lookup policy with visibility observations;
  otherwise cleanup unknown.
- **Counterexample rejected:** single eventual-consistency 404 cannot confirm.
- **Test:** T-34.
- **Provider guarantee:** lookup visibility model and duplicate behavior.

### N-04/N-05 — Found-ID persistence and idempotency

- **Wrong:** found provider ID was not required to be persisted before terminate; key lifetime and
  resource identity were undefined.
- **Changed:** `ProviderResourceBinding` persisted on `found` before inspect/terminate; persistence
  failure blocks terminate; `IdempotencyKeyBinding` lifetime/scope; expected/different/multiple/
  absent/ambiguous key results; crash-boundary table; no second creating request.
- **Counterexample rejected:** crash after found cannot re-create without safe gates; a key resolving
  to a different resource is ambiguous and not terminated.
- **Tests:** T-35, T-36.
- **Provider guarantee:** key lifetime/reassignment and resource identity/generation.

### N-06 — Output accounting

- **Wrong:** `artifactBytes` was not reconciled with `receipt.outputs`; provider `complete` could
  contradict `providerTotalBytes`.
- **Changed:** `artifactBytes === sum(unique outputs[].bytes)`; duplicate output IDs/paths fail;
  per-artifact bytes non-negative integer and equal data length; provider complete requires total
  equality; truncation code registered; `INCOMPLETE` is a check outcome.
- **Counterexample rejected:** understated `artifactBytes` and contradictory provider complete fail.
- **Tests:** T-37, T-38, T-52.
- **Provider guarantee:** provider total/truncation reporting.

### N-14 — Known-ID ownership binding

- **Wrong:** a substituted provider ID could be terminated after intent integrity failure.
- **Changed:** immutable `ProviderResourceBinding` (executionId/provider/slug/API/version/ID/
  firstSeen/evidence/digest); known-ID operation requires binding validation; missing/mismatch →
  no terminate, cleanup unknown, `ownership-unverified`. Valid binding + corrupted intent still
  allows cleanup.
- **Counterexample rejected:** non-empty/substituted ID alone cannot authorize termination.
- **Test:** T-45.
- **Trust:** local consistency, not cryptographic ownership; filesystem permissions/external anchor.

## 4. N-01–N-24 disposition

`CLOSED` = normative/testable at contract level, not implemented/independently approved.

| N | Sev | Disposition | Sections | Tests | Residual |
| --- | --- | --- | --- | --- | --- |
| N-01 | High | CLOSED | §8, §9, §11 | T-32, T-50 | Provider policy values |
| N-02 | High | CLOSED | §8, §11 | T-33 | Provider probe policy |
| N-03 | High | CLOSED | §7, §8 | T-34 | Provider visibility model |
| N-04 | High | CLOSED | §7, §12 | T-35 | Key lifetime/provider guarantee |
| N-05 | High | CLOSED | §7, §12 | T-36 | Resource identity/generation |
| N-06 | High | CLOSED | §9, §11 | T-37, T-38, T-52 | Provider totals |
| N-07 | Medium | CLOSED | §7, §11 | T-39 | Descriptor normalization |
| N-08 | Medium | CLOSED | §7, §11 | T-40 | External issuer policy |
| N-09 | Medium | CLOSED | §11 | T-41 | Provider/check producer |
| N-10 | Medium | CLOSED | §9, §11 | T-42 | External schema validators |
| N-11 | Medium | CLOSED | §9, §11 | T-43 | None |
| N-12 | Medium | CLOSED | §7, §8 | T-44 | Provider response shape |
| N-13 | Medium | CLOSED | §7, §8 | T-44 | Provider destroyed evidence |
| N-14 | High | CLOSED | §7, §12 | T-45 | Local binding trust |
| N-15 | Medium | CLOSED | §7 | T-46 | Provider multiple-result behavior |
| N-16 | Medium | CLOSED | §7.1, §12 | T-47 | None |
| N-17 | Low | CLOSED | §4 | T-52 | Provider case sensitivity |
| N-18 | Low | CLOSED | §4 | T-52 | Provider filesystem normalization |
| N-19 | Medium | CLOSED | §10 | T-49 | None |
| N-20 | Low | ACCEPTED_RESIDUAL | §12, §13 | T-17 | Consistent local tamper |
| N-21 | Medium | CLOSED | §12 | T-48 | Single-process only |
| N-22 | Low | CLOSED | §8 | T-51 | Provider eventual completion |
| N-23 | Medium | CLOSED | §8 | T-50 | Historical policy availability |
| N-24 | Medium | CLOSED | §7, §8, §9 | T-50 | Provider/API version values |

No High is `OPEN` or `PARTIALLY_RESOLVED` at contract level. Implementation remains unverified.

## 5. X-01–X-20 contradiction register

| X | Disposition | Resolution | Tests |
| --- | --- | --- | --- |
| X-01 | CLOSED | `NoResourceCleanup`/`UnknownCleanup` reuse `TerminationResult`; no `state` shape | T-01, T-31 |
| X-02 | CLOSED | `INCOMPLETE` added to check outcome; verdict mapping | T-40 |
| X-03 | CLOSED | `expectedOutput.schema` included in applicability | T-42 |
| X-04 | CLOSED | `inspect` added to ambiguous/absence operation | T-44 |
| X-05 | CLOSED | `fer.integrity.intent-integrity-failure` one code | T-50 |
| X-06 | CLOSED | `fer.integrity.stream-truncated` registered | T-37 |
| X-07 | CLOSED | Scalar null vs canonical placement/expected objects specified | T-28 |
| X-08 | CLOSED | `LimitationCode` open string; known registry; unknown surfaced | T-24 |
| X-09 | CLOSED | `TerminateResult` excludes `not_attempted` | T-30 |
| X-10 | CLOSED | Typed exit/egress claims; exact pair | T-18 |
| X-11 | CLOSED | `AmbiguousOutcome.executionState` | T-01 |
| X-12 | CLOSED | `attemptConsumed` defaults true unless known not sent/claimed | T-01 |
| X-13 | CLOSED | `RecoverResult` includes ambiguous/multiple; operation prose aligned | T-46 |
| X-14 | CLOSED | `provider_confirmed_destruction` no absence policy; binding/response digest | T-45 |
| X-15 | CLOSED | `INCOMPLETE` check outcome; cleanup scope | T-40 |
| X-16 | CLOSED | v0.2 semver; legacy free string exempt | T-20 |
| X-17 | CLOSED | `executionDeadlineAt` vs `reconciliationDeadlineAt` | T-47 |
| X-18 | CLOSED | Recovery subject equals cleanup evidence subject | T-46 |
| X-19 | CLOSED | Egress claim checked against request; exit claim consistency-only limitation | T-53 |
| X-20 | CLOSED | Attestation normalized before capabilityDigest; subject/time validated | T-40 |

## 6. RV/G/T traceability

### 6.1 RV-01–RV-20

| RV | Status | v0.2.3.3.5 location | Tests |
| --- | --- | --- | --- |
| RV-01 | CLOSED | §3, §3.1, §3.2 | T-01, T-31 |
| RV-02 | CLOSED | §10, §11 | T-02 |
| RV-03 | CLOSED | §11 | T-41 |
| RV-04 | CLOSED | §10 | T-05, T-49 |
| RV-05 | CLOSED | §5, §5.1 | T-06, T-28 |
| RV-06 | CLOSED | §9, §11 | T-37, T-38 |
| RV-07 | CLOSED | §9, §11 | T-33, T-38 |
| RV-08 | CLOSED | §8, §11 | T-32, T-33, T-34 |
| RV-09 | CLOSED | §11 | T-40, T-41, T-43 |
| RV-10 | CLOSED | §9, §11 | T-43 |
| RV-11 | CLOSED | §7, §12 | T-35, T-36, T-44 |
| RV-12 | CLOSED | §7 | T-40 |
| RV-13 | CLOSED | §2, §15 | T-20 |
| RV-14 | CLOSED | §7.1, §8 | T-15, T-51 |
| RV-15 | CLOSED | §4 | T-16, T-52 |
| RV-16 | CLOSED | §12 | T-17, T-45 |
| RV-17 | CLOSED | §7, §11 | T-39 |
| RV-18 | PARTIALLY_RESOLVED | §16 / review package | T-22 (meta; fixtures pending) |
| RV-19 | CLOSED | §14 | T-24, T-37 |
| RV-20 | CLOSED | §13 | T-25 |

### 6.2 T-01–T-22

| T | Expected in v0.2.3.3.5 |
| --- | --- |
| T-01 | Lost create → ambiguous, no receipt/fabricated ID |
| T-02 | Execution PASS + cleanup unknown, separate cleanupVerdict/limitation |
| T-03 | Empty check set → FAIL |
| T-04 | Required check not applicable/missing → FAIL |
| T-05 | Report/receipt mismatch → reject |
| T-06 | Reordered/absent arrays → identical digest; duplicate env rejected |
| T-07 | Unsupported output enforcement → FAIL |
| T-08 | Evidence maxima above request → FAIL |
| T-09 | Short stream no evidence → unknown/incomplete/limitation |
| T-10 | Authoritative §11.3 fixture matrix FIX-O-01–FIX-O-36 |
| T-11 | DELETE 404 → ambiguous/unknown unless policy |
| T-12 | Documented absence with/without registered policy → confirmed/unknown |
| T-13 | Expired/foreign attestation → downgrade, not attested |
| T-14 | Declared idempotency/lookup no key → no creating call |
| T-15 | Near-deadline hanging terminate → independent 30 s cleanup |
| T-16 | Traversal/duplicate/null optional → rejected pre-provider |
| T-17 | Tamper request only vs request+digest → reject/consistency-only |
| T-18 | Duplicate/missing producer claims → FAIL |
| T-19 | Allowlist order permutations → set equality |
| T-20 | Legacy ferVersion absent/`0.1.3` → explicit handling |
| T-21 | Crash after lease claim → bounded/no duplicate in-process |
| T-22 | Two implementations shared fixtures → identical results (meta; fixtures pending) |


RV-01–RV-17, RV-19, RV-20: CLOSED at contract level. RV-18: `PARTIALLY_RESOLVED` — inventory
exists, but no shared fixtures/executed two-implementation matrix; T-22 is a meta-test. N-20 remains
`ACCEPTED_RESIDUAL`.

| G | Doc | Norm | Mech | Test |
| --- | --- | --- | --- | --- |
| G-01 | yes | §3.1, §11 | typed claims + check | T-18 |
| G-02 | yes | §7 | gates + binding | T-35, T-36 |
| G-03 | yes | §1, §4, §5 | strict schema | T-06, T-16 |
| G-04 | yes | §7.1 | split deadlines | T-47 |
| G-05 | yes | §9 | artifact accounting | T-37, T-38 |
| G-06 | yes | §8 | policy registry | T-32 |
| G-07 | yes | §11 | check set/presence | T-41 |
| G-08 | yes | §8 | pending selection | T-02 |
| G-09 | yes | §2, §15 | version rules | T-20 |
| G-10 | yes | §13 | ledger digests | T-25 |
| G-11 | yes | §3, §12, §14 | duplicate error | T-01, T-16 |
| G-12 | yes | §3.1–§13 | schemas | T-22 partial (meta) |

T-01–T-31 are retained with corrections: T-12/T-27 require policy registry input; T-13 is corrected
to expired/foreign attestation; T-29 is withdrawn as a duplicate of T-09; T-22 remains a meta-test
needing fixtures. New T-32–T-95 cover the N/X/F/M/R-A corrections:

| T | Scenario | Expected | Covers |
| --- | --- | --- | --- |
| T-32 | Arbitrary policyRef/responseDigest | FAIL/unknown unless registered policy and digest match | N-01 |
| T-33 | One probe/zero window observed absence | FAIL/unknown | N-02 |
| T-34 | Lookup 404 under eventual consistency without visibility | Unknown/not associated; no confirmed cleanup | N-03 |
| T-35 | Crash after found before binding persistence | No terminate/create; unknown | N-04 |
| T-36 | Key expired/reused returns different/multiple resource | Ambiguous; no terminate of one | N-05 |
| T-37 | `artifactBytes` understates outputs | FAIL | N-06 |
| T-38 | Provider complete with `providerTotalBytes > observedBytes` | FAIL/unknown, not complete | N-06 |
| T-39 | Descriptor provider/slug/version differs from actual | FAIL | N-07 |
| T-40 | Expired/foreign/subject-mismatched attestation | Downgrade/INCOMPLETE | N-08 |
| T-41 | Missing/duplicate `cleanup/1`; conditional check omitted | Report invalid/FAIL | N-09 |
| T-42 | Schema-only expected output | INCOMPLETE | N-10 |
| T-43 | Duplicate artifact IDs/paths | FAIL | N-11 |
| T-44 | Inspect not-found/destroyed mapping | deterministic evidence/confirmed destruction | N-12/N-13 |
| T-45 | Substituted provider ID / intent corrupted | no terminate unless binding valid | N-14 |
| T-46 | Lookup returns multiple resources | multiple/ambiguous, cleanup unknown | N-15 |
| T-47 | Execution vs reconciliation deadline confusion | distinct fields/behavior | N-16 |
| T-48 | Concurrent lifecycle updates / lost binding | version conflict/merge preserves fields | N-21 |
| T-49 | Report executionId swapped | reject | N-19 |
| T-50 | Policy changed/revoked/provider version mismatch | unknown/FAIL; historical exact digest | N-23/N-24 |
| T-51 | Teardown timeout then provider completes | no auto confirm; later policy evidence only | N-22 |
| T-52 | Case/Unicode provider filesystem collision | adapter reject/conformance; no silent merge | N-17/N-18 |
| T-53 | Exit claim differs from receipt; egress claim vs request | consistency limitation/fail | X-19 |
| T-54 | Provider stream evidence missing/mismatched/arbitrary | INCOMPLETE/FAIL; no PASS complete | F-01 |
| T-55 | Absence policy shape/conformance/version/revocation mismatch | unknown/INCOMPLETE; no confirmed | F-02 |
| T-56 | Destruction observation missing/mismatch; sync deletion lacks response digest | no confirmed destruction | F-03 |
| T-57 | Binding generation/tag missing or mismatched under possible reuse | no terminate; cleanup unknown | F-04 |
| T-58 | Producer self-generates stream `complete` and recomputes every digest, untrusted provenance | INCOMPLETE; no complete/PASS | F-01 |
| T-59 | Producer self-generates destruction observation/response and recomputes digests, untrusted provenance | cleanup unknown; no confirmed destruction | F-03 |
| T-60 | Producer self-generates conformance/policy-active artifacts or untrusted registry | unknown/INCOMPLETE; no confirmed absence | F-02 |
| T-61 | Trusted control-plane registry matches anchor/entry/digest | eligible for confirmed/PASS through remaining predicates; external provenance excluded | F-01/F-02/F-03/F-08 |
| T-62 | Producer supplies `external_verified`/`result:verified` and recomputes all digests | unverified/INCOMPLETE; no PASS | F-05 |
| T-63 | Producer substitutes trust anchor and recomputes registry/entry digests | FAIL; no trusted context | F-06 |
| T-64 | Entry digest valid but belongs to another registry ID/version | FAIL | F-07 |
| T-65 | Two entries resolve to the same identity | FAIL | F-07 |
| T-66 | External statement digest matches but subject/evidence type differs | FAIL/INCOMPLETE; never PASS | F-05 |
| T-67 | External verification expired/revoked/unavailable | INCOMPLETE/unknown; never PASS | F-05 |
| T-68 | Trusted registry changes between resolution steps | FAIL; one immutable snapshot | F-06 |
| T-69 | Historical snapshot unavailable and latest fallback attempted | FAIL/INCOMPLETE; fallback forbidden | F-07 |
| T-70 | Producer injects fake VerifierContext/trust fields | ignored/rejected; verifier context wins | F-06 |
| T-71 | Same entry ID under two entry types; resolver omits type | FAIL; ambiguous lookup forbidden | F-07 |
| T-72 | External artifact policyRef/version mismatch | FAIL | F-05 |
| T-73 | Registry has extra/substituted entry but digest recomputed | FAIL; membership invalid | F-07 |
| T-74 | Non-canonical entry ordering | FAIL; canonical sort required | F-07 |
| T-75 | Entry digest valid but payload type/entryType mismatch | FAIL | F-07 |
| T-76 | Producer supplies external result/context plus every digest | unverified/INCOMPLETE; no override | F-05/F-06 |
| T-77 | Self-consistent external result with all digests | INCOMPLETE; cannot PASS | F-08 |
| T-78 | Original deployment context mutated after snapshot creation | Current verification continues on isolated snapshot; no FAIL | F-11 |
| T-79 | Validator executable/descriptor binding mismatch or replacement | FAIL; implementationDigest/descriptor mismatch | F-12 |
| T-80 | verificationTime/context replaced mid-verification | FAIL; immutable snapshot | F-09 |
| T-81 | Local trust anchor origin/compromise assumption asserted without external authentication | limitation/residual; no provider trust claim | F-10 |
| T-82 | Private snapshot/nested entry mutated after snapshot | FAIL via contextDigest | F-11 |
| T-83 | Descriptor unchanged, executable validator substituted | FAIL; implementation binding mismatch | F-12 |
| T-84 | Registry v0.2.3.3 snapshot + v0.2.3.3.1 context binding | registry accepted without rehash; contextDigest recomputed with validator fields; domains independent | F-13 |
| T-85 | Schema digest resolves to missing/ambiguous validator or schema artifact | INCOMPLETE; no PASS | M-02 |
| T-86 | Draft 2020-12 refs/format/duplicate JSON keys/invalid JSON | deterministic FAIL/INCOMPLETE per §11.4 | M-02 |
| T-87 | `exact_bytes` requested for output artifacts | no output exact-bytes comparison; digest/schema only | M-01/M-02 |
| T-88 | Multiple output conditions (duplicate/extra/metadata/digest/schema) | first matching §11.3 row wins | M-01 |
| T-89 | Null vs empty vs no obligation | NOT_APPLICABLE/NOT_EVALUATED/INCOMPLETE distinct | M-01 |
| T-90 | Schema artifact/descriptor/registry integrity classes | missing → INCOMPLETE; digest/descriptor/registry mismatch → FAIL | R-A01 |
| T-91 | Validator timeout/hung execution | boundary abort/terminate → FAIL; unterminatable → FAIL/no PASS | R-A02 |
| T-92 | Complete FIX-O base/delta matrix + combined precedence | one deterministic result per fixture | R-A03 |
| T-93 | Missing schema artifact + undeclared artifact | O-06 FAIL, not O-05e | R-A03/precedence |
| T-94 | Invalid JSON vs malformed UTF-8 | distinct deterministic FAILs | R-A03 |
| T-95 | All FIX-O-01–36 materialized deltas | exact inputs/outcome per fixture | R-A03 |

### T-62–T-76 adversarial details

| ID | Preconditions | Malicious mutation | Clause | Expected | Why PASS is forbidden |
| --- | --- | --- | --- | --- | --- |
| T-62 | External provenance object | Producer sets `result:'verified'`, recomputes all digests | §2.3 | unverified/INCOMPLETE | No trusted external verifier/context |
| T-63 | Trusted context expected | Producer substitutes anchor and recomputes registry/entry digests | §2.1 | FAIL | Anchor must come from deployment context |
| T-64 | Valid entry digest | Entry taken from another registry ID/version | §2.2 | FAIL | Membership identity mismatch |
| T-65 | Two entries same identity | Duplicate `(type,id)` with different payloads | §2.2 | FAIL | Ambiguous resolution |
| T-66 | External result digest matches statement | Subject/evidence type differs | §2.3 | FAIL/INCOMPLETE | Binding to exact subject/type required |
| T-67 | External result exists | Expired/revoked/unavailable | §2.3 | INCOMPLETE/unknown | No current validity/status |
| T-68 | Verification in progress | Registry changes between resolution steps | §2.1 | FAIL | One immutable context per operation |
| T-69 | Historical reference | Snapshot missing; latest exists | §2.1/§2.2 | INCOMPLETE/FAIL | Latest fallback forbidden |
| T-70 | Producer input | Injects fake `VerifierContext`/trust fields | §2.1 | ignored/FAIL | Verifier context is not producer input |
| T-71 | Same ID under two entry types | Resolver omits `entryType` | §2.2 | FAIL | Type is part of identity |
| T-72 | External artifact | `policyRef`/version mismatch | §2.3 | FAIL | Binding mismatch |
| T-73 | Registry snapshot | Extra/substituted entry; digest recomputed | §2.2 | FAIL | Exact membership required |
| T-74 | Registry entries | Non-canonical ordering | §2.2 | FAIL | Canonical sort required |
| T-75 | Entry digest valid | Payload/entryType mismatch | §2.2 | FAIL | Type-specific payload validation |
| T-76 | Producer supplies external result/context plus every digest | Self-consistent forgery | §2.1/§2.3 | unverified/INCOMPLETE | Self-generated digests are not provenance |
| T-77 | External result matches statement and all digests | Self-consistent external result | §2.3 | INCOMPLETE | External verification deferred |
| T-78 | Snapshot created | Original deployment context mutated afterward | §2.1 | current verification continues | Isolated snapshot |
| T-79 | Validator descriptor/implementation bound | Implementation digest or descriptor mismatch | §2.1 | FAIL | Executable artifact binding |
| T-80 | Verification in progress | Context/time replaced mid-verification | §2.1 | FAIL | Immutable context |
| T-81 | Local anchor/context supplied | Producer asserts anchor authenticity | §2.4 | limitation/residual | FER does not authenticate anchor/provider |
| T-82 | Private snapshot created | Nested entry/context mutated | §2.1 | FAIL | contextDigest mismatch |
| T-83 | Same descriptor retained | Executable implementation substituted | §2.1 | FAIL | Implementation binding |
| T-84 | v0.2.3.3 registry snapshot | v0.2.3.3.1 context digest used | §2.5 | registry accepted; contextDigest recomputed | Intentional compatibility, not context reuse |
| T-85 | schema digest | missing/ambiguous validator/schema artifact | §11.4 | INCOMPLETE | No schema evidence |
| T-86 | schema Draft 2020-12 | remote/unresolved ref, invalid JSON/duplicate keys | §11.4 | FAIL | Deterministic schema failure |
| T-87 | output artifacts | exact_bytes requested | §11.4 | no output exact comparison | exact_bytes is absence-response only |
| T-88 | multiple conditions | duplicate + extra + metadata/digest mismatch | §11.3 | lowest matching row | Fixed precedence |
| T-89 | output obligation variants | null/empty/no obligation | §11.3 | NOT_EVALUATED/INCOMPLETE/NOT_APPLICABLE | Distinct evidence states |
| T-90 | schema artifact/descriptor | missing vs digest/descriptor/registry mismatch | §11.3–§11.4 | INCOMPLETE vs FAIL | Integrity classification |
| T-91 | validator execution boundary | timeout/hung/unterminatable | §11.4 | FAIL/no PASS | Deployment boundary required |
| T-92 | complete fixture matrix | base/delta and combined precedence | §11.3 | one result per FIX-O | No discretion |
| T-93 | Base-B missing schema + extra artifact | both conditions | §11.3 | O-06 FAIL | Structural precedence |
| T-94 | Base-B output bytes | invalid JSON vs malformed UTF-8 | §11.3/§11.4 | distinct FAIL | Parser distinction |
| T-95 | FIX-O-01–36 | full materialized deltas | §11.3 | one result per fixture | No ambiguity |

T-01–T-95 are required contract tests; **none executed against v0.2.3.3.5**. T-22 needs shared fixtures
and a per-check expected matrix; RV-18 remains partial.

## 7. Compatibility and migration

- v0.2.3.3.5 remains `contractVersion:'0.2'`; it is a new required-field schema revision. v0.2.2
  through v0.2.3.3.4 receipts/reports lack the v0.2.3.3.5 fixture/precedence fields and are
  **not v0.2.3.3.5-conformant**.
- Old records MUST be treated as v0.2.2–v0.2.3.2 legacy/incomplete; no synthesis of policy, binding, response
  bytes, artifact bytes or attestation. Re-execution/reissue is required for v0.2.3.3.5 conformance.
- v0.1 remains `LegacyVerificationReport`, never v0.2.3.3.5 PASS.
- Unsupported migration: no fabricated absent/destroyed evidence, provider binding, policy
  registration, response digest or shared fixtures.

## 8. Provider-specific assumptions

- Absence policy values, response shapes, probe count/window and lookup visibility.
- Idempotency-key lifetime/reassignment and resource identity/generation.
- Provider ID reuse policy.
- Case-insensitive environment/filesystem normalization behavior.
- Attestation issuer/policy authority; FER consumes only an external policy result.
- Provider/API version and multiple lookup-result behavior.

## 9. Residual risk register

**Accepted bounded:** single-process lease/ledger; local consistency-only store; provider TTL as
backstop; provider isolation/egress claims; external secret/configuration authorities; no runtime
implementation or executed tests.

**Unresolved/partial:** RV-18 conformance fixtures/two-implementation execution; provider-specific
policy values; consistent local tamper detection; cross-process CAS/fencing (out of scope).

### Unresolved issues

- RV-18: no shared executable fixtures or completed two-implementation matrix; T-22 remains a
  meta-test.
- Provider-specific absence policies, lookup visibility, idempotency lifetime/resource identity,
  provider/API versions and case/Unicode filesystem behavior require provider conformance evidence.
- External attestation issuer policy and local-storage tamper anchor remain outside FER.
- No v0.2.3.3.5 implementation or runtime/provider validation exists.

## 10. Implementation-readiness self-assessment

**NOT_READY for implementation authorization.**

All High findings have normative dispositions, but there is no implementation, no executed
v0.2.3.3.5 conformance suite, no shared interop fixtures and no independent approval. The contract is
review-ready; deployment/implementation claims are not made.

## 11. Change summary vs v0.2.3.3.3

New v0.2.3.3.5 docs only. Normative changes: separate VerifierContext/trust anchor; external verification deferred; registry entry identity/digests; binding and
idempotency; output accounting/completeness/`INCOMPLETE`; known-ID ownership; descriptor/attestation
binding; check-set presence; report executionId; lifecycle deadlines/versioned updates; limitation
registry; multiple lookup/inspect mappings. v0.2.3 documents remain unchanged.

## 12. Adversarial self-review (new scenarios)

- S-01: policyRef points to a different policy content → digest mismatch, unknown.
- S-02: policy revoked after historical observation → exact historical digest required; otherwise unknown.
- S-03: probe timestamps out of order/one probe → INCOMPLETE.
- S-04: lookup returns two resources → multiple/ambiguous, no terminate.
- S-05: found ID persisted but binding digest changed → no terminate.
- S-06: artifactBytes 0 with 2 MiB outputs → FAIL.
- S-07: provider complete with larger total → FAIL.
- S-08: receipt has duplicate output IDs → FAIL.
- S-09: report omits cleanup check → invalid/FAIL.
- S-10: report executionId swapped → reject.
- S-11: descriptor A attached to actual placement B → FAIL.
- S-12: expired attestation with accepted policy result → downgrade.
- S-13: key reused after expiry returns a different resource → ambiguous, no terminate.
- S-14: lifecycle update drops providerBinding → version/merge rule rejects.
- S-15: exit claim disagrees with receipt → consistency limitation/fail.
- S-16: provider filesystem normalizes paths → adapter conformance/reject.
- S-17: producer fakes `complete`, recomputes stream evidence/digests, untrusted provenance → INCOMPLETE.
- S-18: producer fakes `destroyed`/response, recomputes observation digest, untrusted provenance → cleanup unknown.
- S-19: producer fakes conformance `passed`/policy `active`, recomputes artifacts/digests, untrusted registry → unknown.
- S-20: trusted registry digest/anchor mismatch or external provenance rejected → no confirmation.
- S-21: producer supplies a self-consistent registry with a fake anchor → rejected; no trusted context.
- S-22: entry ID exists under two types; resolver omits type → FAIL/ambiguous.
- S-23: historical snapshot missing; verifier tries latest → FAIL/INCOMPLETE; no fallback.
- S-24: producer injects fake `VerifierContext`/trust override → ignored/rejected.
- S-25: external result is self-signed/self-generated, all digests recomputed → unverified/INCOMPLETE.
- S-26: self-consistent external result with every digest → INCOMPLETE (F-08).
- S-27: nested registry entry mutated after context snapshot → FAIL via contextDigest (F-11).
- S-28: validator function/descriptor replaced after snapshot → FAIL (F-09).
- S-29: verificationTime/context replaced mid-verification → FAIL (F-09).
- S-30: producer asserts local anchor authenticity; no FER authentication → limitation/residual (F-10).
- S-31: original deployment context mutated after snapshot → current operation continues (F-11).
- S-32: private snapshot/nested entry mutated after snapshot → FAIL via contextDigest (F-11).
- S-33: descriptor unchanged but executable validator substituted → FAIL (F-12).
- S-34: v0.2.3.3 registry snapshot with v0.2.3.3.1 context digest → accepted without rehash (F-13).
- S-35: no obligation vs null vs empty artifacts → O-01/O-10/O-11 distinct (M-01).
- S-36: duplicate/extra/metadata/digest conditions together → first §11.3 row wins (M-01).
- S-37: schema digest has no validator/schema artifact → O-05 INCOMPLETE (M-02).
- S-38: remote `$ref`, unresolved local `$ref`, invalid JSON or duplicate JSON keys → O-13 FAIL (M-02).
- S-39: exact_bytes requested for output artifacts → no output exact-byte comparison (M-02).
- S-40: validator exception/timeout → O-15 FAIL (M-02).
- S-41: schema artifact digest/descriptor/registry mismatch → FAIL, not INCOMPLETE (R-A01).
- S-42: hung validator in an interruptible deployment boundary → abort/terminate FAIL; unterminatable → no PASS (R-A02).
- S-43: null/empty/partial/missing-output fixtures use full base definitions and combined precedence → one result each (R-A03).

Remaining counterexamples: consistent local tamper (accepted residual), provider-specific policies,
untrusted provenance availability/no external verification and no executed implementation/tests.

## 13. Publication status

- Branch: `docs/fer-v0.2.3.3.5`
- Files: `docs/fer-execution-contract-v0.2.3.3.5.md`, `docs/fer-v0.2.3.3.5-review-package.md`
- v0.2.3.3.4 documents unchanged.
- Issue #9 remains open; no merge, no implementation authorization.
- Implementation authorization: **NONE**.