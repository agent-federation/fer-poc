# FER v0.2.3.3.11 review package

**Status:** DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED.
**Baseline:** v0.2.3.3.10 `4ef4663def80b6acc209fc26c809f3ec50e5224b`; v0.2.3.3.10 and earlier documents are unchanged.
**Implementation authorization:** NONE.

This package records the SA-09 independent-predicate preservation correction on top of v0.2.3.3.10.
It does not close unscheduled R7 findings, does not close the audit, does not implement or execute
tests, does not validate providers and does not authorize deployment.

## 1. Files changed

- `docs/fer-execution-contract-v0.2.3.3.11.md` — SA-09 independent predicate preservation.
- `docs/fer-v0.2.3.3.11-review-package.md` — this package.

No v0.2.3.3.10 or earlier document, runtime code, adapter, test, package file, RFC #46, DSH #35 or
architecture-gate change.

## 2. Normative change summary (v0.2.3.3.11 vs v0.2.3.3.10)

- **SA-09:** §11.0 adds per-predicate dependency granularity for every check (context-independent /
  context-dependent / mixed), with deterministic aggregation. Context admission does not stop
  independent evaluation: a FAIL from any independently evaluable mandatory predicate dominates an
  admission INCOMPLETE; context-dependent predicates cannot establish trusted success without
  admitted context; invalid context/anchor/registry integrity keeps fail-closed FAIL while
  independent predicates are still evaluated/recorded; mid-verification mutation remains all-checks-
  FAIL abort with prior evidence discarded.
- §2.1 SA-08 matrix and aggregation paragraph updated for independent predicate preservation;
  missing/ambiguous context rows aggregate FAIL>INCOMPLETE, cleanup independent FAIL→failed else
  unknown; invalid-context rows force context-dependent FAIL while independent predicates recorded;
  mid-mutation abort unchanged.
- §10.1 rewritten to 8-step deterministic pipeline: producer structural validation (including
  cleanup evidence schema) → VerifierContext admission classification (does not stop independent
  evaluation) → independent predicate evaluation for all admission states → context-dependent
  resolution only if ADMITTED (prohibited under INCOMPLETE/FAIL) → cleanup/context predicates →
  cleanup verdict → verdict aggregation → report serialization. SA-06 cleanup pipeline/claim-
  override protections preserved.
- §11/§11.1/§11.3 classify independent vs context-dependent predicates per check:
  output-digest independent rows O-01/O-02/O-03/O-04/O-06/O-07/O-08/O-09/O-10/O-11/O-12 and parser
  checks vs context rows O-05a–f/O-13 schema refs/O-14/O-15/O-16; output-limit local predicates vs
  provider-reported trusted completeness; capabilities placement/egress/TTL/context-independent
  digest vs attestation/time-dependent normalization; cleanup independent failure/observation
  predicates vs trusted policy/registry/destruction confirmation.
- Review package adds SA-09 matrix, fixtures `SA09-F01…F07`, T-121–T-127, S-72–S-78, cross-section
  audit and revision history. Unscheduled R7 findings remain open; SA-08 not independently closed.

## 2.1 F-01–F-04 targeted dispositions

| F | Sev | Problem | Normative change | Section | Test | Status | Residual |
| --- | --- | --- | --- | --- | --- | --- | --- |
| F-01 | High | Digest over self-generated stream evidence was not provenance | Unified `EvidenceProvenance`/`VerificationTrust`; provider stream evidence requires trusted-registry/external provenance; unverified cannot establish complete | §2.1, §9, §11 | T-54, T-58 | CLOSED at contract level | Provider provenance artifact availability |
| F-02 | High | Policy/schema/conformance/status provenance was metadata-only | Schema/conformance/status artifacts with provenance, registry digest/anchor, trusted vs untrusted modes, historical policy/status checks | §2.1, §8, §11 | T-55, T-60 | CLOSED at contract level | Trusted registry/external policy evidence |
| F-03 | High | Destruction observation digest was self-generated provenance | Destruction observation carries `EvidenceProvenance`; verified provenance required; self-generated digest is unknown/INCOMPLETE | §2.1, §7, §8, §11 | T-56, T-59 | CLOSED at contract level | Provider response/provenance availability |
| F-04 | Medium | Binding did not bind resource generation/tag | `resourceGeneration`/`executionIdTag` in binding, `resourceIdReuse` capability, revalidation before destructive operation | §7, §12 | T-57 | CLOSED at contract level | Provider ID reuse/reuse guarantee |

| F-05 | High | External verification result was producer-resolvable/self-asserted | `external_verified` explicitly **DEFERRED**; no external verifier context exists; producer `result:'verified'` is unverified/INCOMPLETE; extension types documented but not accepted | §2.3 | T-62, T-66, T-67 | DEFERRED | External verifier trust boundary not defined in FER |
| F-06 | High | Producer-supplied `VerificationTrust` could establish its own trust context | `VerifierContext` separated from producer `VerificationInput`; anchor/registry/schema validators/verification time are verifier deployment inputs; producer overrides rejected; one immutable context per operation | §2.1 | T-63, T-68, T-70 | CLOSED at contract level | Local deployment trust remains an explicit assumption |
| F-07 | Medium | Registry entry identity/digest preimage/membership underspecified | `RegistryEntry`/`RegistrySnapshot`, exact entry digest preimage, registry digest over sorted identities, payload-type mapping, mandatory independent entry-order validation, membership/historical snapshot rules | §2.1, §2.2 | T-64, T-65, T-69, T-71, T-74, T-75, T-100, T-103 | PARTIALLY_RESOLVED pending independent re-audit (V6-02/V6-06 corrected) | Registry operational correctness remains deployment responsibility |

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
| R-A03 | Reproducible fixtures | Byte-literal grammar; fully specified bases/contexts; exact complete patches for every FIX-O-01–FIX-O-36; all matching rows and outcomes; recomputed digests; no execution claimed | Review package §2.2.1 | T-10, T-92, T-94, T-95, T-102, T-104 | ADDRESSED at contract level pending independent re-audit |

These are contract-level dispositions, not implementation or independent approval.
### 2.1.1 V6 finding disposition matrix (independent audit comment 7892314929)

Statuses are contract-level dispositions pending independent re-audit; no finding is marked implemented or independently closed.

| Finding | Sev | Disposition | Correction / rationale | Sections | Tests | Status |
| --- | --- | --- | --- | --- | --- | --- |
| V6-01 | High | Corrected | Re-evaluated every FIX-O fixture against literal §11.3 order; corrected FIX-O-12 (metadata/digest match then O-09), FIX-O-16/19/20/36 (receipt metadata and digest match artifact bytes so O-14/O-13 is reached), FIX-O-21/22 (dependent schema/registry/validator/request digests updated so O-13 is reached); all matching rows enumerated; FIX-O-33 made distinct. | §11.3, §11.4; review §2.2.1 | T-10, T-92, T-94, T-95, T-104 | ADDRESSED at contract level |
| V6-02 | High | Corrected | §2.2 validates `RegistryEntry.payload` against exactly one payload schema per `entryType` (`SchemaArtifactPayload`, `ConformanceEvidencePayload`, `PolicyStatusPayload`, `StreamEvidencePayload`, `DestructionObservationPayload`); provenance is validated separately and never from entry payloads. | §2.1, §2.2 | T-75, T-103 | ADDRESSED at contract level |
| V6-03 | Medium | Corrected | §11.3 O-13 explicitly includes invalid UTF-8 and assigns `fer.integrity.invalid-utf8`; §11.4 mandates strict UTF-8 decoding rejecting first invalid sequence with no replacement-character fallback; limitation mandatory list updated. | §11.3, §11.4, §14 | T-94, T-96 | ADDRESSED at contract level |
| V6-04 | Medium | Corrected | One byte-literal grammar `b64:<base64>` with decoded byte length; non-UTF-8 bytes are not described as UTF-8 text; all fixture bytes and schema artifacts materialized; raw-byte hash vs §8 artifactDigest distinction explicit. | Review §2.2.1 | T-94, T-95, T-102 | ADDRESSED at contract level |
| V6-05 | Medium | Corrected | `contextDigest` preimage uses actual `schemaValidators` key (not `validatorBindings`), canonical `registrySnapshots` order by `(registryId, registryVersion)`, binding serialization without `validate`; old `.6` preimages invalid and recomputed; domain unchanged. | §2.1, §2.5 | T-84, T-99 | ADDRESSED at contract level |
| V6-06 | Medium | Clarified without digest change | `registryDigest` remains over the sorted `(entryType, entryId, entryDigest)` set; canonical `entries` order is an explicit mandatory independent validation step (non-canonical array invalid even if digest matches). Determinism is provided by the mandatory order check; digest algorithm unchanged. | §2.1 table, §2.2 | T-74, T-100 | ADDRESSED at contract level (clarification) |
| V6-07 | Medium | Corrected | §3.1.1 defines canonical ordering for outputs, limitations, checks, providerClaims tuple, attempts, observations, recovery multiple arrays, VerificationInput providerResponses/providerBindings/destructionObservations/streamEvidence/artifacts; receipt/report/ledger digests use canonicalized content; array permutation cannot diverge or cause ledger conflict. | §3.1.1, §9, §10, §13 | T-101 | ADDRESSED at contract level |
| V6-08 | Low | Corrected | FIX-O-18 remains timeout-loop fixture; FIX-O-33 is now a distinct abort-race fixture (`RACE_IMPL`, validator resolves true after abort observed → O-15 timeout). No duplicate fixture remains. | Review §2.2.1 | T-95, T-98 | ADDRESSED at contract level |
| V6-09 | Low | Corrected | Canonical table and combined C-23/C-24/C-25/C-26/C-27/C-28/C-35 rows enumerate all matching rows; O-06/O-08/O-09/O-12 scopes clarified; prior C-24 O-12 and C-25 O-08/O-09 observations are addressed by exact materialization (see notes in combined table). | §11.3; review §2.2.1 | T-92, T-104 | ADDRESSED at contract level |
| V6-10 | Medium | Corrected | Every FIX-O-01–FIX-O-36 delta is a complete replacement object or exact patch against fully specified Base-0/A/A2/B objects and named contexts; all missing fields (second duplicate metadata, out-dup metadata, duplicate receipt output, artifact data length, extra metadata, schema/registry/validator digest chains) are materialized; per-fixture output-digest/1 expected outcome included. | Review §2.2.1 | T-95, T-102 | ADDRESSED at contract level |
| V6-11 | Medium | Accepted bounded residual | §7 states pre-terminate generation check is best-effort, not an atomic fence; adapters SHOULD use atomic terminate-if-generation/tag where supported; ID reuse TOCTOU is an accepted residual; confirmed teardown still requires post-termination evidence. Implementation consequence: no atomic fencing/ownership claim; adapter-specific conditional terminate test required if claimed. | §7, §17; review §9 | T-57 (residual note) | ACCEPTED_RESIDUAL (documented) |
| V6-12 | Low | Corrected | §11.4 limits local `$ref` to same-document JSON Pointer fragments (`#`/`#/...`); plain-name `$anchor` fragments are unsupported → O-13 `schema-ref-unresolved`; `$id` does not rebase same-document resolution; no remote fetch. | §11.4 | T-97 | ADDRESSED at contract level |
| V6-13 | Low | Corrected | §11.3 O-15 and §11.4 classify non-boolean resolution, throw/rejection, abort observed before result commit (abort wins over late `true`), and committed result before abort; unterminatable remains `schema-validator-unterminated`. | §11.3, §11.4 | T-98 | ADDRESSED at contract level |
| V6-14 | Low | Corrected | §11.4 defines invalid schema as strict UTF-8 JSON without duplicate keys plus Draft 2020-12 meta-schema validation; failure is O-13 `schema-invalid`; meta-schema validation is deployment-owned. | §11.4 | T-97 | ADDRESSED at contract level |
| V6-15 | Low | Corrected | Review §11 now summarizes only the actual .6→.7 delta and states that the remainder is carried from v0.2.3.3.6. | Review §11 | Documentation review | ADDRESSED at contract level |

### 2.1.2 Previous finding disposition matrix

All dispositions are contract-level only; none is an implementation or independent-audit closure. This revision changes no runtime code and does not close Issue #9.

| Finding range | Disposition | Notes / tests |
| --- | --- | --- |
| A-01–A-12 (implementation audit, `docs/audit-01.md`) | UNCHANGED / runtime scope | No runtime, adapter or test change; architecture gate remains open. These are not contract-level findings. |
| G-01–G-11 | CLOSED at contract level | Prior traceability retained; T-10 and fixture corrections affect G-01/G-05/G-07/G-12 references. |
| G-12 | PARTIAL | Schema/sections complete; executable fixtures/two-implementation matrix remain pending (RV-18). |
| RV-01–RV-17, RV-19, RV-20 | CLOSED at contract level | Prior traceability retained; canonical arrays strengthen RV-02/RV-20; T-01–T-127 remain specifications. |
| RV-18 | PARTIALLY_RESOLVED | Fixture materialization improved (V6-01/V6-04/V6-10), but no shared executable files or two-implementation execution exists. T-22 remains meta. |
| F-01–F-04, F-06, F-08–F-13 | CLOSED at contract level | Prior dispositions retained; F-09/F-13 contextDigest preimage corrected in this revision. |
| F-05 | DEFERRED | `external_verified` remains deferred; no external verifier accepted. |
| F-07 | PARTIALLY_RESOLVED | Audit downgraded F-07 due to V6-02/V6-06; both corrected in this revision; independent re-audit pending. |
| M-01 | PARTIALLY_RESOLVED | Fixture contradictions corrected (V6-01), all matching rows enumerated; pending independent review. |
| M-02 | PARTIALLY_RESOLVED | Payload/UTF-8/schema/validator edge cases corrected (V6-02/03/12/13/14); pending independent review. |
| R-A01 | ADDRESSED at contract level | Missing = INCOMPLETE; mismatch = FAIL remains; V6-03 closes invalid-UTF-8 classification gap. |
| R-A02 | ADDRESSED at contract level; deployment assumption | Timeout arbitration boundary remains deployment-owned; abort-race rule added. |
| R-A03 | ADDRESSED at contract level pending independent re-audit | Audit marked PARTIALLY_ADDRESSED due to V6-01/V6-04/V6-10; all three corrected with materialized fixtures and recomputed digests. |
| N-01–N-19, N-21–N-24 | CLOSED at contract level | Prior dispositions retained; tests remain specifications. |
| N-20 | ACCEPTED_RESIDUAL | Consistent local tamper remains an accepted bounded residual. |
| X-01–X-20 | CLOSED at contract level | Prior dispositions retained; X-08 unknown-code registry now assigns `invalid-utf8`. |
| S-01–S-43 | SPECIFIED (not executed) | Adversarial self-review scenarios retained; S-35–S-43 remain fixture/precedence specifications; new S-44–S-52 added for V6 corrections. |
| D-01–D-36, AC-01–AC-26 | TRACEABLE | Contract-level decisions/acceptance criteria remain as recorded in v0.2.1/v0.2.2 history; no implementation claim. |


### 2.1.3 Stage A R7-01–R7-05 disposition matrix

Statuses are contract-level dispositions pending independent re-audit; none is implemented or independently closed.

| Finding | Original defect | Exact correction | New normative text (location) | Fixture / vector |
| --- | --- | --- | --- | --- |
| R7-01 | `AbsencePolicy.responseShapeDigest` was required and "verified" with no preimage or mismatch outcome. | Define exact domain-separated preimage over the resolved `ResponseShape` payload; require resolution from `response_shape` entry; define mismatch outcome and limitation. | `responseShapeDigest = sha256("fer.response-shape.v0.2\n" + JCS(ResponseShape))` over exact resolved payload (not entry envelope/schema artifact); mismatch → cleanup `unknown`/`cleanup/1` INCOMPLETE with `fer.integrity.response-shape-digest-mismatch` + `fer.integrity.cleanup-unconfirmed` (§8.1; §11.1). | Vector `R7-V01` = `RS_ABS_B` and `sha256:00724a8e…6ac1`; mismatch fixture `R7-F01` with policy digest `ZERO`. T-105. |
| R7-02 | Registry payload types omit `provenance`, but §8.1/§11.4 required verifying artifact provenance. | Define verifier-constructed `trusted_registry` provenance from validated anchor/snapshot/entry; forbid provenance in payload; separate integrity, membership and provenance. | Constructed object `{kind:'trusted_registry', registryId, registryVersion, registryDigest, entryType, entryId, entryDigest, trustAnchorRef}` from validated `VerifierContext`/snapshot/entry; payload provenance field fails strict validation; integrity/membership/provenance distinct (§2.1, §2.2, §8.1, §11.4). | Fixture `R7-F02`: Base-B `S_B` payload has no provenance; constructed object for `schema-b`; expected FIX-O-15 path remains deterministic. T-106. |
| R7-03 | Producer evidence citing trusted_registry was not required to equal the trusted payload fields that determine complete/truncated/destroyed. | Require exact evidence-to-payload comparison excluding only listed fields (`provenance`; stream also `evidenceDigest`); compare explicit provenance to constructed provenance; define mismatch outcome for stream and destruction. | Evidence minus excluded fields MUST equal resolved payload; SA-02 Option A: explicit `providerTotalBytes:null` is invalid/rejected at ingress, absence is compared as absence and maps to null only in `evidenceDigest` preimage; mismatch/missing/multiple → affected check FAIL (`output-limit/1`, or `cleanup/1` with cleanupVerdict failed) with mandatory `fer.integrity.registry-payload-mismatch` (and `cleanup-failed`), never complete/destroyed/PASS/confirmed (§2.1, §2.2, §8.1, §9). | Adversarial `R7-F03a`: trusted stream payload `truncated`, producer evidence `complete`, recomputed evidenceDigest — rejected FAIL. `R7-F03b`: destruction evidence `observedAt` differs from payload — cleanup/1 FAIL/failed. T-107. |
| R7-04 | "Downgraded to `documented`" could upgrade a `declared` claim to `documented`, enabling confirmed cleanup and changing `capabilityDigest`. | Define total order and monotone non-increasing normalization formula; enumerate missing/expired/foreign-subject/rejected/unverified outcomes; normalize before `capabilityDigest`. | Total order `declared < documented < tested_once < attested`; `normalizedAssurance = min(claim.assurance, validAttestation ? 'attested' : 'documented')`; invalid/missing attestation adds `fer.integrity.attestation-not-verified`; invalid attestation metadata omitted from normalized descriptor; declared never becomes documented (§7; §11.1). | Fixtures `R7-F04a…h`: declared+expired/missing/valid stays declared; attested+expired/missing → documented+limitation; tested_once+foreign → documented+limitation. T-108. |
| R7-05 | Producer-controlled `providerResponses` could confirm absence although response bytes are unauthenticated and `responseDigest` proves consistency only. | Declare caller-supplied unauthenticated semantics; prohibit confirmed cleanup from these bytes alone; define mandatory trust limitation and cleanup outcome. | `providerResponses` are caller/producer-supplied unauthenticated bytes; `responseDigest` is integrity only; any confirmation based solely on them is `cleanup/1` INCOMPLETE / `cleanupVerdict:'unknown'` with mandatory `fer.trust.provider-response-unauthenticated` + `fer.integrity.cleanup-unconfirmed`; never confirmed/PASS; `provider_confirmed_absent` name does not assert authenticity (§8.1, §11.1, §14). | Fixture `R7-F05`: crafted 404 `AbsenceResponseEvidence` with correct `responseDigest` `sha256:4df9af5e…6bc2`; expected cleanup unknown with both limitations. T-109. |

### 2.1.4 Remaining R7 findings (open, not addressed in Stage A)

The following findings from audit comment `7893567860` were reviewed and are deliberately left open for later staged revisions. No status is silently changed to resolved.

| Finding | Sev | Status | Short reason / required later work |
| --- | --- | --- | --- |
| R7-06 | Medium | OPEN | FIX-O-26 declared vs computed `artifactDigest` ambiguity; fix fixture/rule later. |
| R7-07 | Medium | OPEN | FIX-O-33 race outcome depends on deployment-internal commit/observe protocol. |
| R7-08 | Medium | OPEN | Named `contextId` values missing; context digests not independently reproducible. |
| R7-09 | Medium | OPEN | Validator binding key lookup vs descriptor scan ambiguity. |
| R7-10 | Medium | ADDRESSED at contract level pending re-audit (was OPEN in v0.2.3.3.8) | Snapshot identity uniqueness and duplicate/conflicting rejection rules added (§2.1, §2.2, §8.1, §10.1; SA-01). |
| R7-11 | Medium | OPEN | Entry registryId/registryVersion vs enclosing snapshot binding rule missing. |
| R7-12 | Medium | OPEN | Base fixture wire requests contain explicit `null` optional fields. |
| R7-13 | Low-Med | OPEN | O-13 parsing applicability when `schema:null` ambiguous. |
| R7-14 | Low-Med | OPEN | Producer-claims tuple order contradiction with permutation rule. |
| R7-15 | Low | OPEN | `inputDigests` code-point vs JCS/UTF-16 key ordering note incorrect. |
| R7-16 | Low | OPEN | JCS tie-break over `Uint8Array` artifact data undefined. |
| R7-17 | Low-Med | OPEN | `Attestation.scope` / `acceptedHttpStatus` canonical set ordering missing. |
| R7-18 | Low | OPEN | Parsed conformance artifact field equality scope underspecified. |
| R7-19 | Low | OPEN | `policyRef` grammar escaping ambiguous. |
| R7-20 | Low-Med | OPEN | `egressMode`/`isolation` capability predicate consumption unclear. |
| R7-21 | Low | OPEN | Lifecycle mutable/immutable field lists incomplete. |
| R7-22 | Low | OPEN | `exact_bytes` target and strict JSON/BOM rules for absence bodies unclear. |
| R7-23 | Low-Med | OPEN | Schema-byte failure limitation code (UTF-8/JSON/schema-invalid) ambiguous. |
| R7-24 | Low | OPEN | Duplicate `streamEvidence` IDs / exit-claim NOT_EVALUATED limitation unassigned. |
| R7-25 | Low-Med | OPEN | Validator function reference deep-copy rule for JS closures ambiguous. |
| R7-26 | Low | OPEN | Destruction `responseDigest` preimage/comparison source undefined. |

The independent re-audit statuses for earlier V6 findings are also preserved without silent upgrade: V6-01, V6-02, V6-05, V6-07, V6-08, V6-10 and V6-13 remain `PARTIALLY_RESOLVED`; V6-11 remains `ACCEPTED_RESIDUAL`; V6-03, V6-04, V6-06, V6-09, V6-12, V6-14 and V6-15 are `RESOLVED` at contract level per that audit. Stage A does not alter those status claims.

### 2.1.5 Stage closure disposition matrix (v0.2.3.3.9)

Statuses are contract-level dispositions pending independent re-audit; nothing is implemented, executed or independently closed.

| Finding | Defect | Exact correction / new normative text | Fixture / vector / test |
| --- | --- | --- | --- |
| **SA-06** | §10 mapped `cleanupVerdict` from producer-controlled receipt `cleanup`, contradicting §11.1 evaluated unknown/failed outcomes. | §10.1 defines 7-stage pipeline: parse/structural rejection (invalid schema/forbidden pair/`not_attempted` → entire input rejected, no report) → evidence/schema → resolution/provenance → digests/bindings → predicate (failed > unknown > confirmed) → claim-consistency table (receipt claims cannot override/upgrade; any mismatch adds `cleanup-claim-mismatch`) → report serialization validation. `cleanupVerdict` derives from evaluated `cleanup/1`, not receipt copy. Condition/precedence tables resolve all required cases. | `SA06-F01…F12` in §2.6; exact receipts/claims/evidence; T-110. |
| **SA-05** | Attestation scope unchecked; irrelevant attestation preserved `attested`; config digest type/matching and providerLookup normalization undefined. | §7 defines `ClaimScope` closed token list (9 canonical tokens), non-empty/unique/known scope, exact claim token required, unknown/missing/empty/duplicate/malformed invalid with `attestation-not-verified`, extra valid tokens allowed but unrelated doesn't attest claim; subject matching rules + `configurationDigest: Digest`; providerLookup normalized with `validAttestation=false`; valid scope sorted in normalized descriptor/`capabilityDigest`. | `SA05-F01…F08` in §2.7; exact claims/attestations and normalized assurance; T-111. |
| **SA-01** | ResponseShape snapshot selector undefined; `schemaArtifactDigest` mismatch had no outcome. | §8.1 binds the selected snapshot to policy `registryRef.{registryId,registryVersion}`; response shape, schema artifact, conformance and policy status resolve in that same snapshot; no latest/first fallback; missing/ambiguous → unknown (`policy-unavailable`/`registry-snapshot-ambiguous`), responseShapeDigest mismatch → unknown (`response-shape-digest-mismatch`), schemaArtifactDigest/artifactId mismatch → unknown (`response-shape-schema-mismatch`). | `SA01-F01…F07` in §2.8; exact snapshots/shapes/digests; T-112. |
| **SA-02** | `providerTotalBytes?: number` vs "when present integer" vs absent/null digest normalization contradiction. | Option A chosen: `providerTotalBytes?: number`; explicit null invalid/rejected at strict schema ingress before digest/equality; absence only; validation order fixed; digest preimage `providerTotalBytes ?? null` maps absence to sentinel only; equality presence/value explicit. | `SA02-F01…F04` in §2.9 with expected preimages/digests; T-113. |
| **R7-10** | Duplicate/conflicting snapshots same `(registryId, registryVersion)` unrejected; provenance resolution ambiguous. | §2.1/§2.2 make snapshot identity unique per context; duplicates (identical or conflicting) invalid; duplicate entries/logical key invalid; no first/last/cherry-pick; no trusted provenance; cleanup resolution unknown with `registry-snapshot-ambiguous` + cleanup-unconfirmed. | `SA01-F01/F02/F03` duplicate/conflict fixtures; T-114. |
| **V6-F16** | FIX-O-16 expected O-14 but `{"ok":false}\n` satisfied SCHEMA_B (`ok:boolean`), so normative predicate yields O-16 PASS. | Materialized FIX-O-16 output/artifact changed to schema-invalid `{"ok":"no"}\n` (12 bytes, `b64:eyJvayI6Im5vIn0K`, `sha256:3baeb0dad385a1819da209383a5b3b090cf911c07e6690cbe462abb9cfbe6ba4`), receipt output/artifactBytes updated; O-14 schema-validation-failed is now reachable; old expectation invalid because boolean false is valid per schema. | FIX-O-16 row/helpers corrected in §2.2.1; hash re-verification updated; T-115. |
| **SA-03** | Destruction observation uniqueness and carried digest binding undefined. | §8.1 requires unique `observationId`; duplicates → cleanup/1 FAIL/failed with `destruction-observation-invalid`; missing → unknown; payload/provenance mismatch → failed with `registry-payload-mismatch`; carried `ConfirmedEvidence.destructionObservationDigest` MUST equal recomputation over resolved payload fields; mismatch/missing → failed; no confirmed destruction. | `SA03-F01…F03` in §2.10 with exact payload/evidence/digests; T-116. |
| **SA-07** | §11.1 evidence enumeration omitted `observed_absent_after_termination` and diverged from §8.1. | §8.1 canonical evidence-kind inventory table lists all Confirmed/Unknown/Failed/NotAttempted kinds, receipt allowance, outcome and R7-05 override; §10.1 and §11.1 enumerate same kinds including `observed_absent_after_termination`; report serialization references inventory. | `SA07-F01` observed_absent providerResponses override fixture; review inventory; T-117. |

### 2.1.6 Remaining unscheduled findings (not closed)

R7-06, R7-07, R7-08, R7-09, R7-11, R7-12, R7-13, R7-14, R7-15, R7-16, R7-17, R7-18, R7-19,
R7-20, R7-21, R7-22, R7-23, R7-24, R7-25 and R7-26 remain OPEN; V6-11 remains ACCEPTED_RESIDUAL;
V6-01/V6-10 remain partially resolved pending re-audit of the FIX-O-16 correction. R7-10 is
addressed at contract level above pending independent re-audit. No prior finding is silently
closed.

**Self-review before publication.** The author re-read the changed sections for receipt-controlled
override paths, contradictions between evidence validation and report serialization, producer-
controlled digest/reference trust, snapshot selection ambiguity, attestation scope bypass,
null/type/schema/digest disagreement, duplicate evidence/registry resolution and fixture outcome
determinism. The identified contradictions were fixed in §7, §8.1, §9, §10, §10.1, §11.1 and the
review fixtures (SA-06, SA-05, SA-01, SA-02, R7-10, SA-03, SA-07, V6-F16). No additional
unresolved contradiction within the changed scope was found; the explicitly open unscheduled R7
findings (including R7-26 destruction `responseDigest` preimage) remain listed above.

### 2.1.7 V6-F16 explanation

The v0.2.3.3.7/v0.2.3.3.8 FIX-O-16 fixture materialized `{"ok":false}\n` against `SCHEMA_B`
(`type:"object"`, `required:["ok"]`, `properties.ok.type:"boolean"`, `additionalProperties:false`).
That document is schema-valid (`ok` is boolean false), so `json-schema-2020-12` returns true and
the normative §11.3 result is **O-16 PASS**, not O-14 FAIL. The previous expectation was therefore
invalid/not reproducible. v0.2.3.3.9 changes the fixture input to `{"ok":"no"}\n` (12 bytes,
base64 `eyJvayI6Im5vIn0K`, SHA-256
`sha256:3baeb0dad385a1819da209383a5b3b090cf911c07e6690cbe462abb9cfbe6ba4`), which violates
`properties.ok.type:"boolean"` and yields O-14 `schema-validation-failed`. `outF`/`artF` and
`receipt.outputLimits.artifactBytes = 12` are updated; SCHEMA_B and other digests are unchanged.

### 2.1.8 SA-08 VerifierContext admission boundary disposition

Status: ADDRESSED at contract level pending independent re-audit; not implemented or independently closed.

| Item | Disposition / normative text | Sections |
| --- | --- | --- |
| Contradiction | v0.2.3.3.9 §2.1 prescribed INCOMPLETE/FAIL for missing/invalid VerifierContext while §10.1 steps 1–2 put VerifierContext in producer strict-schema parsing and rejected entire input with no report. | — |
| Separated result domains | Producer-controlled request/receipt/`VerificationInput` structural failure → hard rejection: no `VerificationReport`, no verdict, no ledger append. `VerifierContext` is deployment-owned configuration, NOT producer input; its failures produce deterministic context-admission reports (or fail-closed abort report) and never PASS/confirmed. | §2.1 SA-08; §10.1 steps 1–2; §11 |
| Missing VerifierContext | Admission `INCOMPLETE`: independent predicates evaluated for every check; context-dependent predicates cannot PASS; context-dependent execution checks `INCOMPLETE` unless an independent mandatory predicate FAILs; if independent execution FAIL → report `verdict:'FAIL'`, else `INCOMPLETE`; `cleanup/1` FAIL/failed if independent cleanup FAIL else INCOMPLETE/unknown; admission limitations `fer.trust.verifier-context-missing` + `fer.integrity.cleanup-unconfirmed` plus all independent failed-predicate limitations; no PASS/confirmed. | §2.1 matrix; §10.1 steps 2–5; §11.0 |
| Structurally invalid VerifierContext | Strict schema/unknown/missing/wrong type, non-canonical snapshot/entry order, malformed/mismatched `contextDigest` preimage → admission `FAIL`: independent predicates still evaluated/recorded; context-dependent checks forced FAIL; report `verdict:'FAIL'`; `cleanup/1` FAIL/failed; limitations `fer.trust.verifier-context-invalid` + `fer.integrity.cleanup-failed` plus all independent failed-predicate limitations. | §2.1 matrix; §10.1 steps 2–5; §11.0 |
| Invalid trust anchor | Missing/mismatched/conflicting `trustAnchorRef` vs deployment anchor → admission `FAIL`: independent predicates still evaluated/recorded; context-dependent checks forced FAIL; report `verdict:'FAIL'`; `cleanup/1` FAIL/failed; limitations `fer.trust.trust-anchor-invalid` + `fer.integrity.cleanup-failed` plus all independent failed-predicate limitations. | §2.1 matrix; §10.1 steps 2–5; §11.0 |
| Registry integrity failure | `registryDigest`/`entryDigest` mismatch, invalid payload/membership, malformed snapshot, non-canonical entries order → admission `FAIL`: independent predicates still evaluated/recorded; context-dependent checks forced FAIL; report `verdict:'FAIL'`; `cleanup/1` FAIL/failed; limitations `fer.trust.registry-integrity-failure` + `fer.integrity.cleanup-failed` plus all independent failed-predicate limitations. | §2.1 matrix; §10.1 steps 2–5; §11.0 |
| Missing/ambiguous historical snapshot | Duplicate/conflicting snapshot identity or duplicate entries → admission `INCOMPLETE`: independent predicates evaluated; context-dependent checks INCOMPLETE unless independent FAIL → FAIL; `cleanup/1` FAIL/failed if independent cleanup FAIL else INCOMPLETE/unknown; limitations `fer.integrity.registry-snapshot-ambiguous` + `cleanup-unconfirmed` plus independent failed-predicate limitations; no trusted provenance. Missing historical snapshot in valid unique context is normal resolution miss (step 4): affected checks INCOMPLETE, independent FAIL still dominates, cleanup unknown, `fer.integrity.policy-unavailable` + `cleanup-unconfirmed`; no latest fallback. | §2.1 matrix; §8.1; §10.1 steps 2–5; §11.0 |
| Source vs private context mutation | Original source-context mutation after private snapshot creation → no failure; continue on isolated admitted snapshot (normal report). Private snapshot/nested entry/validator/time mutation, `contextDigest` recheck mismatch or anchor/registry replacement → fail-closed context-mutation abort report `verdict:'FAIL'`, all checks FAIL, previously evaluated evidence discarded, `cleanup/1` FAIL/failed, limitations `fer.trust.context-mutation` + `fer.integrity.cleanup-failed`; no PASS/confirmed. | §2.1 matrix/rules; §10.1 step 4 |
| Combinations | Producer structural rejection always wins (no report). For present context, FAIL admission conditions dominate INCOMPLETE admission conditions; all applicable mandatory limitations collected; missing context cannot assess other context properties (INCOMPLETE). | §2.1 SA-08 matrix |
| Independent predicate preservation (SA-09) | Context admission never stops independent predicate evaluation; independent mandatory FAIL dominates admission INCOMPLETE; context-dependent predicates cannot PASS without admitted context; all limitations accumulated; report verdict FAIL>INCOMPLETE; cleanup verdict failed if independent cleanup FAIL else unknown under incomplete admission; invalid admission remains FAIL/failed; mid-mutation all FAIL evidence discarded. | §2.1; §10.1; §11.0; §11.1; §11.3 |
| No fallback / no untrusted evidence | Producer-supplied `VerifierContext`/`trustAnchorRef`/`registryDigest`/`registrySnapshot` never overrides; strict producer unknown field → producer rejection; otherwise ignored/untrusted. No latest snapshot fallback, no permissive verification, no PASS/confirmed without valid trusted context. | §2.1; §10.1 step 2; §11 verdict rules |
| SA-06 regression check | Existing 7 cleanup pipeline rules preserved after renumbering to 8 steps (admission gate inserted at step 2); receipt claims/limitations still cannot override evaluated cleanup; structural producer rejection still no report; context-admission reports skip claim-consistency and ignore receipt claims; execution/cleanup verdict independence preserved. | §10/§10.1; T-110; §2.1.5 |
| T-matrix | T-118 (all SA-08 boundary cases), T-119 (combination/precedence), T-120 (cross-section no PASS/confirmed without valid context). | §6 |

### 2.1.9 Cross-section VerifierContext consistency audit (SA-08)

Searched the full contract for VerifierContext/trust-anchor/contextDigest failure semantics:
§2.1 (definition/rules/SA-08 matrix), §2.2 registry identity/digests, §2.3 external verification,
§8.1 registration/trust boundary, §9 VerificationInput context comment, §10 structural rejection and
verdict mapping, §10.1 pipeline steps 1–8, §11 check inventory/verdict rules, §11.1 predicates,
§14 limitations, §15 compatibility, §17 residual risks. The prior contradiction (VerifierContext in
producer strict-schema rejection vs §2.1 INCOMPLETE/FAIL) is removed: producer request/receipt/
VerificationInput rejection alone yields no report; VerifierContext cases map deterministically to
context-admission/abort reports per §2.1 SA-08; no fallback/latest/permissive path remains; no report
can establish PASS/confirmed without valid trusted context. Missing historical snapshot remains a
normal resolution miss (INCOMPLETE/unknown), while duplicate/conflicting snapshot identity is
ambiguous snapshot set (INCOMPLETE/unknown); structural/contextDigest/anchor/registry-integrity
failures are FAIL/failed; source-context mutation after snapshot is not a failure; private/mid-
verification mutation is fail-closed abort. No additional contradictory VerifierContext outcome was
found in the changed scope.

### 2.1.10 SA-09 independent-predicate preservation disposition

Status: ADDRESSED at contract level pending independent re-audit; not implemented or independently closed. SA-08 remains ADDRESSED at contract level pending independent re-audit and is not silently upgraded.

| Item | Disposition / normative text | Sections |
| --- | --- | --- |
| Problem A | v0.2.3.3.10 forced entire context-dependent checks INCOMPLETE, suppressing independently evaluable FAILs (output-digest O-02/O-03/O-08/O-09, output-limit local violations, capabilities placement/TTL/egress). | §2.1 aggregation; §10.1 step 3/5; §11.0; §11.1; §11.3 |
| Problem B | §2.1 said context-independent checks normal while §10.1 step 2 stopped steps 3–8 on admission failure. | §10.1 revised deterministic 8-step pipeline; step 2 classifies admission without stopping independent evaluation; step 3 independent predicates always; step 4 context-dependent resolution prohibited under non-admitted context; steps 5–8 aggregate/serialize deterministically |
| Dependency granularity | Per-predicate classification for every check: context-independent, context-dependent, mixed; receipts claims never suppress independent failures or mandatory limitations. | §11.0 predicate dependency matrix; §11.1; §11.3 |
| Aggregation invariant | FAIL from any independently evaluable mandatory predicate dominates an admission INCOMPLETE outcome; all mandatory limitations accumulate; context-dependent predicates cannot establish trusted success; no PASS/confirmed without admitted context. | §2.1; §10.1 step 5/7; §11.0 |
| Missing/ambiguous context | Independent predicates still evaluated; independent FAIL → affected check FAIL and overall verdict FAIL; otherwise affected context-dependent checks INCOMPLETE and verdict INCOMPLETE; cleanup/1 FAIL/failed if independent cleanup FAIL else INCOMPLETE/unknown; admission limitations preserved. | §2.1 SA-08 matrix; §10.1; §11.0 |
| Invalid context/anchor/registry integrity | Fail-closed admission FAIL preserved; trusted evidence rejected; context-dependent predicates forced FAIL; independent predicates still evaluated/recorded and independent FAIL limitations added; verdict FAIL, cleanup failed. | §2.1 SA-08 matrix; §10.1; §11.0 |
| Mid-verification mutation | Existing all-checks-FAIL abort preserved; all previously evaluated independent/context evidence discarded/overwritten FAIL; verdict FAIL, cleanup failed; `context-mutation` + `cleanup-failed`. | §2.1; §10.1 step 4; §11.0 |
| Pipeline continuation/prohibition | Under ADMISSION_INCOMPLETE/FAIL: producer validation, independent predicate evaluation, aggregation and report serialization continue; context-dependent registry/policy/schema-validator/trusted stream/destruction/provenance/payload-binding resolution is prohibited; no trusted success. | §10.1 steps 1–8 |
| SA-06 regression | Cleanup evidence inventory, predicate precedence failed>unknown>confirmed, claim-consistency table and receipt-override protections preserved; context-admission aggregation never confirms and receipt claims ignored for admission outcomes. | §10.1; §11.0; T-110; T-121–T-127 |

### 2.1.11 Predicate dependency matrix (summary; normative table in contract §11.0)

| Check | Independent predicates | Context-dependent predicates | Non-admitted aggregation |
| --- | --- | --- | --- |
| `contract/1`, `request-binding/1`, `task-binding/1`, `placement/1`, `input-digest/1`, `egress-policy/1`, `lifecycle/1`, `producer-claims/1` | all listed predicates (strict schema/digests/ids/limits/lifecycle/claims) | none | evaluate normally for every admission; any FAIL → overall FAIL |
| `output-digest/1` | §11.3 O-01/O-02/O-03/O-04/O-06/O-07/O-08/O-09/O-10/O-11/O-12 + strict UTF-8/JSON/duplicate-key/non-finite parser checks for supplied schema-target artifacts | O-05a–O-05f, schema-ref/remote/unresolved/invalid-schema sub-predicates of O-13, O-14/O-15, schema PASS O-16 | independent FAIL dominates admission INCOMPLETE (earliest independent FAIL row in §11.3 order); O-01 NOT_APPLICABLE if no independent FAIL; else INCOMPLETE; no PASS |
| `output-limit/1` | maxima equality, enforcement unsupported, artifactBytes reconciliation/duplicate outputs, bytes/data length, local retained/observed/providerTotalBytes bounds/consistency, malformed local outputLimits, adapter_enforced truncation | provider_reported trusted stream evidence resolution, evidenceDigest, provenance/payload binding, provider complete confirmation | independent FAIL → FAIL; else INCOMPLETE; no trusted success |
| `capabilities/1` | descriptor schema/fields, configuration provider/slug/API version/configDigest vs actualPlacement, egress/TTL value predicates, capabilityDigest equality when normalization context-independent | attestation validity/time/subject/config-digest/scope normalization via verificationTime, normalized assurance/capabilityDigest when attestation present, termination/cleanup assurance compatibility | independent FAIL → FAIL; else INCOMPLETE; no trusted success |
| `cleanup/1` | confirmed execution_lookup subject in receipt, duplicate observationId, carried destructionObservationDigest mismatch over supplied fields, valid FailedEvidence teardown_failed, providerResponses-only condition | trusted registry policy/shape/schema/conformance/status, provenance/payload binding, trusted destruction resolution/digest, responseDigest policy predicates, trusted confirmation | independent FAIL → cleanup/1 FAIL/cleanupVerdict failed; else INCOMPLETE/unknown (provider-response-unauthenticated if applicable); never confirmed |

### 2.1.12 Cross-section consistency audit (SA-09)

Re-read §2.1 SA-08 matrix/aggregation, §7 assurance normalization, §8.1 cleanup evidence, §9 output-limit/stream rules, §10/§10.1 pipeline, §11 check inventory/verdict rules,
§11.0 dependency matrix, §11.1 predicate details, §11.3 output-digest table/SA-09 row classification,
§11.4 schema validation, §14 limitations, §15 compatibility, §17 residuals. Removed contradictions:
- "context-independent checks evaluated normally" vs "stop steps 3–8" — replaced with one 8-step
  deterministic procedure where independent predicates always run and context-dependent resolution
  is prohibited only for non-admitted context.
- Forced whole-check INCOMPLETE — replaced with per-predicate aggregation; independent FAIL dominates
  admission INCOMPLETE; context-dependent predicates cannot PASS without admitted context.
- Context-admission report verdict fixed solely INCOMPLETE — now report verdict aggregates FAIL if
  any independent execution predicate FAILs, otherwise INCOMPLETE; cleanupVerdict failed if
  independent cleanup FAIL, otherwise unknown; invalid admission always FAIL/failed.
- Missing historical snapshot remains normal resolution miss (not admission failure) and independent
  FAIL dominates there by normal verdict rules; ambiguous snapshot set admission INCOMPLETE follows
  same independent aggregation; mid-verification mutation remains all-checks-FAIL discard.
- No new digest domains/vectors; existing constants remain valid.
No additional contradiction in the changed scope was found; SA-06 cleanup pipeline/override
protections confirmed preserved after renumbering.

### 2.2.1 Fixture byte grammar and fully specified bases

**Byte-literal grammar.** Every byte sequence in this package is written as `b64:<standard RFC 4648 base64 with padding>` with its decoded byte length stated in the adjacent `bytes` field or constants table; no whitespace is allowed. The canonical contents are: `done\n` = `b64:ZG9uZQo=` (5 bytes), `second\n` = `b64:c2Vjb25kCg==` (7 bytes), `{"ok":true}\n` = `b64:eyJvayI6dHJ1ZX0K` (12 bytes), `{"ok":false}\n` = `b64:eyJvayI6ZmFsc2V9Cg==` (13 bytes), `not-json\n` = `b64:bm90LWpzb24K` (9 bytes, valid UTF-8 / invalid JSON), `{"ok":true,"ok":false}\n` = `b64:eyJvayI6dHJ1ZSwib2siOmZhbHNlfQo=` (23 bytes, duplicate key), `bad\n` = `b64:YmFkCg==` (4 bytes), `x` = `b64:eA==` (1 byte), and `FF FE` = `b64://4=` (2 bytes, malformed UTF-8). `data` values in collected artifacts below use this grammar and are decoded by the fixture harness into `Uint8Array`; `bytesBase64` fields carry the exact base64 body after the `b64:` prefix.

**Materialized schema/registry constants.** Registry identity is `registryId="fer-fixture-registry"`, `registryVersion="1"`, `entryType="schema_artifact"`. `SchemaArtifactPayload` is `{artifactId, bytesBase64, artifactDigest, provider:"fake-provider", providerApiVersion:"2026-01-01", mediaType:"application/schema+json"}` where `artifactDigest = sha256("fer.evidence-artifact.v0.2\n" + JCS({artifactId, bytesBase64}))`.

| Constant | Value |
| --- | --- |
| `SCHEMA_B (artifactDigest/expectedOutput.schema)` | `sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437` |
| `SCHEMA_B raw-byte SHA-256 (reference only)` | `sha256:e9238182a8ca27929800a9ba0e45dd70054ef745da258804501fe7593a574e1d` |
| `SCHEMA_B bytesBase64 (160 bytes)` | `eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCJ0eXBlIjoib2JqZWN0IiwicmVxdWlyZWQiOlsib2siXSwicHJvcGVydGllcyI6eyJvayI6eyJ0eXBlIjoiYm9vbGVhbiJ9fSwiYWRkaXRpb25hbFByb3BlcnRpZXMiOmZhbHNlfQ==` |
| `SCHEMA_B_ENTRY (entryDigest)` | `sha256:d3f7a13ce075b599ab324678d763831139cba605110bf19e1874f6a70d16bdcb` |
| `REGISTRY_B (registryDigest)` | `sha256:6c879a541687b83a74daae1c4235b13172ddf0f9ff2034b073ad3f60777d3e07` |
| `SCHEMA_R (remote-ref schema artifactDigest)` | `sha256:487f81d333cb879b945a5b4c5438155c4007fd7f24bd8642a11e9972845c960c` |
| `SCHEMA_R bytesBase64 (99 bytes)` | `eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCIkcmVmIjoiaHR0cHM6Ly9leGFtcGxlLmNvbS9zY2hlbWEuanNvbiJ9` |
| `SCHEMA_R_ENTRY` | `sha256:b890d4fed9973e0c8010221153ffec23c8d9e95ca0dee1fb30054e46bc90c228` |
| `REGISTRY_R` | `sha256:c1487085efdc8bff9f217acabfce7b42ba99c4b641554e16bd9223158276c568` |
| `SCHEMA_U (unresolved-local schema artifactDigest)` | `sha256:9c9405c9a59f9c89cf3a5a44c883178c6107ef7b8e1752f090f2f12ee8f8ed0f` |
| `SCHEMA_U bytesBase64 (116 bytes)` | `eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCIkZGVmcyI6eyJ4Ijp7InR5cGUiOiJib29sZWFuIn19LCIkcmVmIjoiIy8kZGVmcy9taXNzaW5nIn0=` |
| `SCHEMA_U_ENTRY` | `sha256:0eb63797abd7dcfa7b393ea3e4ec7f773703ce28c3a218ba440b7421d16f4196` |
| `REGISTRY_U` | `sha256:ed9565f6c5b233a94a33260b0bf3f6910f6f0e468aa547c242ccd7d6a7801946` |
| `REGISTRY_Z (payload artifactDigest=ZERO)` | `sha256:a2e6e02c5cdfd38e4952556b6d1bf6d0db4453f69adb0612861cb648d3f6e686` |
| `REGISTRY_31 (entryDigest=ZERO)` | `sha256:cbf4cae1b4e2d91c68bb30f001a42fb714b653958c5ceaa72aa2c87521eae46b` |
| `REGISTRY_EMPTY (no entries)` | `sha256:fc41d6e31e40e86628568a07a706efd55b54a9a84e1a3831f96991faabae27ec` |
| `VALIDATOR_B_IMPL (deployment artifact; opaque)` | `sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92` |
| `HANG_IMPL (deployment artifact; opaque)` | `sha256:56cd64e265da696fbde74f3c82f9782bf86ee8ac103f43c84f5022ef37fbde4e` |
| `UNTERM_IMPL (deployment artifact; opaque)` | `sha256:a5300cb48e79629cda3a69b3a821c4a3ff15fb818263b2fd2685a0680026b69f` |
| `THROWS_IMPL (deployment artifact; opaque)` | `sha256:93f480f22e4552565656f20483c8d702489aee6fdf5d1ee147233355370ec269` |
| `RACE_IMPL (deployment artifact; opaque)` | `sha256:08692e4cc30ac154116d1263b3ae4a407c0564421f6e8cc128b81df751a7b6d5` |
| `ZERO` | `sha256:0000000000000000000000000000000000000000000000000000000000000000` |
| `IN_DIGEST` | `sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453` |
| `CAPABILITY_DIGEST` | `sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa` |

**Base-B schema entry** (`S_B`): payload = `{"artifactId":"schema-b","bytesBase64":"eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCJ0eXBlIjoib2JqZWN0IiwicmVxdWlyZWQiOlsib2siXSwicHJvcGVydGllcyI6eyJvayI6eyJ0eXBlIjoiYm9vbGVhbiJ9fSwiYWRkaXRpb25hbFByb3BlcnRpZXMiOmZhbHNlfQ==","artifactDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437","provider":"fake-provider","providerApiVersion":"2026-01-01","mediaType":"application/schema+json"}`; `entryDigest` = `sha256:d3f7a13ce075b599ab324678d763831139cba605110bf19e1874f6a70d16bdcb`; snapshot `registryDigest` = `sha256:6c879a541687b83a74daae1c4235b13172ddf0f9ff2034b073ad3f60777d3e07`.

**Remote-ref schema entry** (`S_R`): payload = `{"artifactId":"schema-remote","bytesBase64":"eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCIkcmVmIjoiaHR0cHM6Ly9leGFtcGxlLmNvbS9zY2hlbWEuanNvbiJ9","artifactDigest":"sha256:487f81d333cb879b945a5b4c5438155c4007fd7f24bd8642a11e9972845c960c","provider":"fake-provider","providerApiVersion":"2026-01-01","mediaType":"application/schema+json"}`; `entryDigest` = `sha256:b890d4fed9973e0c8010221153ffec23c8d9e95ca0dee1fb30054e46bc90c228`; snapshot `registryDigest` = `sha256:c1487085efdc8bff9f217acabfce7b42ba99c4b641554e16bd9223158276c568`.

**Unresolved-local schema entry** (`S_U`): payload = `{"artifactId":"schema-unresolved","bytesBase64":"eyIkc2NoZW1hIjoiaHR0cHM6Ly9qc29uLXNjaGVtYS5vcmcvZHJhZnQvMjAyMC0xMi9zY2hlbWEiLCIkZGVmcyI6eyJ4Ijp7InR5cGUiOiJib29sZWFuIn19LCIkcmVmIjoiIy8kZGVmcy9taXNzaW5nIn0=","artifactDigest":"sha256:9c9405c9a59f9c89cf3a5a44c883178c6107ef7b8e1752f090f2f12ee8f8ed0f","provider":"fake-provider","providerApiVersion":"2026-01-01","mediaType":"application/schema+json"}`; `entryDigest` = `sha256:0eb63797abd7dcfa7b393ea3e4ec7f773703ce28c3a218ba440b7421d16f4196`; snapshot `registryDigest` = `sha256:ed9565f6c5b233a94a33260b0bf3f6910f6f0e468aa547c242ccd7d6a7801946`.

**Named snapshots.** Every snapshot has `registryId="fer-fixture-registry"`, `registryVersion="1"` and an `entries` array. `S_B` = `{registryId, registryVersion, entries:[Base-B entry {registryId, registryVersion, entryType:"schema_artifact", entryId:"schema-b", payload:<Base-B schema payload above>, entryDigest:SCHEMA_B_ENTRY}], registryDigest:REGISTRY_B}`; `S_R`/`S_U` are identical with the remote/unresolved payload and `entryId`/`entryDigest`/`registryDigest` from the table; `S_Z` = `S_B` with `entries[0].payload.artifactDigest=ZERO`, `entries[0].entryDigest=sha256:0cfb7126a240ee57027b4b362fb52bfb016f344f8bd8c1bd37fa4f6ab843b07f`, `registryDigest=REGISTRY_Z`; `S_31` = `S_B` with `entries[0].entryDigest=ZERO`, `registryDigest=REGISTRY_31`; `S_EMPTY` = `{registryId, registryVersion, entries:[], registryDigest:REGISTRY_EMPTY}`. Every field is therefore fully determined; `entryDigest`/`registryDigest` preimages are §2.2.

**Validator bindings.** `BIND_B` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/json-schema-2020-12/1.0.0","implementationDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92"}`; `BIND_R` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92","schemaDigest":"sha256:487f81d333cb879b945a5b4c5438155c4007fd7f24bd8642a11e9972845c960c"},"implementationRef":"deployment://validator/json-schema-2020-12/1.0.0","implementationDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92"}`; `BIND_U` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92","schemaDigest":"sha256:9c9405c9a59f9c89cf3a5a44c883178c6107ef7b8e1752f090f2f12ee8f8ed0f"},"implementationRef":"deployment://validator/json-schema-2020-12/1.0.0","implementationDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92"}`; `BIND_BAD_DESC` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92","schemaDigest":"sha256:0000000000000000000000000000000000000000000000000000000000000000"},"implementationRef":"deployment://validator/json-schema-2020-12/1.0.0","implementationDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92"}`; `BIND_BAD_IMPL` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:4602febc707deb1e4538ed12d9e8f0bf1a4a54c51a5f6e19dd42b88aa723de92","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/json-schema-2020-12/1.0.0","implementationDigest":"sha256:0000000000000000000000000000000000000000000000000000000000000000"}`; `BIND_THROWS` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:93f480f22e4552565656f20483c8d702489aee6fdf5d1ee147233355370ec269","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/throws/1","implementationDigest":"sha256:93f480f22e4552565656f20483c8d702489aee6fdf5d1ee147233355370ec269"}`; `BIND_HANG` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:56cd64e265da696fbde74f3c82f9782bf86ee8ac103f43c84f5022ef37fbde4e","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/hang/1","implementationDigest":"sha256:56cd64e265da696fbde74f3c82f9782bf86ee8ac103f43c84f5022ef37fbde4e"}`; `BIND_RACE` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:08692e4cc30ac154116d1263b3ae4a407c0564421f6e8cc128b81df751a7b6d5","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/race/1","implementationDigest":"sha256:08692e4cc30ac154116d1263b3ae4a407c0564421f6e8cc128b81df751a7b6d5"}`; `BIND_UNTERM` = `{"descriptor":{"validatorId":"json-schema-2020-12","validatorVersion":"1.0.0","validatorDigest":"sha256:a5300cb48e79629cda3a69b3a821c4a3ff15fb818263b2fd2685a0680026b69f","schemaDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"},"implementationRef":"deployment://validator/unterminatable/1","implementationDigest":"sha256:a5300cb48e79629cda3a69b3a821c4a3ff15fb818263b2fd2685a0680026b69f"}`. Each binding omits `validate` (the deployment implementation identified by `implementationRef`/`implementationDigest`); descriptor and implementation digests are equal for valid bindings.

**VerifierContext variants.** Each context has `trustAnchorRef="anchor-fixture"`, `verificationTime="2026-01-01T00:00:05Z"`, and the §2.1 canonical preimage (sorted `registrySnapshots`; `schemaValidators` keyed by schema digest; bindings without `validate`).

| Context | registrySnapshots | schemaValidators | contextDigest |
| --- | --- | --- | --- |
| `CTX_A` | `[]` | `{}` | `sha256:e631ee0a1df96d2ccf4059fc69baaeed4d2778fc096f499e8c3bef54e6cfcfee` |
| `CTX_B` | `[S_B]` | `{SCHEMA_B:BIND_B}` | `sha256:5c8f1bed77b334a126f207aa15f03f42724f37a63c13857878e04652c1714ed7` |
| `CTX_B_NOVAL` | `[S_B]` | `{}` | `sha256:344fafc9bba374790cbf0663e5870d3b8524d6fd6420f63db8bb3aaefca4a3df` |
| `CTX_R` | `[S_R]` | `{SCHEMA_R:BIND_R}` | `sha256:957b1ef62a2b9ead10d451531b6943ca288c38e8f74276de87ef05afa7f566a0` |
| `CTX_U` | `[S_U]` | `{SCHEMA_U:BIND_U}` | `sha256:fa6b000df59609a0aab9e37805da4c2b5ceaefc110da8e6ae05a94a1bffa3fea` |
| `CTX_Z` | `[S_Z]` | `{SCHEMA_B:BIND_B}` | `sha256:b40735c0618da57c616ea00027a83af03cf1a2b49043bacb24608079fe7a6402` |
| `CTX_EMPTY` | `[S_EMPTY]` | `{SCHEMA_B:BIND_B}` | `sha256:1434a4746eeb25638a12519618c39ad1d246bd9a653b2e3992170c8e41efa9a1` |
| `CTX_BAD_DESC` | `[S_B]` | `{SCHEMA_B:BIND_BAD_DESC}` | `sha256:97ecbf4b286e71091351d844dad539b1ab98c3b4fee097f51340c562e18a5697` |
| `CTX_BAD_ENTRY` | `[S_31]` | `{SCHEMA_B:BIND_B}` | `sha256:bb238d3a9a9f5272a991bcdff8ecfb1f6a015e8648bef2cb671bea22bbfe7d99` |
| `CTX_BAD_IMPL` | `[S_B]` | `{SCHEMA_B:BIND_BAD_IMPL}` | `sha256:f49497cc025900e4cd63ef58bb4e582165197f71f9c2c7a55c385d07dd1a7935` |
| `CTX_RACE` | `[S_B]` | `{SCHEMA_B:BIND_RACE}` | `sha256:6f8ca99c0d6cf919bf851fb33864e6610f638aceffee8e30ac00b247d07db4d6` |
| `CTX_UNTERM` | `[S_B]` | `{SCHEMA_B:BIND_UNTERM}` | `sha256:6237bded2ff163a12b955108f20bffa4f366b644dd4ac1c4759ebdaefa86da10` |
| `CTX_THROWS` | `[S_B]` | `{SCHEMA_B:BIND_THROWS}` | `sha256:b8c07b4d4b32d117df04cfa96ce9ddd0a7788afc59bc887196035f800018e492` |
| `CTX_HANG` | `[S_B]` | `{SCHEMA_B:BIND_HANG}` | `sha256:f674ea2382e8e19e8e268e4a3edba1a8ab78c26ad75c36a9e369ce95063bfd66` |

**Fully specified fixture bases.** `request`, `receipt`, `artifacts`, `capabilities` and `verifierContext` are complete fixture objects; `verificationInput` also carries empty canonical arrays `providerResponses=[]`, `providerBindings=[]`, `destructionObservations=[]`, `streamEvidence=[]`. A fixture patch below replaces the named path(s) in full and leaves every other field unchanged; `verifierContext` is replaced by the named context constant. `data` uses `b64:` grammar.

**Base-0**

```json
{
 "artifacts": null,
 "capabilities": {
  "configuration": {
   "egressMode": "deny_all",
   "pollIntervalMs": 100,
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default",
   "waitTimeoutMs": 1000
  },
  "descriptorVersion": "0.2",
  "technical": {
   "create": {
    "assurance": "documented",
    "evidenceRef": "fixture://create",
    "value": "idempotent"
   },
   "egress": {
    "assurance": "documented",
    "evidenceRef": "fixture://egress",
    "value": "enforced"
   },
   "isolation": {
    "assurance": "documented",
    "evidenceRef": "fixture://isolation",
    "value": "isolated"
   },
   "recovery": {
    "idempotencyKey": {
     "assurance": "documented",
     "evidenceRef": "fixture://idem",
     "value": "supported"
    },
    "providerLookup": {
     "assurance": "documented",
     "lookupKey": "executionId",
     "operation": "lookupByExecutionId",
     "value": "supported"
    },
    "providerResourceId": {
     "assurance": "documented",
     "evidenceRef": "fixture://resource-id",
     "value": "supported"
    }
   },
   "resourceIdReuse": {
    "assurance": "documented",
    "evidenceRef": "fixture://reuse",
    "value": "forbidden"
   },
   "termination": {
    "assurance": "documented",
    "evidenceRef": "fixture://termination",
    "value": "async"
   },
   "ttl": {
    "assurance": "documented",
    "evidenceRef": "fixture://ttl",
    "value": "provider_enforced"
   }
  }
 },
 "receipt": {
  "actualPlacement": {
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default"
  },
  "capabilityDigest": "sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa",
  "cleanup": {
   "cleanup": "unknown",
   "evidence": {
    "detail": "fixture teardown unknown",
    "kind": "teardown_unknown",
    "observedAt": "2026-01-01T00:00:02Z"
   }
  },
  "contractVersion": "0.2",
  "createdAt": "2026-01-01T00:00:00Z",
  "durationMs": 1000,
  "egress": {
   "mode": "deny_all"
  },
  "endReason": "completed",
  "endedAt": "2026-01-01T00:00:01Z",
  "executionId": "exec-0",
  "exitCode": 0,
  "ferVersion": "0.2.0",
  "inputDigests": {
   "in-1": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453"
  },
  "limitations": [],
  "outputLimits": {
   "artifactBytes": 0,
   "enforcement": "adapter",
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "stderr": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   },
   "stdout": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   }
  },
  "outputs": [],
  "policyVersion": "policy-1",
  "producerClaims": {
   "checkerId": "fixture-checker",
   "checkerVersion": "1",
   "claims": [
    {
     "checkId": "fer.claim.exit-code",
     "outcome": "PASS"
    },
    {
     "checkId": "fer.claim.egress-policy",
     "outcome": "PASS"
    }
   ]
  },
  "providerExecutionId": "sbx-fixture",
  "requestDigest": "sha256:9c44e7ad5431a920b1e012d5663a23dbfc7b2eaf3ca7341cbe4445228b6120d5",
  "startedAt": "2026-01-01T00:00:00Z",
  "status": "completed",
  "taskId": "task-fixture"
 },
 "request": {
  "command": "true",
  "contractVersion": "0.2",
  "cwd": "/tmp/fer",
  "egress": {
   "mode": "deny_all"
  },
  "executionId": "exec-0",
  "expectedOutput": {
   "paths": [],
   "schema": null
  },
  "inputs": [
   {
    "bytes": 6,
    "digest": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453",
    "id": "in-1",
    "mediaType": "text/plain",
    "path": "/tmp/fer/in.txt"
   }
  ],
  "limits": {
   "commandTimeoutSeconds": 60,
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "ttlSeconds": 300
  },
  "policyVersion": "policy-1",
  "taskId": "task-fixture"
 },
 "verifierContext": "CTX_A"
}
```

**Base-A**

```json
{
 "artifacts": [
  {
   "bytes": 5,
   "data": "b64:ZG9uZQo=",
   "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
   "id": "out",
   "mediaType": "text/plain",
   "path": "/tmp/fer/out.txt"
  }
 ],
 "capabilities": {
  "configuration": {
   "egressMode": "deny_all",
   "pollIntervalMs": 100,
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default",
   "waitTimeoutMs": 1000
  },
  "descriptorVersion": "0.2",
  "technical": {
   "create": {
    "assurance": "documented",
    "evidenceRef": "fixture://create",
    "value": "idempotent"
   },
   "egress": {
    "assurance": "documented",
    "evidenceRef": "fixture://egress",
    "value": "enforced"
   },
   "isolation": {
    "assurance": "documented",
    "evidenceRef": "fixture://isolation",
    "value": "isolated"
   },
   "recovery": {
    "idempotencyKey": {
     "assurance": "documented",
     "evidenceRef": "fixture://idem",
     "value": "supported"
    },
    "providerLookup": {
     "assurance": "documented",
     "lookupKey": "executionId",
     "operation": "lookupByExecutionId",
     "value": "supported"
    },
    "providerResourceId": {
     "assurance": "documented",
     "evidenceRef": "fixture://resource-id",
     "value": "supported"
    }
   },
   "resourceIdReuse": {
    "assurance": "documented",
    "evidenceRef": "fixture://reuse",
    "value": "forbidden"
   },
   "termination": {
    "assurance": "documented",
    "evidenceRef": "fixture://termination",
    "value": "async"
   },
   "ttl": {
    "assurance": "documented",
    "evidenceRef": "fixture://ttl",
    "value": "provider_enforced"
   }
  }
 },
 "receipt": {
  "actualPlacement": {
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default"
  },
  "capabilityDigest": "sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa",
  "cleanup": {
   "cleanup": "unknown",
   "evidence": {
    "detail": "fixture teardown unknown",
    "kind": "teardown_unknown",
    "observedAt": "2026-01-01T00:00:02Z"
   }
  },
  "contractVersion": "0.2",
  "createdAt": "2026-01-01T00:00:00Z",
  "durationMs": 1000,
  "egress": {
   "mode": "deny_all"
  },
  "endReason": "completed",
  "endedAt": "2026-01-01T00:00:01Z",
  "executionId": "exec-a",
  "exitCode": 0,
  "ferVersion": "0.2.0",
  "inputDigests": {
   "in-1": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453"
  },
  "limitations": [],
  "outputLimits": {
   "artifactBytes": 5,
   "enforcement": "adapter",
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "stderr": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   },
   "stdout": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   }
  },
  "outputs": [
   {
    "bytes": 5,
    "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
    "id": "out",
    "mediaType": "text/plain",
    "path": "/tmp/fer/out.txt"
   }
  ],
  "policyVersion": "policy-1",
  "producerClaims": {
   "checkerId": "fixture-checker",
   "checkerVersion": "1",
   "claims": [
    {
     "checkId": "fer.claim.exit-code",
     "outcome": "PASS"
    },
    {
     "checkId": "fer.claim.egress-policy",
     "outcome": "PASS"
    }
   ]
  },
  "providerExecutionId": "sbx-fixture",
  "requestDigest": "sha256:8079902347752bb808bd51f6379b37f33fc31661465dc444d592b22e3b014e88",
  "startedAt": "2026-01-01T00:00:00Z",
  "status": "completed",
  "taskId": "task-fixture"
 },
 "request": {
  "command": "true",
  "contractVersion": "0.2",
  "cwd": "/tmp/fer",
  "egress": {
   "mode": "deny_all"
  },
  "executionId": "exec-a",
  "expectedOutput": {
   "paths": [
    "/tmp/fer/out.txt"
   ],
   "schema": null
  },
  "inputs": [
   {
    "bytes": 6,
    "digest": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453",
    "id": "in-1",
    "mediaType": "text/plain",
    "path": "/tmp/fer/in.txt"
   }
  ],
  "limits": {
   "commandTimeoutSeconds": 60,
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "ttlSeconds": 300
  },
  "policyVersion": "policy-1",
  "taskId": "task-fixture"
 },
 "verifierContext": "CTX_A"
}
```

**Base-A2**

```json
{
 "artifacts": [
  {
   "bytes": 5,
   "data": "b64:ZG9uZQo=",
   "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
   "id": "out",
   "mediaType": "text/plain",
   "path": "/tmp/fer/out.txt"
  },
  {
   "bytes": 7,
   "data": "b64:c2Vjb25kCg==",
   "digest": "sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4",
   "id": "out2",
   "mediaType": "text/plain",
   "path": "/tmp/fer/second.txt"
  }
 ],
 "capabilities": {
  "configuration": {
   "egressMode": "deny_all",
   "pollIntervalMs": 100,
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default",
   "waitTimeoutMs": 1000
  },
  "descriptorVersion": "0.2",
  "technical": {
   "create": {
    "assurance": "documented",
    "evidenceRef": "fixture://create",
    "value": "idempotent"
   },
   "egress": {
    "assurance": "documented",
    "evidenceRef": "fixture://egress",
    "value": "enforced"
   },
   "isolation": {
    "assurance": "documented",
    "evidenceRef": "fixture://isolation",
    "value": "isolated"
   },
   "recovery": {
    "idempotencyKey": {
     "assurance": "documented",
     "evidenceRef": "fixture://idem",
     "value": "supported"
    },
    "providerLookup": {
     "assurance": "documented",
     "lookupKey": "executionId",
     "operation": "lookupByExecutionId",
     "value": "supported"
    },
    "providerResourceId": {
     "assurance": "documented",
     "evidenceRef": "fixture://resource-id",
     "value": "supported"
    }
   },
   "resourceIdReuse": {
    "assurance": "documented",
    "evidenceRef": "fixture://reuse",
    "value": "forbidden"
   },
   "termination": {
    "assurance": "documented",
    "evidenceRef": "fixture://termination",
    "value": "async"
   },
   "ttl": {
    "assurance": "documented",
    "evidenceRef": "fixture://ttl",
    "value": "provider_enforced"
   }
  }
 },
 "receipt": {
  "actualPlacement": {
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default"
  },
  "capabilityDigest": "sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa",
  "cleanup": {
   "cleanup": "unknown",
   "evidence": {
    "detail": "fixture teardown unknown",
    "kind": "teardown_unknown",
    "observedAt": "2026-01-01T00:00:02Z"
   }
  },
  "contractVersion": "0.2",
  "createdAt": "2026-01-01T00:00:00Z",
  "durationMs": 1000,
  "egress": {
   "mode": "deny_all"
  },
  "endReason": "completed",
  "endedAt": "2026-01-01T00:00:01Z",
  "executionId": "exec-a2",
  "exitCode": 0,
  "ferVersion": "0.2.0",
  "inputDigests": {
   "in-1": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453"
  },
  "limitations": [],
  "outputLimits": {
   "artifactBytes": 12,
   "enforcement": "adapter",
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "stderr": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   },
   "stdout": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   }
  },
  "outputs": [
   {
    "bytes": 5,
    "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
    "id": "out",
    "mediaType": "text/plain",
    "path": "/tmp/fer/out.txt"
   },
   {
    "bytes": 7,
    "digest": "sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4",
    "id": "out2",
    "mediaType": "text/plain",
    "path": "/tmp/fer/second.txt"
   }
  ],
  "policyVersion": "policy-1",
  "producerClaims": {
   "checkerId": "fixture-checker",
   "checkerVersion": "1",
   "claims": [
    {
     "checkId": "fer.claim.exit-code",
     "outcome": "PASS"
    },
    {
     "checkId": "fer.claim.egress-policy",
     "outcome": "PASS"
    }
   ]
  },
  "providerExecutionId": "sbx-fixture",
  "requestDigest": "sha256:698bb179c0c32a571eba3378f612c01c0a77bc314cb7116e98f217cc2bf4472b",
  "startedAt": "2026-01-01T00:00:00Z",
  "status": "completed",
  "taskId": "task-fixture"
 },
 "request": {
  "command": "true",
  "contractVersion": "0.2",
  "cwd": "/tmp/fer",
  "egress": {
   "mode": "deny_all"
  },
  "executionId": "exec-a2",
  "expectedOutput": {
   "paths": [
    "/tmp/fer/out.txt",
    "/tmp/fer/second.txt"
   ],
   "schema": null
  },
  "inputs": [
   {
    "bytes": 6,
    "digest": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453",
    "id": "in-1",
    "mediaType": "text/plain",
    "path": "/tmp/fer/in.txt"
   }
  ],
  "limits": {
   "commandTimeoutSeconds": 60,
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "ttlSeconds": 300
  },
  "policyVersion": "policy-1",
  "taskId": "task-fixture"
 },
 "verifierContext": "CTX_A"
}
```

**Base-B**

```json
{
 "artifacts": [
  {
   "bytes": 12,
   "data": "b64:eyJvayI6dHJ1ZX0K",
   "digest": "sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726",
   "id": "out-json",
   "mediaType": "application/json",
   "path": "/tmp/fer/out.json"
  }
 ],
 "capabilities": {
  "configuration": {
   "egressMode": "deny_all",
   "pollIntervalMs": 100,
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default",
   "waitTimeoutMs": 1000
  },
  "descriptorVersion": "0.2",
  "technical": {
   "create": {
    "assurance": "documented",
    "evidenceRef": "fixture://create",
    "value": "idempotent"
   },
   "egress": {
    "assurance": "documented",
    "evidenceRef": "fixture://egress",
    "value": "enforced"
   },
   "isolation": {
    "assurance": "documented",
    "evidenceRef": "fixture://isolation",
    "value": "isolated"
   },
   "recovery": {
    "idempotencyKey": {
     "assurance": "documented",
     "evidenceRef": "fixture://idem",
     "value": "supported"
    },
    "providerLookup": {
     "assurance": "documented",
     "lookupKey": "executionId",
     "operation": "lookupByExecutionId",
     "value": "supported"
    },
    "providerResourceId": {
     "assurance": "documented",
     "evidenceRef": "fixture://resource-id",
     "value": "supported"
    }
   },
   "resourceIdReuse": {
    "assurance": "documented",
    "evidenceRef": "fixture://reuse",
    "value": "forbidden"
   },
   "termination": {
    "assurance": "documented",
    "evidenceRef": "fixture://termination",
    "value": "async"
   },
   "ttl": {
    "assurance": "documented",
    "evidenceRef": "fixture://ttl",
    "value": "provider_enforced"
   }
  }
 },
 "receipt": {
  "actualPlacement": {
   "provider": "fake-provider",
   "providerApiVersion": "2026-01-01",
   "slug": "fake-default"
  },
  "capabilityDigest": "sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa",
  "cleanup": {
   "cleanup": "unknown",
   "evidence": {
    "detail": "fixture teardown unknown",
    "kind": "teardown_unknown",
    "observedAt": "2026-01-01T00:00:02Z"
   }
  },
  "contractVersion": "0.2",
  "createdAt": "2026-01-01T00:00:00Z",
  "durationMs": 1000,
  "egress": {
   "mode": "deny_all"
  },
  "endReason": "completed",
  "endedAt": "2026-01-01T00:00:01Z",
  "executionId": "exec-b",
  "exitCode": 0,
  "ferVersion": "0.2.0",
  "inputDigests": {
   "in-1": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453"
  },
  "limitations": [],
  "outputLimits": {
   "artifactBytes": 12,
   "enforcement": "adapter",
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "stderr": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   },
   "stdout": {
    "completeness": {
     "kind": "adapter_enforced",
     "limitBytes": 1,
     "reason": "adapter_budget",
     "value": "truncated"
    },
    "observedBytes": 1,
    "retainedBytes": 1
   }
  },
  "outputs": [
   {
    "bytes": 12,
    "digest": "sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726",
    "id": "out-json",
    "mediaType": "application/json",
    "path": "/tmp/fer/out.json"
   }
  ],
  "policyVersion": "policy-1",
  "producerClaims": {
   "checkerId": "fixture-checker",
   "checkerVersion": "1",
   "claims": [
    {
     "checkId": "fer.claim.exit-code",
     "outcome": "PASS"
    },
    {
     "checkId": "fer.claim.egress-policy",
     "outcome": "PASS"
    }
   ]
  },
  "providerExecutionId": "sbx-fixture",
  "requestDigest": "sha256:c2939fded7c5e787d5aa6b704d4f613a56a432dabe4dd971756a742a251b0448",
  "startedAt": "2026-01-01T00:00:00Z",
  "status": "completed",
  "taskId": "task-fixture"
 },
 "request": {
  "command": "true",
  "contractVersion": "0.2",
  "cwd": "/tmp/fer",
  "egress": {
   "mode": "deny_all"
  },
  "executionId": "exec-b",
  "expectedOutput": {
   "paths": [
    "/tmp/fer/out.json"
   ],
   "schema": "sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"
  },
  "inputs": [
   {
    "bytes": 6,
    "digest": "sha256:7d3f9b6284c6f36e77b425cac882e8fbbcc97a4727ec20790853076d0f463453",
    "id": "in-1",
    "mediaType": "text/plain",
    "path": "/tmp/fer/in.txt"
   }
  ],
  "limits": {
   "commandTimeoutSeconds": 60,
   "maxOutputBytes": 1048576,
   "maxStderrBytes": 1,
   "maxStdoutBytes": 1,
   "ttlSeconds": 300
  },
  "policyVersion": "policy-1",
  "taskId": "task-fixture"
 },
 "verifierContext": "CTX_B"
}
```

**Reusable fixture objects.** These are exact JSON values referenced by the patches; `data` is the `b64:` byte literal and all `digest` values are SHA-256 of the decoded bytes.

```json
{
 "art12": {
  "bytes": 4,
  "data": "b64:YmFkCg==",
  "digest": "sha256:1d7a363ce12430881ec56c9cf1409c49c491043618e598c356e2959040872f5a",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "art19": {
  "bytes": 9,
  "data": "b64:bm90LWpzb24K",
  "digest": "sha256:60498ebafa3f473a2a72c1242e8c3202bf50a6d81dfc721958be1550f46faf33",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "art20": {
  "bytes": 23,
  "data": "b64:eyJvayI6dHJ1ZSwib2siOmZhbHNlfQo=",
  "digest": "sha256:8c6fc4f8d6be77cbf6f6a7c99eb04de1f0051dc32b6efc94b32f149adb14523d",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "art36": {
  "bytes": 2,
  "data": "b64://4=",
  "digest": "sha256:b3d510ef04275ca8e698e5b3cbb0ece3949ef9252f0cdc839e9ee347409a2209",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "artA": {
  "bytes": 5,
  "data": "b64:ZG9uZQo=",
  "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "artA2": {
  "bytes": 7,
  "data": "b64:c2Vjb25kCg==",
  "digest": "sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4",
  "id": "out2",
  "mediaType": "text/plain",
  "path": "/tmp/fer/second.txt"
 },
 "artB": {
  "bytes": 12,
  "data": "b64:eyJvayI6dHJ1ZX0K",
  "digest": "sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "artF": {
  "bytes": 12,
  "data": "b64:eyJvayI6Im5vIn0K",
  "digest": "sha256:3baeb0dad385a1819da209383a5b3b090cf911c07e6690cbe462abb9cfbe6ba4",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "art_dup08": {
  "bytes": 4,
  "data": "b64:YmFkCg==",
  "digest": "sha256:1d7a363ce12430881ec56c9cf1409c49c491043618e598c356e2959040872f5a",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/other.txt"
 },
 "art_dup09": {
  "bytes": 5,
  "data": "b64:ZG9uZQo=",
  "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
  "id": "out-dup",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "art_dup23": {
  "bytes": 4,
  "data": "b64:YmFkCg==",
  "digest": "sha256:1d7a363ce12430881ec56c9cf1409c49c491043618e598c356e2959040872f5a",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "extra": {
  "bytes": 1,
  "data": "b64:eA==",
  "digest": "sha256:2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881",
  "id": "extra",
  "mediaType": "text/plain",
  "path": "/tmp/fer/extra.txt"
 },
 "out11": {
  "bytes": 4,
  "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "out12": {
  "bytes": 4,
  "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "out19": {
  "bytes": 9,
  "digest": "sha256:60498ebafa3f473a2a72c1242e8c3202bf50a6d81dfc721958be1550f46faf33",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "out20": {
  "bytes": 23,
  "digest": "sha256:8c6fc4f8d6be77cbf6f6a7c99eb04de1f0051dc32b6efc94b32f149adb14523d",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "out36": {
  "bytes": 2,
  "digest": "sha256:b3d510ef04275ca8e698e5b3cbb0ece3949ef9252f0cdc839e9ee347409a2209",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "outA": {
  "bytes": 5,
  "digest": "sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/out.txt"
 },
 "outA2": {
  "bytes": 7,
  "digest": "sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4",
  "id": "out2",
  "mediaType": "text/plain",
  "path": "/tmp/fer/second.txt"
 },
 "outB": {
  "bytes": 12,
  "digest": "sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "outF": {
  "bytes": 12,
  "digest": "sha256:3baeb0dad385a1819da209383a5b3b090cf911c07e6690cbe462abb9cfbe6ba4",
  "id": "out-json",
  "mediaType": "application/json",
  "path": "/tmp/fer/out.json"
 },
 "out_dup08": {
  "bytes": 4,
  "digest": "sha256:1d7a363ce12430881ec56c9cf1409c49c491043618e598c356e2959040872f5a",
  "id": "out",
  "mediaType": "text/plain",
  "path": "/tmp/fer/other.txt"
 }
}
```

### Canonical FIX-O definitions (FIX-O-01–FIX-O-36)

Each fixture is defined exactly once. `All matching §11.3 rows` is the complete enumeration required by V6-09/V6-01; the first row in §11.3 table order wins. All fixtures are normative specifications only and none has been executed.

| ID | Base + exact patch | All matching rows (table order) | Winner | `output-digest/1` | Mandatory limitation | Verdict impact |
| --- | --- | --- | --- | --- | --- | --- |
| FIX-O-01 | Base-0; none | O-01 | O-01 | NOT_APPLICABLE | `none` | none |
| FIX-O-02 | Base-0; `artifacts` = `[]` | O-01 | O-01 | NOT_APPLICABLE | `none` | none |
| FIX-O-03 | Base-A; `artifacts` = `null` | O-10 | O-10 | NOT_EVALUATED | `outputs-not-supplied` | INCOMPLETE |
| FIX-O-04 | Base-A; `artifacts` = `[]` | O-11 | O-11 | INCOMPLETE | `outputs-incomplete` | INCOMPLETE |
| FIX-O-05 | Base-A2; `artifacts` = `[artA]` | O-12 | O-12 | INCOMPLETE | `outputs-incomplete` | INCOMPLETE |
| FIX-O-06 | Base-A; `receipt.outputs` = `[]`; `receipt.outputLimits.artifactBytes` = `0`; `artifacts` = `[]` | O-03, O-11 | O-03 | FAIL | `expected-output-missing` | FAIL |
| FIX-O-07 | Base-A; `artifacts` = `[artA, extra]` | O-06 | O-06 | FAIL | `undeclared-artifact` | FAIL |
| FIX-O-08 | Base-A; `artifacts` = `[artA, art_dup08]` | O-07, O-08, O-09 | O-07 | FAIL | `artifact-duplicate-id` | FAIL |
| FIX-O-09 | Base-A; `artifacts` = `[artA, art_dup09]` | O-07, O-08 | O-07 | FAIL | `artifact-duplicate-path` | FAIL |
| FIX-O-10 | Base-A; `receipt.outputs` = `[outA, outA]`; `receipt.outputLimits.artifactBytes` = `5` | O-02 | O-02 | FAIL | `output-duplicate-id/output-duplicate-path` | FAIL |
| FIX-O-11 | Base-A; `receipt.outputs` = `[out11]`; `receipt.outputLimits.artifactBytes` = `4` | O-08 | O-08 | FAIL | `artifact-metadata-mismatch` | FAIL |
| FIX-O-12 | Base-A; `receipt.outputs` = `[out12]`; `receipt.outputLimits.artifactBytes` = `4`; `artifacts` = `[art12]` | O-09 | O-09 | FAIL | `output-digest-mismatch` | FAIL |
| FIX-O-13 | Base-B; `verifierContext` = `CTX_B_NOVAL` | O-05f | O-05f | INCOMPLETE | `schema-validator-missing` | INCOMPLETE |
| FIX-O-14 | Base-B; `request.expectedOutput.paths` = `[]`; `receipt.requestDigest` = `sha256:6a925ab2bb62992a7c4b3b1b7e4028ffba9ecad38b93428793ca6e3e5c95f378`; `artifacts` = `null` | O-04, O-10 | O-04 | INCOMPLETE | `schema-target-undefined` | INCOMPLETE |
| FIX-O-15 | Base-B; none | O-16 | O-16 | PASS | `none` | no impact |
| FIX-O-16 | Base-B; `receipt.outputs` = `[outF]`; `receipt.outputLimits.artifactBytes` = `12`; `artifacts` = `[artF]` | O-14 | O-14 | FAIL | `schema-validation-failed` | FAIL |
| FIX-O-17 | Base-B; `verifierContext` = `CTX_THROWS` | O-15 | O-15 | FAIL | `schema-validator-error` | FAIL |
| FIX-O-18 | Base-B; `verifierContext` = `CTX_HANG` | O-15 | O-15 | FAIL | `schema-validator-timeout` | FAIL |
| FIX-O-19 | Base-B; `receipt.outputs` = `[out19]`; `receipt.outputLimits.artifactBytes` = `9`; `artifacts` = `[art19]` | O-13 | O-13 | FAIL | `invalid-json` | FAIL |
| FIX-O-20 | Base-B; `receipt.outputs` = `[out20]`; `receipt.outputLimits.artifactBytes` = `23`; `artifacts` = `[art20]` | O-13 | O-13 | FAIL | `duplicate-json-key` | FAIL |
| FIX-O-21 | Base-B; `request.expectedOutput.schema` = `sha256:487f81d333cb879b945a5b4c5438155c4007fd7f24bd8642a11e9972845c960c`; `receipt.requestDigest` = `sha256:80c84bf8a91e35fcc7c9d0d4eba9c11b3e32df681913ee537004c3ebf2243e55`; `verifierContext` = `CTX_R` | O-13 | O-13 | FAIL | `schema-ref-remote` | FAIL |
| FIX-O-22 | Base-B; `request.expectedOutput.schema` = `sha256:9c9405c9a59f9c89cf3a5a44c883178c6107ef7b8e1752f090f2f12ee8f8ed0f`; `receipt.requestDigest` = `sha256:eee7974ce78f1e1df7817493ebb9cdf5a7f333cbaa298871abc15a97101bba99`; `verifierContext` = `CTX_U` | O-13 | O-13 | FAIL | `schema-ref-unresolved` | FAIL |
| FIX-O-23 | Base-A; `artifacts` = `[artA, extra, art_dup23]` | O-06, O-07, O-08, O-09 | O-06 | FAIL | `undeclared-artifact` | FAIL |
| FIX-O-24 | Base-A2; `receipt.outputs` = `[outA, outA]`; `receipt.outputLimits.artifactBytes` = `5`; `artifacts` = `[artA]` | O-02, O-03 | O-02 | FAIL | `output-duplicate-id` | FAIL |
| FIX-O-25 | Base-A; `receipt.outputs` = `[]`; `receipt.outputLimits.artifactBytes` = `0`; `artifacts` = `[art12]` | O-03, O-06 | O-03 | FAIL | `expected-output-missing` | FAIL |
| FIX-O-26 | Base-B; `verifierContext` = `CTX_Z`; `artifacts` = `null` | O-05a, O-10 | O-05a | FAIL | `schema-artifact-digest-mismatch` | FAIL |
| FIX-O-27 | Base-B; `verifierContext` = `CTX_B_NOVAL`; `artifacts` = `null` | O-05f, O-10 | O-05f | INCOMPLETE | `schema-validator-missing` | INCOMPLETE |
| FIX-O-28 | Base-0; `artifacts` = `[extra]` | O-06 | O-06 | FAIL | `undeclared-artifact` | FAIL |
| FIX-O-29 | Base-B; `verifierContext` = `CTX_EMPTY`; `artifacts` = `null` | O-05e, O-10 | O-05e | INCOMPLETE | `schema-artifact-unavailable` | INCOMPLETE |
| FIX-O-30 | Base-B; `verifierContext` = `CTX_BAD_DESC`; `artifacts` = `null` | O-05b, O-10 | O-05b | FAIL | `schema-descriptor-mismatch` | FAIL |
| FIX-O-31 | Base-B; `verifierContext` = `CTX_BAD_ENTRY`; `artifacts` = `null` | O-05c, O-10 | O-05c | FAIL | `schema-registry-membership-mismatch` | FAIL |
| FIX-O-32 | Base-B; `verifierContext` = `CTX_BAD_IMPL`; `artifacts` = `null` | O-05d, O-10 | O-05d | FAIL | `schema-validator-binding-invalid` | FAIL |
| FIX-O-33 | Base-B; `verifierContext` = `CTX_RACE` | O-15 | O-15 | FAIL | `schema-validator-timeout` | FAIL |
| FIX-O-34 | Base-B; `verifierContext` = `CTX_UNTERM` | O-15 | O-15 | FAIL | `schema-validator-unterminated` | FAIL/no PASS |
| FIX-O-35 | Base-B; `verifierContext` = `CTX_EMPTY`; `artifacts` = `[extra]` | O-06, O-05e | O-06 | FAIL | `undeclared-artifact` | FAIL |
| FIX-O-36 | Base-B; `receipt.outputs` = `[out36]`; `receipt.outputLimits.artifactBytes` = `2`; `artifacts` = `[art36]` | O-13 | O-13 | FAIL | `invalid-utf8` | FAIL |

**Per-check expectation scope.** Each FIX-O row asserts the expected result of `fer.check.output-digest/1` (outcome, mandatory limitation, execution-verdict impact) against its fully specified inputs. Other checks are not varied or asserted by the FIX-O matrix; they are evaluated by their own predicates against the same complete objects and are covered by their own T rows. This package claims no executed report, no runtime result and no interoperability.

### Combined fixture precedence verification

| Fixture | Simultaneously matching conditions (complete) | First §11.3 row | Outcome | Verdict |
| --- | --- | --- | --- | --- |
| C-23 / FIX-O-23 | O-06, O-07, O-08, O-09 | O-06 | FAIL | FAIL |
| C-24 / FIX-O-24 | O-02, O-03 | O-02 | FAIL | FAIL |
| C-25 / FIX-O-25 | O-03, O-06 | O-03 | FAIL | FAIL |
| C-26 / FIX-O-26 | O-05a, O-10 | O-05a | FAIL | FAIL |
| C-27 / FIX-O-27 | O-05f, O-10 | O-05f | INCOMPLETE | INCOMPLETE |
| C-28 / FIX-O-28 | O-06 | O-06 | FAIL | FAIL |
| C-35 / FIX-O-35 | O-06, O-05e | O-06 | FAIL | FAIL |

Notes: C-24 does not match O-12 under the clarified set definition because the supplied artifact `out` equals the unique receipt output set `{out}` rather than being a strict subset (O-03 matches because `/tmp/fer/second.txt` is absent). C-25 does not match O-08/O-09 because its exact materialization has `receipt.outputs=[]`, so no receipt output exists to compare; O-03 and O-06 match. O-12/O-06/O-08/O-09 scopes are defined in §11.3. FIX-O-35/T-93 is preserved: missing schema artifact + undeclared artifact → O-06 FAIL.

**Hash re-verification (independently recomputed while authoring; no fixtures executed):** Base-A `done\n` = `sha256:d117fa006ba9208500b2930ce69cbde436c647afa917cb7396a9bc9111a46dd2`; Base-A2 `second\n` = `sha256:480c2336b410f1ad5f8bf1b28944490255804b65350c527787e74ebdd511e3a4`; Base-B `{"ok":true}\n` = `sha256:e5f1eb4d806641698a35efe20e098efd20d7d57a9b90ee69079d5bb650920726`; FIX-O-16 `{"ok":"no"}\n` = `sha256:3baeb0dad385a1819da209383a5b3b090cf911c07e6690cbe462abb9cfbe6ba4` (previous `{"ok":false}` with `sha256:db8c4a0c…5cea` was schema-valid and incorrectly expected O-14; V6-F16); `not-json\n` = `sha256:60498ebafa3f473a2a72c1242e8c3202bf50a6d81dfc721958be1550f46faf33`; duplicate-key JSON = `sha256:8c6fc4f8d6be77cbf6f6a7c99eb04de1f0051dc32b6efc94b32f149adb14523d`; `bad\n` = `sha256:1d7a363ce12430881ec56c9cf1409c49c491043618e598c356e2959040872f5a`; `x` = `sha256:2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881`; `FF FE` = `sha256:b3d510ef04275ca8e698e5b3cbb0ece3949ef9252f0cdc839e9ee347409a2209`; schema raw hashes = `sha256:e9238182a8ca27929800a9ba0e45dd70054ef745da258804501fe7593a574e1d`, `sha256:9b8143b1c3fb131969a1e3eca4f634989d2aee932c8bab84f720dc3160afda78`, `sha256:fae0c0d45a6d83fe76ff70d7e5544d9f929207a5d249a497d6d8908846ffb472`; schema artifactDigests = `sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437`, `sha256:487f81d333cb879b945a5b4c5438155c4007fd7f24bd8642a11e9972845c960c`, `sha256:9c9405c9a59f9c89cf3a5a44c883178c6107ef7b8e1752f090f2f12ee8f8ed0f`; registry/entry constants are those in the constants table. All recomputations match.


### 2.3 R7 Stage A fixtures and vectors

All values are normative specifications; none has been executed.

**R7-V01 / R7-F01 — responseShapeDigest vector and mismatch.** `RS_ABS_B`:

```json
{"shapeId":"shape-b","shapeVersion":"1","provider":"fake-provider","providerApiVersion":"2026-01-01","operation":"lookup","mediaType":"application/json","validator":"json_schema","schemaArtifactId":"schema-b","schemaArtifactDigest":"sha256:79ec6e97b756062db5a3a7e118ef79fac94929c0d8157d84ade8638670928437"}
```

`responseShapeDigest(RS_ABS_B) = sha256("fer.response-shape.v0.2\n" + JCS(RS_ABS_B)) = sha256:00724a8e612efa9bc44cb1f587a2edc0a7cf0a49611033ebc4b4bf023a1b6ac1`.
R7-F01 sets an `AbsencePolicy` with `responseShapeId:"shape-b"` and `responseShapeDigest:ZERO` against `RS_ABS_B`: mismatch → no confirmed absence, `cleanup/1` INCOMPLETE, `cleanupVerdict:"unknown"`, mandatory `fer.integrity.response-shape-digest-mismatch` and `fer.integrity.cleanup-unconfirmed`.

**R7-F02 — registry-resident payload provenance.** Base-B `S_B` schema payload as materialized in §2.2.1 has no `provenance` field (and adding one is strict payload validation FAIL). Validating `CTX_B`/`S_B`/`schema-b` constructs:

```json
{"kind":"trusted_registry","registryId":"fer-fixture-registry","registryVersion":"1","registryDigest":"sha256:6c879a541687b83a74daae1c4235b13172ddf0f9ff2034b073ad3f60777d3e07","entryType":"schema_artifact","entryId":"schema-b","entryDigest":"sha256:d3f7a13ce075b599ab324678d763831139cba605110bf19e1874f6a70d16bdcb","trustAnchorRef":"anchor-fixture"}
```

Expected: integrity, membership and constructed provenance validate independently; FIX-O-15 path is deterministic (O-16 PASS subject to other checks) without requiring a forbidden payload field.

**R7-F03a — stream evidence trusted payload says truncated, producer evidence says complete.** Trusted `stream_evidence` entry payload (`StreamEvidencePayload`, no provenance/evidenceDigest):

```json
{"evidenceId":"ev-1","executionId":"exec-b","provider":"fake-provider","slug":"fake-default","providerApiVersion":"2026-01-01","stream":"stdout","completeness":"truncated","observedBytes":10,"observedAt":"2026-01-01T00:00:03Z","source":"fixture://provider/logs"}
```

`entryDigest = sha256:eafb12563c26ce9e5ddf2daf3a07e5e00e7e5ddc5eecb9ab2b9901dfd1d7d521`; snapshot `registryDigest = sha256:74b102638eb1d03a69f22361d83971beccbc62e88bf939cdc27a6c5611dfa795`. Producer evidence:

```json
{"evidenceId":"ev-1","executionId":"exec-b","provider":"fake-provider","slug":"fake-default","providerApiVersion":"2026-01-01","stream":"stdout","completeness":"complete","observedBytes":10,"observedAt":"2026-01-01T00:00:03Z","source":"fixture://provider/logs","provenance":{"kind":"trusted_registry","registryId":"fer-fixture-registry","registryVersion":"1","registryDigest":"sha256:74b102638eb1d03a69f22361d83971beccbc62e88bf939cdc27a6c5611dfa795","entryType":"stream_evidence","entryId":"ev-1","entryDigest":"sha256:eafb12563c26ce9e5ddf2daf3a07e5e00e7e5ddc5eecb9ab2b9901dfd1d7d521","trustAnchorRef":"anchor-fixture"},"evidenceDigest":"sha256:8e306afea33e094313991ab9598f42caf699a6b8b1807408f31f295b20464a87"}
```

Expected: evidence differs from resolved payload (`completeness:"complete"` vs `"truncated"`) → `output-limit/1` FAIL with mandatory `fer.integrity.registry-payload-mismatch`; no complete/PASS.

**R7-F03b — destruction observation payload binding.** Trusted payload:

```json
{"observationId":"obs-1","executionId":"exec-b","providerExecutionId":"sbx-fixture","bindingDigest":"sha256:e247048e25f84f283f62dfb96b9d427a91dd04d6638106f51584f7055e9174df","providerApiVersion":"2026-01-01","state":"destroyed","observedAt":"2026-01-01T00:00:04Z","responseDigest":"sha256:65e0085fef8a7b529585d8790e6f1ae78165408351680f42b34caaf2108960cf"}
```

`entryDigest = sha256:d6e0e3a55e359269f65246bf931f86a7baba17bc5cbab6c45ee9155d3c492c3a`; snapshot `registryDigest = sha256:b5864589b8fe500eabdd8cfc7f017de941c5d916917a2a2feb875adc6ed6005d`. Producer evidence uses the same fields with the same provenance but `observedAt:"2026-01-01T00:00:05Z"`:

```json
{"observationId":"obs-1","executionId":"exec-b","providerExecutionId":"sbx-fixture","bindingDigest":"sha256:e247048e25f84f283f62dfb96b9d427a91dd04d6638106f51584f7055e9174df","providerApiVersion":"2026-01-01","state":"destroyed","observedAt":"2026-01-01T00:00:05Z","responseDigest":"sha256:65e0085fef8a7b529585d8790e6f1ae78165408351680f42b34caaf2108960cf","provenance":{"kind":"trusted_registry","registryId":"fer-fixture-registry","registryVersion":"1","registryDigest":"sha256:b5864589b8fe500eabdd8cfc7f017de941c5d916917a2a2feb875adc6ed6005d","entryType":"destruction_observation","entryId":"obs-1","entryDigest":"sha256:d6e0e3a55e359269f65246bf931f86a7baba17bc5cbab6c45ee9155d3c492c3a","trustAnchorRef":"anchor-fixture"}}
```

Expected: mismatch → `cleanup/1` FAIL, `cleanupVerdict:"failed"`, mandatory `fer.integrity.registry-payload-mismatch` and `fer.integrity.cleanup-failed`; no `provider_confirmed_destruction`.

**R7-F04 — assurance monotonicity fixtures.** `verificationTime = "2026-01-01T00:00:00Z"`. Attestation fixtures: `ATT_VALID` has issuer `"issuer-fixture"`, subject `{"provider":"fake-provider","slug":"fake-default"}`, scope `["technical.recovery.providerResourceId"]` (SA-05 valid claim scope), `issuedAt:"2025-12-01T00:00:00Z"`, `validUntil:"2026-12-31T23:59:59Z"`, `evidenceRef:"fixture://attestation/valid"`, `verificationPolicy:"policy-1"`, `policyResult:"accepted"`. `ATT_EXPIRED` uses `issuedAt:"2025-01-01T00:00:00Z"`, `validUntil:"2025-12-31T23:59:59Z"` (expired at verificationTime). `ATT_FOREIGN` uses subject slug `"other-default"`. `ATT_REJECTED` uses `policyResult:"rejected"`. `ATT_UNVERIFIED` is the external-verification-deferred/unverified case (`validAttestation=false`) and uses the same fields as `ATT_VALID` with `verificationPolicy:"external-deferred"` / no trusted external verifier. Exact base object:

```json
{"issuer":"issuer-fixture","subject":{"provider":"fake-provider","slug":"fake-default"},"scope":["technical.recovery.providerResourceId"],"issuedAt":"2025-12-01T00:00:00Z","validUntil":"2026-12-31T23:59:59Z","evidenceRef":"fixture://attestation/valid","verificationPolicy":"policy-1","policyResult":"accepted"}
```

`ATT_EXPIRED` patches `issuedAt`/`validUntil` to `"2025-01-01T00:00:00Z"`/`"2025-12-31T23:59:59Z"`; `ATT_FOREIGN` patches `subject.slug` to `"other-default"`; `ATT_REJECTED` patches `policyResult` to `"rejected"`.

| Fixture | Claim (`providerResourceId`) | Expected normalized assurance | Limitation | Confirmed cleanup eligible? |
| --- | --- | --- | --- | --- |
| R7-F04a | `assurance:"declared"` + `ATT_EXPIRED` | `declared` | `fer.integrity.attestation-not-verified` | No |
| R7-F04b | `assurance:"declared"` + missing attestation | `declared` | none | No |
| R7-F04c | `assurance:"declared"` + `ATT_VALID` | `declared` (never raised) | none | No |
| R7-F04d | `assurance:"attested"` + `ATT_EXPIRED` | `documented` | `fer.integrity.attestation-not-verified` | only if all other documented-evidence predicates hold; attestation not retained |
| R7-F04e | `assurance:"attested"` + missing attestation | `documented` | `fer.integrity.attestation-not-verified` | same as above |
| R7-F04f | `assurance:"tested_once"` + `ATT_FOREIGN` | `documented` | `fer.integrity.attestation-not-verified` | same as above |
| R7-F04g | `assurance:"attested"` + `ATT_UNVERIFIED` | `documented` | `fer.integrity.attestation-not-verified` | same as above |
| R7-F04h | `assurance:"declared"` + `ATT_UNVERIFIED` | `declared` | `fer.integrity.attestation-not-verified` | No |

**R7-F05 — unauthenticated provider response.** Caller-supplied `AbsenceResponseEvidence`:

```json
{"operation":"lookup","providerApiVersion":"2026-01-01","status":404,"bodyBase64":"eyJlcnJvciI6Im5vdCBmb3VuZCJ9Cg=="}
```

Decoded body is `b64:eyJlcnJvciI6Im5vdCBmb3VuZCJ9Cg==` (22 bytes; raw SHA-256 `sha256:b52893b7fcb4d0203d423e9572b847dbb93a1b9a58f76f2c4075b99d9661a50f`). `responseDigest = sha256("fer.absence-response.v0.2\n" + JCS({operation, providerApiVersion, status, bodyBase64})) = sha256:4df9af5e48191f8c93704b74f015a662eac4cdcd8f65c17cd2b1ee8bdbd26bc2`. Even when a registered lookup policy, subject, status and digest match, the response is unauthenticated: `cleanup/1` MUST be INCOMPLETE, `cleanupVerdict:"unknown"`, with mandatory `fer.trust.provider-response-unauthenticated` and `fer.integrity.cleanup-unconfirmed`; no confirmed/PASS; `provider_confirmed_absent` does not assert provider authenticity.

### 2.6 SA-06 cleanup verdict pipeline fixtures

Shared valid destruction fixture: trusted payload `P_OBS` (also R7-F03b) is

```json
{"observationId":"obs-1","executionId":"exec-b","providerExecutionId":"sbx-fixture","bindingDigest":"sha256:e247048e25f84f283f62dfb96b9d427a91dd04d6638106f51584f7055e9174df","providerApiVersion":"2026-01-01","state":"destroyed","observedAt":"2026-01-01T00:00:04Z","responseDigest":"sha256:65e0085fef8a7b529585d8790e6f1ae78165408351680f42b34caaf2108960cf"}
```

`destructionObservationDigest(P_OBS) = sha256("fer.destruction-observation.v0.2\n" + JCS({observationId, executionId, providerExecutionId, bindingDigest, providerApiVersion, state, observedAt, responseDigest})) = sha256:85dde58733aa7095205f36b5d1d2c034e1035d56d0b621f8e0431921fbdd960d`. Valid matching ConfirmedEvidence receipt cleanup claim:

```json
{"cleanup":"confirmed","evidence":{"kind":"provider_confirmed_destruction","providerExecutionId":"sbx-fixture","bindingDigest":"sha256:e247048e25f84f283f62dfb96b9d427a91dd04d6638106f51584f7055e9174df","providerApiVersion":"2026-01-01","destructionObservationId":"obs-1","destructionObservationDigest":"sha256:85dde58733aa7095205f36b5d1d2c034e1035d56d0b621f8e0431921fbdd960d","observedAt":"2026-01-01T00:00:04Z"}}
```

Precondition for all SA06 fixtures: request/receipt parse structurally unless explicitly F07; verifier context has valid anchor/snapshot and valid provider binding; only the listed cleanup condition and receipt claim vary. None is executed.

| Fixture | Receipt cleanup claim / exact condition | Evidence outcome | Final `cleanup/1` | Final `cleanupVerdict` | Mandatory limitations | Report |
| --- | --- | --- | --- | --- | --- | --- |
| SA06-F01 | `confirmed` + valid `provider_confirmed_destruction` matching `P_OBS`/digest | confirmed | `PASS` | `confirmed` | none | valid |
| SA06-F02 | `confirmed` + `provider_confirmed_absent` whose response bytes are only in producer `providerResponses` (R7-F05) | unknown | `INCOMPLETE` | `unknown` | `provider-response-unauthenticated`, `cleanup-unconfirmed`, `cleanup-claim-mismatch` | valid |
| SA06-F03 | `confirmed` + responseShapeDigest mismatch (R7-F01) | unknown | `INCOMPLETE` | `unknown` | `response-shape-digest-mismatch`, `cleanup-unconfirmed`, `cleanup-claim-mismatch` | valid |
| SA06-F04 | `confirmed` + missing/ambiguous policy/snapshot/shape resolution (SA01) | unknown | `INCOMPLETE` | `unknown` | `policy-unavailable`/`registry-snapshot-ambiguous`, `cleanup-unconfirmed`, `cleanup-claim-mismatch` | valid |
| SA06-F05 | `confirmed` + trusted registry payload mismatch (stream/destruction content or provenance) | failed | `FAIL` | `failed` | `registry-payload-mismatch`, `cleanup-failed`, `cleanup-claim-mismatch` | valid |
| SA06-F06 | `confirmed` + destruction observation payload mismatch (R7-F03b) | failed | `FAIL` | `failed` | `registry-payload-mismatch`, `cleanup-failed`, `cleanup-claim-mismatch` | valid |
| SA06-F07 | invalid evidence schema or forbidden cleanup/evidence pair, or receipt `not_attempted` | n/a | no report | no report | n/a | input rejected structurally; verifier returns no verdict |
| SA06-F08 | `confirmed` + cleanup/1 evidence outcome INCOMPLETE (general) | unknown | `INCOMPLETE` | `unknown` | `cleanup-unconfirmed`, `cleanup-claim-mismatch` | valid |
| SA06-F09 | `confirmed` + cleanup/1 evidence outcome FAIL (general) | failed | `FAIL` | `failed` | `cleanup-failed`, `cleanup-claim-mismatch` | valid |
| SA06-F10 | `unknown` (`insufficient_absence`) + independently validated trusted `P_OBS` destruction observation appears confirmed | confirmed | `INCOMPLETE` | `unknown` | `cleanup-unconfirmed`, `cleanup-claim-mismatch` (never silently upgrade) | valid |
| SA06-F11 | `failed` (`teardown_failed`) + independently validated trusted `P_OBS` destruction observation appears confirmed | failed (FailedEvidence failure condition dominates) | `FAIL` | `failed` | `cleanup-failed` (failure not ignored/downgraded; no silent upgrade) | valid |
| SA06-F12 | `observed_absent_after_termination` with observations/response bytes solely from producer `providerResponses` (SA-07) | unknown | `INCOMPLETE` | `unknown` | `provider-response-unauthenticated`, `cleanup-unconfirmed` (plus `cleanup-claim-mismatch` if receipt claims confirmed) | valid |

### 2.7 SA-05 claim-specific attestation scope fixtures

`verificationTime = "2026-01-01T00:00:00Z"`. Base claim `SA05_CLAIM = {"value":"supported","assurance":"attested","evidenceRef":"fixture://resource-id"}` under `technical.recovery.providerResourceId`; base descriptor is the materialized Base-B capabilities object. Base attestation `SA05_ATT_VALID`:

```json
{"issuer":"issuer-fixture","subject":{"provider":"fake-provider","slug":"fake-default"},"scope":["technical.recovery.providerResourceId"],"issuedAt":"2025-12-01T00:00:00Z","validUntil":"2026-12-31T23:59:59Z","evidenceRef":"fixture://attestation/valid","verificationPolicy":"policy-1","policyResult":"accepted"}
```

`capabilityDigest` preimage is `sha256("fer.capabilities.v0.2\n" + JCS(NormalizedProviderCapabilities))`; normalized claim retains `assurance: normalizedAssurance`, `value`, optional `evidenceRef`, and only valid attestations with `scope` sorted unique code-point. Computed vectors: F01 valid scope → `capabilityDigest = sha256:382e018871a6e41c0c8e27ce9b3f64373b797810ecdb65768801326b94d45528`; F02 wrong scope (attestation omitted/downgraded) → `capabilityDigest = sha256:bfdcdc4e8c977e8aec6709f4f0f20623265ba9eff9e0c7c19d32b7c1130255fa` (same as Base descriptor because claim becomes documented/no attestation matching base assurance); F09 extra valid scope sorted `["technical.egress","technical.recovery.providerResourceId"]` → `capabilityDigest = sha256:2dc92283969fe0af349b9d85347db2b5ce3476190a83bedebabedb4194443259`.

| Fixture | Attestation scope / condition | `validAttestation` | Normalized assurance | Limitation / capabilityDigest |
| --- | --- | --- | --- | --- |
| SA05-F01 | exact `["technical.recovery.providerResourceId"]` | true | `attested` | none; digest `382e0188…5528` |
| SA05-F02 | different claim `["technical.egress"]` | false | `documented` | `attestation-not-verified`; digest `bfdcdc4e…55fa` |
| SA05-F03 | missing `scope` field | false | `documented` | `attestation-not-verified` |
| SA05-F04 | empty `scope: []` | false | `documented` | `attestation-not-verified` |
| SA05-F05 | duplicate entries `["technical.recovery.providerResourceId","technical.recovery.providerResourceId"]` | false | `documented` | `attestation-not-verified` |
| SA05-F06 | unknown token `["technical.unknown"]` / broad `["*"]` / malformed `[""]` | false | `documented` | `attestation-not-verified` |
| SA05-F07 | correct subject/validity/accepted, wrong scope `["technical.egress"]` | false | `documented` | `attestation-not-verified` |
| SA05-F08 | valid scope `["technical.recovery.providerResourceId"]`, expired/foreign-subject/rejected attestation | false | `documented` | `attestation-not-verified` |
| SA05-F09 | extra valid token `["technical.recovery.providerResourceId","technical.egress"]` | true (covers both) | `attested` | none; sorted scope in normalized descriptor; digest `2dc92283…3259` |
| SA05-F10 | `providerLookup` `{assurance:"attested"}` (no attestation field) | false (no attestation) | `documented` | `attestation-not-verified` |

### 2.8 SA-01 snapshot selection and ResponseShape binding fixtures

`ResponseShape` P1 = `RS_ABS_B` (`shapeVersion:"1"`), `responseShapeDigest = sha256:00724a8e…6ac1`. P2 has same fields with `shapeVersion:"2"`, `responseShapeDigest = sha256:8127e4f5…00c5`. With registryId `"R"`, entryType `"response_shape"`, entryId `"shape-b"`:
- snapshot `(R,1)` with P1: `entryDigest = sha256:8aa7465ee45b76b67ceaee7573e22310ae580b7e48184bb470e626889b4e3330`, `registryDigest = sha256:9711ab7a6beca8eab754b3fd8b39642643d1fa1c8524cfac1d94abb8bd6db32d`;
- snapshot `(R,2)` with P2: `entryDigest = sha256:948041c68d679f1d783462c15ce563349c2d63515fb7d5e4985de2622bcaf29f`, `registryDigest = sha256:ea83d33dabc6cb5967bb1a318159e85f021d1d4ee69156780330781b9bb7d7f5`;
- conflicting snapshot `(R,1)` with P2: `entryDigest = sha256:d3835bb2e50d99964f9e9a6ef7f2743fd87d526804b06192631a152b8d53b613`, `registryDigest = sha256:e2c84b3ae1006b720bd3cfc5b732edbe3577a17dd3ca688927df55331344905d`.

| Fixture | Exact condition | Snapshot selector / resolution | Expected cleanup outcome / limitations |
| --- | --- | --- | --- |
| SA01-F01 | policy in `(R,1)` has `responseShapeDigest = digest(P2)` while `(R,1)` holds P1 and `(R,2)` holds P2 | MUST use policy snapshot `(R,1)` → P1 digest mismatch; latest `(R,2)` forbidden | unknown/INCOMPLETE; `response-shape-digest-mismatch`, `cleanup-unconfirmed` |
| SA01-F02 | two historical snapshots `(R,1)` P1 and `(R,2)` P2, policy `registryRef` names `(R,1)` | exact identity `(R,1)` only; historical coexistence valid; no latest/first fallback | resolves `(R,1)`; deterministic P1 result |
| SA01-F03 | two snapshots both claim `(R,1)` with P1 vs P2 (duplicate/conflicting identity, R7-10) | invalid snapshot set; no `trusted_registry` provenance | unknown/INCOMPLETE; `registry-snapshot-ambiguous`, `cleanup-unconfirmed` |
| SA01-F04 | duplicate `AbsencePolicy` entries same `(entryType,entryId)` in one snapshot | snapshot invalid; ambiguous policy resolution; no cherry-pick | unknown/INCOMPLETE; `registry-snapshot-ambiguous`, `cleanup-unconfirmed` |
| SA01-F05 | duplicate `ResponseShape` entries same `(entryType,entryId)` in selected snapshot | snapshot invalid; ambiguous shape resolution | unknown/INCOMPLETE; `policy-unavailable`/`registry-snapshot-ambiguous`, `cleanup-unconfirmed` |
| SA01-F06 | ResponseShape `schemaArtifactId:"schema-other"` / `schemaArtifactDigest` mismatch vs resolved schema artifact | same-snapshot unique schema artifact resolution required; mismatch | unknown/INCOMPLETE; `response-shape-schema-mismatch`, `cleanup-unconfirmed` |
| SA01-F07 | correct digest but producer-supplied/absent snapshot not in verifier context or anchor mismatch; missing historical `(R,0)` for earlier observation | producer reference/digest cannot select trusted content; no fallback to latest | unknown/INCOMPLETE; `policy-unavailable`, `cleanup-unconfirmed` |

### 2.9 SA-02 providerTotalBytes Option A vectors

Type: `providerTotalBytes?: number`; wire schema optional finite non-negative safe integer; explicit `null` rejected at strict schema parse before digest/equality. Validation order: strict schema/type (reject null/string/bool/non-finite/unsafe/fractional) → range `0 <= providerTotalBytes` and `providerTotalBytes >= observedBytes` → digest preimage (`providerTotalBytes ?? null`) → digest/equality.

| Fixture | Exact input field / condition | Expected result | Digest / note |
| --- | --- | --- | --- |
| SA02-F01 | absent `providerTotalBytes` on both trusted payload and evidence (R7-F03a) | valid; absence matches absence; preimage contains `providerTotalBytes:null` sentinel only | `evidenceDigest = sha256:8e306afea33e094313991ab9598f42caf699a6b8b1807408f31f295b20464a87` |
| SA02-F02 | explicit `"providerTotalBytes":null` in wire evidence | rejected at strict schema before digest/equality; not a valid field | explicit null never accepted; counterfactual preimage omitting key would be `sha256:3b67926b6f44e2d669065465c285afd7d516eb8320c9238e9264ef35c651c0b4`, which is non-conformant because formula requires `?? null` sentinel |
| SA02-F03 | `providerTotalBytes` string `"10"`, negative `-1`, fractional `1.5`, unsafe `9007199254740992`, non-finite | rejected at strict schema/range | no digest accepted; `providerTotalBytes < observedBytes` rejected range check |
| SA02-F04 | trusted payload absent, evidence present `providerTotalBytes:10` (or vice versa); both present 10 | presence/value mismatch; both present 10 equal | equality compares presence and exact number; explicit null cannot appear |

### 2.10 SA-03 destruction binding and SA-07 evidence-kind fixtures

`P_OBS` (above) with `destructionObservationDigest = sha256:85dde58733aa7095205f36b5d1d2c034e1035d56d0b621f8e0431921fbdd960d`.

| Fixture | Exact condition | Expected result |
| --- | --- | --- |
| SA03-F01 | two `destructionObservations` entries share `observationId:"obs-1"` | `cleanup/1` FAIL/failed with `destruction-observation-invalid` + `cleanup-failed`; no confirmed destruction |
| SA03-F02 | matching evidence/payload but `ConfirmedEvidence.destructionObservationDigest = ZERO` (≠ `85dde587…960d`) | `cleanup/1` FAIL/failed with `destruction-observation-invalid` + `cleanup-failed`; no confirmed destruction |
| SA03-F03 | `destructionObservationId:"obs-1"` has no matching `destructionObservations` entry | cleanup unknown/INCOMPLETE with `cleanup-unconfirmed`; no confirmed destruction |
| SA03-F04 | evidence payload `observedAt` differs from `P_OBS` (R7-F03b) | `cleanup/1` FAIL/failed with `registry-payload-mismatch` + `cleanup-failed`; no confirmed destruction |
| SA07-F01 | `ConfirmedEvidence.kind = "observed_absent_after_termination"` with observations/response bytes solely from producer `providerResponses` (R7-F05 response digest `sha256:4df9af5e…6bc2`), valid storage policy/shape/digests otherwise | cleanup unknown/INCOMPLETE with `provider-response-unauthenticated` + `cleanup-unconfirmed` (+ `cleanup-claim-mismatch` if receipt claims confirmed); never confirmed/PASS |

`observed_absent_after_termination` evidence object shape exercised (shared registered-policy precondition validates policy/shape/schema/status): `{"kind":"observed_absent_after_termination","providerExecutionId":"sbx-fixture","registryRef":<valid absence_policy RegistryRef>,"policyRef":"fer-fixture-registry@1#policy-lookup","policyDigest":<valid policyDigest>,"providerApiVersion":"2026-01-01","observations":[{"observedAt":"2026-01-01T00:00:03Z","responseDigest":"sha256:4df9af5e48191f8c93704b74f015a662eac4cdcd8f65c17cd2b1ee8bdbd26bc2"}]}`.

### 2.11 SA-08 VerifierContext admission fixtures

All fixtures are normative specifications; none is executed. **Digest recomputation evidence:** SA-08 introduces no new digest domain, preimage or numeric digest vector; `registryDigest`/`entryDigest`/`contextDigest` formulas are unchanged from v0.2.3.3.9, and the materialized snapshot constants from §2.2.1/§2.8 (including P1/P2 digests and `S_B`/`S_R`/`S_U` constants) remain valid. Context patches that change a structurally valid context recompute `contextDigest` by the unchanged §2.1 formula; invalid-context fixtures classify before digest acceptance. Shared materialized context baseline:
`CTX_B` / snapshots `S_B`, `S_R`, `S_U`, `S1`/`S2` from §2.2.1/§2.8, with no new digest domains
(registry entry/registry/context digest formulas unchanged; no new digest value is introduced by
admission classification itself). When a fixture patches a context member, `contextDigest` is
recomputed by the unchanged §2.1 formula for structurally valid contexts; for structurally invalid
contexts the structural/contextDigest mismatch itself triggers the admission outcome.

| Fixture | Exact boundary input / patch | Admission classification | Expected report / outcome |
| --- | --- | --- | --- |
| SA08-F01 | Producer `receipt` has unknown field or forbidden cleanup/evidence pair (`cleanup:'confirmed'` with `UnknownEvidence`, or receipt `not_attempted`), even with valid `CTX_B` | producer input invalid (step 1) | hard rejection: no `VerificationReport`, no verdict/ledger append; context not consulted |
| SA08-F02 | Producer input structurally valid; `VerifierContext` omitted; independent predicates pass | missing context (`INCOMPLETE`) | context-admission report: `verdict:'INCOMPLETE'`; all independent predicates evaluated normally; context-dependent execution checks (`output-digest/1`, `output-limit/1`, `capabilities/1`) INCOMPLETE unless independent FAIL; `cleanup/1` INCOMPLETE/`cleanupVerdict:'unknown'`; mandatory `fer.trust.verifier-context-missing` + `fer.integrity.cleanup-unconfirmed`; no PASS/confirmed. If an independent predicate FAILs, affected check/verdict FAIL dominates (SA-09). |
| SA08-F03 | `CTX_B` patched with missing/wrong-typed field, unknown field, non-canonical snapshot/entry order, or `contextDigest:ZERO` while preimage differs | structurally invalid context (`FAIL`) | context-admission report: `verdict:'FAIL'`; context-dependent checks FAIL; `cleanupVerdict:'failed'`; `fer.trust.verifier-context-invalid` + `fer.integrity.cleanup-failed`; no PASS/confirmed |
| SA08-F04 | `CTX_B` structurally valid with `trustAnchorRef:"anchor-other"` while deployment anchor is `"anchor-fixture"` (or missing/conflicting anchor) | invalid trust anchor (`FAIL`) | context-admission report: `verdict:'FAIL'`; context-dependent checks FAIL; `cleanupVerdict:'failed'`; `fer.trust.trust-anchor-invalid` + `fer.integrity.cleanup-failed`; no trusted evidence |
| SA08-F05 | `CTX_B` with `S_B.registryDigest` replaced by `ZERO`, or `entryDigest` mismatch, invalid payload/membership, or non-canonical entries order | registry integrity failure (`FAIL`) | context-admission report: `verdict:'FAIL'`; context-dependent checks FAIL; `cleanupVerdict:'failed'`; `fer.trust.registry-integrity-failure` + `fer.integrity.cleanup-failed`; no trusted provenance |
| SA08-F06 | `VerifierContext.registrySnapshots` contains both `(R,1)` with P1 and conflicting `(R,1)` with P2 (P1/P2 and digests from §2.8), or duplicate logical entries; independent predicates pass | ambiguous snapshot set (`INCOMPLETE`) | context-admission report: independent predicates evaluated; context-dependent execution checks INCOMPLETE unless an independent FAILs (SA-09 FAIL dominates → report verdict FAIL); if no independent FAIL: `verdict:'INCOMPLETE'`, context-dependent checks INCOMPLETE, `cleanup/1` INCOMPLETE/`unknown`; `fer.integrity.registry-snapshot-ambiguous` + `fer.integrity.cleanup-unconfirmed`; no trusted provenance/first-last-cherry-pick |
| SA08-F07 | `VerifierContext` valid/unique with `(R,2)` only; policy evidence `registryRef.registryVersion="1"` (missing historical snapshot `(R,1)`) | normal resolution miss, not admission failure | normal report path: affected evidence/checks INCOMPLETE; `cleanup/1` INCOMPLETE, `cleanupVerdict:'unknown'`; `fer.integrity.policy-unavailable` + `fer.integrity.cleanup-unconfirmed`; report verdict INCOMPLETE if a required execution check is INCOMPLETE; no latest fallback/PASS/confirmed |
| SA08-F08 | Private snapshot created from admitted `CTX_B`; original deployment context array/entry/anchor mutated afterward | no failure (isolated snapshot) | verification continues on admitted private snapshot; normal report matches unmutated context; no failure limitation |
| SA08-F09 | During resolution, private snapshot/nested entry/validator binding/time mutated, or `contextDigest` recheck mismatches, or anchor/registry replaced mid-verification | mid-verification context mutation (`FAIL`) | fail-closed abort report: `verdict:'FAIL'`; all checks FAIL; previously evaluated evidence discarded; `cleanupVerdict:'failed'`; `fer.trust.context-mutation` + `fer.integrity.cleanup-failed`; no trusted evidence/PASS/confirmed |
| SA08-F10 | Producer receipt structurally invalid **and** `VerifierContext` missing or invalid | producer structural invalid wins | hard rejection: no report; context admission not evaluated; no context-admission report/PASS/confirmed |
| SA08-F11 | `CTX_B` has invalid trust anchor **and** registry integrity failure (e.g., anchor mismatch + `registryDigest:ZERO`) plus optional independent predicate FAIL | FAIL conditions combine (`FAIL` dominates INCOMPLETE) | context-admission report `verdict:'FAIL'`, context-dependent checks forced FAIL, independent predicates still evaluated/recorded; `cleanupVerdict:'failed'`; mandatory `fer.trust.trust-anchor-invalid` + `fer.trust.registry-integrity-failure` + `fer.integrity.cleanup-failed` + any independent failed-predicate limitations; no PASS/confirmed |
| SA08-F12 | `VerifierContext` has ambiguous snapshot set (duplicate `(R,1)` P1/P2) and evidence references a missing historical snapshot | ambiguous snapshot admission (`INCOMPLETE`); context-dependent resolution prohibited; independent predicates still evaluated | independent FAIL if any → `verdict:'FAIL'` and affected check FAIL; otherwise `verdict:'INCOMPLETE'`, context-dependent checks INCOMPLETE, `cleanup/1` FAIL/failed if independent cleanup FAIL else INCOMPLETE/unknown; limitations `registry-snapshot-ambiguous` + `cleanup-unconfirmed` (+ independent failure); missing-snapshot resolution not separately evaluated; no trusted provenance/PASS/confirmed |

### 2.12 SA-09 adversarial combined-condition fixtures

All fixtures are normative specifications; none is executed. **Digest recomputation evidence:** SA-09 introduces no new digest domain, preimage or numeric digest vector; the fixtures reuse the already materialized Base-A/FIX-O helper digests and constants from §2.2.1/§2.8 (`out12` digest `sha256:d117...46dd2`, `art12` `bad\n` SHA-256 `sha256:1d7a...72f5a`, `outA`/`artA`, `P1`/`P2` snapshot constants unchanged). Registry/context/report digest formulas are unchanged; independent predicate evaluation changes only check aggregation/limitations/verdicts, not digest preimages. Each uses the materialized Base-A/FIX-O helper objects from §2.2.1; `VerifierContext` is omitted/ambiguous/invalid as stated.
Mandatory limitations accumulate; report verdict follows FAIL>INCOMPLETE aggregation.

| Fixture | Exact input / combined condition | Independent predicate outcome | Report/check/cleanup outcome |
| --- | --- | --- | --- |
| SA09-F01 | Missing context + Base-A/FIX-O-12 independent digest mismatch: `out12` bytes=4 digest `d117…` vs artifact `art12` bytes `bad\n` digest `1d7a…` (O-09) | output-digest/1 independent O-09 FAIL, limitation `fer.integrity.output-digest-mismatch` | output-digest/1 FAIL; report `verdict:'FAIL'` (FAIL dominates admission INCOMPLETE); context-dependent output-limit/capabilities INCOMPLETE unless independently failed; `cleanup/1` INCOMPLETE/`cleanupVerdict:'unknown'`; limitations `fer.trust.verifier-context-missing` + `cleanup-unconfirmed` + `output-digest-mismatch`; no PASS/confirmed |
| SA09-F02 | Missing context + Base-A/FIX-O-10 duplicate receipt output IDs (`receipt.outputs=[outA,outA]`) | output-digest/1 independent O-02 FAIL, limitations `output-duplicate-id`/`output-duplicate-path` | output-digest/1 FAIL; report `verdict:'FAIL'`; cleanup/1 INCOMPLETE/`unknown`; limitations `verifier-context-missing` + `cleanup-unconfirmed` + duplicate output limitation(s); no PASS/confirmed |
| SA09-F03 | Missing context + Base-A receipt `outputLimits.artifactBytes = 999` while unique outputs sum = 5 (independent output-limit violation) | output-limit/1 independent FAIL (artifactBytes reconciliation; detail records mismatch) | output-limit/1 FAIL; report `verdict:'FAIL'`; output-digest independent passes but remains context-dependent INCOMPLETE; cleanup/1 INCOMPLETE/`unknown`; limitations `verifier-context-missing` + `cleanup-unconfirmed` + output-limit failure detail; no PASS/confirmed |
| SA09-F04 | Ambiguous context (duplicate `(R,1)` P1/P2 per SA08-F06) + Base-A/FIX-O-11 independent metadata mismatch (`out11` bytes4 vs artifact `artA` bytes5, O-08) | output-digest/1 independent O-08 FAIL, limitation `fer.integrity.artifact-metadata-mismatch` | output-digest/1 FAIL; report `verdict:'FAIL'`; cleanup/1 INCOMPLETE/`unknown`; limitations `registry-snapshot-ambiguous` + `cleanup-unconfirmed` + `artifact-metadata-mismatch`; no trusted provenance/PASS/confirmed |
| SA09-F05 | Missing context + producer input valid with all independent predicates passing (Base-A valid artifact/digest/limits, independent placement/egress/lifecycle/claims pass) | no independent FAIL; independent predicates PASS/NOT_APPLICABLE as applicable | context-dependent output-digest/output-limit/capabilities INCOMPLETE; report `verdict:'INCOMPLETE'`; `cleanup/1` INCOMPLETE/`cleanupVerdict:'unknown'`; limitations `verifier-context-missing` + `cleanup-unconfirmed`; no PASS/confirmed |
| SA09-F06 | Invalid VerifierContext (`contextDigest:ZERO`/structural failure) + independent O-09 digest mismatch (Base-A/FIX-O-12) | admission FAIL + independent O-09 FAIL recorded with `output-digest-mismatch` | context-dependent checks forced FAIL; output-digest/1 FAIL; report `verdict:'FAIL'`; cleanup/1 FAIL/`failed`; limitations `verifier-context-invalid` + `cleanup-failed` + `output-digest-mismatch`; no trusted evidence/PASS/confirmed |
| SA09-F07 | Mid-verification mutation (private snapshot/nested entry mutation or `contextDigest` recheck mismatch) after independent checks completed with PASS | all previously evaluated independent/context evidence discarded/overwritten | ALL checks FAIL; report `verdict:'FAIL'`; cleanup/1 FAIL/`cleanupVerdict:'failed'`; limitations `fer.trust.context-mutation` + `fer.integrity.cleanup-failed`; independent prior PASS not relied on; no PASS/confirmed |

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
- `external_verified` is deferred; no external verifier is configured in v0.2.3.3.11.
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

| RV | Status | v0.2.3.3.11 location | Tests |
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
| RV-18 | PARTIALLY_RESOLVED | §16 / review package | T-22 (meta; materialized specs only, no executable files/two-implementation matrix) |
| RV-19 | CLOSED | §14 | T-24, T-37 |
| RV-20 | CLOSED | §13 | T-25 |

### 6.2 T-01–T-22

| T | Expected in v0.2.3.3.11 |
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
| T-10 | Authoritative §11.3 fixture matrix FIX-O-01–FIX-O-36 with complete all-matching-row enumeration |
| T-11 | DELETE 404 → ambiguous/unknown unless policy |
| T-12 | Documented absence with/without registered policy using caller-supplied `providerResponses` → registered policy evaluated but cleanup unknown with `fer.trust.provider-response-unauthenticated` (not confirmed); unregistered policy unknown |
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
needing fixtures. New T-32–T-127 cover the N/X/F/M/R-A, V6, R7, SA-08 and SA-09 corrections:

| T | Scenario | Expected | Covers |
| --- | --- | --- | --- |
| T-32 | Arbitrary policyRef/responseDigest | FAIL/unknown unless registered policy and digest match; caller-supplied providerResponses still unauthenticated → unknown, not confirmed | N-01 |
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
| T-61 | Trusted control-plane registry matches anchor/entry/digest | eligible trusted-registry evidence for destruction/PASS through remaining predicates; providerResponses-based absence still unknown per R7-05; external provenance excluded | F-01/F-02/F-03/F-08 |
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
| T-96 | Output/schema bytes with malformed UTF-8 | strict decode failure; O-13 FAIL `fer.integrity.invalid-utf8`; no replacement-character fallback | V6-03 |
| T-97 | Schema meta-schema/anchors/local `$ref`/`$id` | invalid structure → O-13 `schema-invalid`; `#anchor`/unresolved pointer → `schema-ref-unresolved`; remote → `schema-ref-remote`; no fetch | V6-12/V6-14 |
| T-98 | Validator returns non-boolean/throws/abort-race/unterminatable | non-boolean/throw → O-15 `schema-validator-error`; abort before result commit wins → timeout; unterm → `schema-validator-unterminated` | V6-13 |
| T-99 | contextDigest preimage and snapshot order | `schemaValidators` key name; sorted `registrySnapshots`; `validate` omitted; equivalent contexts same digest; old `validatorBindings` preimage invalid | V6-05 |
| T-100 | Registry entries non-canonical order | invalid even when `registryDigest` recomputes; independent order check mandatory | V6-06 |
| T-101 | Receipt/report array permutations | outputs/limitations/checks/evidence arrays canonicalized; identical receiptDigest/reportDigest/recordDigest; no ledger conflict | V6-07 |
| T-102 | Fixture byte grammar and complete deltas | every FIX-O-01–36 delta materialized as complete object/patch; digests recomputed; no ambiguity | V6-04/V6-10 |
| T-103 | RegistryEntry.payload mapping | one payload schema per entryType; payload types exclude provenance/evidenceDigest; provenance validated separately | V6-02 |
| T-104 | FIX-O precedence complete enumeration | every fixture lists all matching rows; first table row wins; FIX-O-35/T-93 remains O-06 | V6-01/V6-09 |
| T-105 | responseShapeDigest vector and mismatch | RS_ABS_B digest matches `sha256:00724a8e…6ac1`; mismatch yields cleanup/1 INCOMPLETE + unknown + response-shape-digest-mismatch/cleanup-unconfirmed | R7-01 |
| T-106 | Registry payload provenance construction | payload has no provenance field; constructed trusted_registry object from anchor/snapshot/entry; payload provenance rejected; integrity/membership/provenance distinct | R7-02 |
| T-107 | Evidence-to-payload binding | stream trusted payload truncated vs evidence complete → output-limit/1 FAIL registry-payload-mismatch; destruction observedAt mismatch → cleanup/1 FAIL/failed | R7-03 |
| T-108 | Assurance monotonicity fixtures | declared stays declared for missing/expired/foreign/unverified/valid attestation; attested/tested_once invalid caps at documented + attestation-not-verified | R7-04 |
| T-109 | Unauthenticated providerResponses | valid-looking 404 response cannot confirm; cleanup/1 INCOMPLETE + unknown + provider-response-unauthenticated/cleanup-unconfirmed | R7-05 |
| T-110 | Cleanup verdict evaluation pipeline and precedence | receipt claims never override evaluated cleanup/1; structural invalid rejected entirely; failed > unknown > confirmed; §10.1 tables produce deterministic outcomes and limitations | SA-06 |
| T-111 | Claim-specific attestation scope | exact canonical scope token required; missing/empty/duplicate/unknown/wrong-claim scope invalid; valid scope sorted in capabilityDigest; providerLookup normalized | SA-05 |
| T-112 | Snapshot selection and ResponseShape binding | policy snapshot selected by exact registryRef; same-snapshot shape/schema resolution; missing/ambiguous unknown; digest/schema mismatch assigned outcomes | SA-01 |
| T-113 | providerTotalBytes Option A wire semantics | explicit null rejected at ingress before digest; absence only; validation order/types/equality; expected preimage digest vectors | SA-02 |
| T-114 | Duplicate/conflicting registry snapshots | duplicate identity/entries invalid; no trusted provenance; cleanup unknown with registry-snapshot-ambiguous | R7-10 |
| T-115 | FIX-O-16 corrected materialization | `{"ok":"no"}\n` schema-invalid → O-14 FAIL; digest `3baeb0da…6ba4`; previous `{"ok":false}` expectation invalid | V6-F16 |
| T-116 | Destruction observation uniqueness/digest binding | unique observationId; carried destructionObservationDigest equals recomputation; duplicate/mismatch failed; missing unknown | SA-03 |
| T-117 | Cleanup evidence-kind consistency | canonical inventory all kinds; observed_absent_after_termination included in providerResponses override in §11.1/§10.1/review | SA-07 |
| T-118 | VerifierContext admission boundary cases | producer structural rejection (no report) separated from context missing/invalid/anchor/registry-integrity/ambiguous-snapshot/missing-historical/source-vs-private mutation; exact deterministic reports/limitations | SA-08 |
| T-119 | Context failure combinations and precedence | producer rejection wins; FAIL admission dominates INCOMPLETE; limitations collected; no evidence evaluation on admission failure | SA-08 |
| T-120 | No PASS/confirmed without valid trusted context | missing/invalid/anchor/registry/ambiguous/mutation contexts cannot produce PASS or confirmed cleanup; consumer rejection/no fallback | SA-08 |
| T-121 | Missing context + O-09 digest mismatch | independent digest predicate evaluated; output-digest/1 FAIL dominates admission INCOMPLETE; report verdict FAIL; cleanup unknown; limitations admission + output-digest-mismatch | SA-09 |
| T-122 | Missing context + O-02 duplicate output IDs | independent duplicate-output predicate FAIL dominates; output-digest/1 FAIL; report verdict FAIL; cleanup unknown | SA-09 |
| T-123 | Missing context + output-limit violation | independent artifactBytes/maxima/limits predicate FAIL evaluated; output-limit/1 FAIL; report verdict FAIL; no suppression | SA-09 |
| T-124 | Ambiguous context + independent FAIL | independent FAIL dominates ambiguous admission INCOMPLETE; affected check/report verdict FAIL; admission limitation preserved | SA-09 |
| T-125 | Missing context + all independent checks passing | independent checks pass/NA; context-dependent checks remain INCOMPLETE; report verdict INCOMPLETE; cleanup unknown; no PASS/confirmed | SA-09 |
| T-126 | Invalid context + independent FAIL | fail-closed admission FAIL preserved; independent FAIL evaluated/recorded; context checks forced FAIL; verdict FAIL/cleanup failed with both limitation sets | SA-09 |
| T-127 | Mid-verification mutation after independent checks completed | all checks FAIL; prior independent/context evidence discarded/overwritten; verdict FAIL/cleanup failed; context-mutation+cleanup-failed | SA-09 |
| T-85 | Schema digest resolves to missing/ambiguous validator or schema artifact | INCOMPLETE; no PASS | M-02 |
| T-86 | Draft 2020-12 refs/format/duplicate JSON keys/invalid JSON/meta-schema/anchors | deterministic FAIL/INCOMPLETE per §11.4 | M-02/V6-12/V6-14 |
| T-87 | `exact_bytes` requested for output artifacts | no output exact-bytes comparison; digest/schema only | M-01/M-02 |
| T-88 | Multiple output conditions (duplicate/extra/metadata/digest/schema) | first matching §11.3 row wins | M-01 |
| T-89 | Null vs empty vs no obligation | NOT_APPLICABLE/NOT_EVALUATED/INCOMPLETE distinct | M-01 |
| T-90 | Schema artifact/descriptor/registry integrity classes | missing → INCOMPLETE; digest/descriptor/registry mismatch → FAIL | R-A01 |
| T-91 | Validator timeout/hung/abort-race/non-boolean execution | boundary abort/terminate → FAIL; abort before commit wins; non-boolean → error; unterminatable → FAIL/no PASS | R-A02/V6-13 |
| T-92 | Complete FIX-O base/delta matrix + combined precedence | one deterministic result per fixture | R-A03 |
| T-93 | Missing schema artifact + undeclared artifact | O-06 FAIL, not O-05e | R-A03/precedence |
| T-94 | `b64:bm90LWpzb24K` = valid UTF-8 invalid JSON (FIX-O-19); `b64://4=` = malformed UTF-8 (FIX-O-36) | distinct FAILs after metadata/digest checks pass: invalid-json vs invalid-utf8 | R-A03/V6-01/V6-03 |
| T-95 | All FIX-O-01–36 materialized deltas | complete objects/patches, all matching rows, exact per-fixture `output-digest/1` outcome; FIX-O-33 distinct from FIX-O-18 | R-A03/V6-08/V6-10 |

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
| T-86 | schema Draft 2020-12 | remote/unresolved ref, invalid JSON/duplicate keys, meta-schema failure, `#anchor` | §11.4 | FAIL | Deterministic schema failure |
| T-87 | output artifacts | exact_bytes requested | §11.4 | no output exact comparison | exact_bytes is absence-response only |
| T-88 | multiple conditions | duplicate + extra + metadata/digest mismatch | §11.3 | lowest matching row | Fixed precedence |
| T-89 | output obligation variants | null/empty/no obligation | §11.3 | NOT_EVALUATED/INCOMPLETE/NOT_APPLICABLE | Distinct evidence states |
| T-90 | schema artifact/descriptor | missing vs digest/descriptor/registry mismatch | §11.3–§11.4 | INCOMPLETE vs FAIL | Integrity classification |
| T-91 | validator execution boundary | timeout/hung/abort-race/non-boolean/unterminatable | §11.4 | FAIL/no PASS | Deployment boundary required |
| T-92 | complete fixture matrix | base/delta and combined precedence | §11.3 | one result per FIX-O | No discretion |
| T-93 | Base-B missing schema + extra artifact | both conditions | §11.3 | O-06 FAIL | Structural precedence |
| T-94 | Base-B output | FIX-O-19 `b64:bm90LWpzb24K` valid UTF-8 invalid JSON; FIX-O-36 `b64://4=` malformed UTF-8 | §11.3/§11.4 | invalid-json vs invalid-utf8 FAIL | Parser distinction |
| T-95 | FIX-O-01–36 | full materialized deltas and all matching rows | §11.3 | one result per fixture | No ambiguity |
| T-96 | Base-B output/schema | malformed UTF-8 bytes | §11.3/§11.4 | `invalid-utf8` FAIL; no replacement text | Strict decoding |
| T-97 | schema refs/meta-schema | `#anchor`, unresolved pointer, invalid structure | §11.4 | O-13 distinct limitation codes | Explicit classification |
| T-98 | validator result edge | non-boolean/throw/abort-race/unterminatable | §11.4 | O-15 codes; abort wins if observed before commit | Deterministic race |
| T-99 | contextDigest | old key, unsorted snapshots, reordered snapshots | §2.1/§2.5 | invalid/recomputed; equivalent sorted context same digest | Canonical preimage |
| T-100 | registry entries | permuted array with matching digest | §2.2 | FAIL independent order check | Deterministic validation |
| T-101 | receipt/report arrays | permuted outputs/limitations/checks/evidence | §3.1.1/§13 | identical digests; no conflict | Canonical arrays |
| T-102 | fixture materialization | complete base/delta, byte grammar | review §2.2.1 | exact reproducible input | No ambiguity |
| T-103 | registry payload | entryType/payload mismatch | §2.2 | FAIL | One payload schema per type |
| T-104 | fixture precedence | complete matching-row enumeration | §11.3 | first matching row wins; O-06 for FIX-O-35 | No shortcut parsing |
| T-105 | response shape policy | responseShapeDigest vector/mismatch | §8.1/§11.1 | vector matches; mismatch → unknown/INCOMPLETE | Digest binding required |
| T-106 | registry schema payload | verified trusted anchor/snapshot/entry | §2.1/§2.2 | constructed trusted_registry provenance; no payload provenance field | No invented provenance |
| T-107 | registry stream/destruction evidence | trusted payload truncated vs evidence complete; destruction field mismatch | §2.1/§8.1/§9 | FAIL with registry-payload-mismatch; no complete/destroyed | Payload authoritative |
| T-108 | attestation normalization | missing/expired/foreign/unverified/valid claims | §7/§11.1 | monotone non-increasing; declared never documented | No assurance upgrade |
| T-109 | absence response evidence | crafted 404 bytes with matching digest | §8.1/§11.1 | cleanup unknown/INCOMPLETE with unauthenticated limitation | Digest is not provider authenticity |
| T-110 | cleanup verdict pipeline | receipt confirmed with unauthenticated/destruction-mismatch evidence; claim conflicts | §10/§10.1/§11.1 | evaluated result authoritative; unknown/failed/claim-mismatch | No receipt override |
| T-111 | attestation scope | wrong/missing/empty/duplicate/unknown scope; matching scope | §7 | invalid scope → documented+limitation; exact token required | Scope binds claim |
| T-112 | snapshot selection | two versions; wrong snapshot; schema digest mismatch | §8.1 | selected policy snapshot only; unknown outcomes | No latest fallback |
| T-113 | providerTotalBytes null | absent vs explicit null/string/negative/fractional/unsafe | §9 | null rejected at ingress; absent sentinel digest only | Option A |
| T-114 | duplicate snapshots | same identity identical/conflicting; duplicate entries | §2.1/§2.2 | invalid/no trusted provenance; cleanup unknown | Deterministic ambiguity |
| T-115 | FIX-O-16 fixture | schema-invalid JSON bytes vs SCHEMA_B | §11.3/§11.4 | O-14 FAIL schema-validation-failed | Corrected fixture |
| T-116 | destruction observation | duplicate/missing/mismatched observation/digest | §8.1 | duplicate/mismatch FAIL/failed; missing unknown | No confirmed destruction |
| T-117 | evidence-kind inventory | all Confirmed/Unknown/Failed/NotAttempted kinds | §8.1/§10.1/§11.1 | same accepted/omitted kinds across sections | observed_absent included |
| T-118 | context admission boundary | missing/struct invalid/anchor/registry integrity/ambiguous snapshot/missing historical/source-private mutation | §2.1/§10.1 | deterministic INCOMPLETE/FAIL reports; no context treated as producer input | SA-08 |
| T-119 | context failure combinations | producer invalid + missing context; anchor + registry failure; ambiguous + missing snapshot | §2.1 matrix | producer rejection first; FAIL dominates INCOMPLETE | Deterministic precedence |
| T-120 | trusted-context requirement | any admission failure with report | §2.1/§11 | no PASS/confirmed; context-dependent checks forced; receipt claims ignored | Fail-closed |
| T-121 | missing context + O-09 | FIX-O-12 patch, no context | §11.0/§11.3/§10.1 | output-digest FAIL O-09 dominates; verdict FAIL; cleanup unknown |
| T-122 | missing context + O-02 | FIX-O-10 patch, no context | §11.0/§11.3/§10.1 | output-digest FAIL O-02 dominates; verdict FAIL; cleanup unknown |
| T-123 | missing context + output-limit | artifactBytes 999 vs outputs sum 5 | §11.0/§11.1/§10.1 | output-limit FAIL dominates; verdict FAIL; cleanup unknown |
| T-124 | ambiguous context + independent FAIL | duplicate snapshot + O-08 metadata mismatch | §2.1/§11.0/§10.1 | independent FAIL dominates admission INCOMPLETE; verdict FAIL; limitations both |
| T-125 | missing context + independent pass | valid Base-A inputs, no context | §2.1/§11.0/§10.1 | context-dependent checks INCOMPLETE; verdict INCOMPLETE; cleanup unknown |
| T-126 | invalid context + independent FAIL | contextDigest ZERO + O-09 mismatch | §2.1/§11.0/§10.1 | admission FAIL + independent FAIL recorded; verdict FAIL/cleanup failed |
| T-127 | mid-mutation after independent pass | snapshot/nested mutation after independent PASS | §2.1/§10.1/§11.0 | all checks FAIL; prior evidence discarded; verdict FAIL/cleanup failed |

T-01–T-127 are required contract tests; **none executed against v0.2.3.3.11**. T-22 needs shared executable fixtures and a full per-check expected matrix; RV-18 remains partial.

## 7. Compatibility and migration

- v0.2.3.3.11 remains `contractVersion:'0.2'`; it is the SA-09 independent-predicate preservation
  correction. v0.2.2 through v0.2.3.3.10 receipts/reports/verification behavior that suppress
  independently evaluable FAILs under context admission or stop independent evaluation on admission
  failure are **not v0.2.3.3.11-conformant**.
- Registry entry/registry/context digest domains and preimages remain unchanged; valid
  v0.2.3.3.10 snapshot/context data remain readable. Implementations that force whole
  context-dependent checks INCOMPLETE without evaluating independent predicates, or that ignore
  independent FAILs once admission is INCOMPLETE, must be re-evaluated.
- Old records MUST be treated as legacy/incomplete; no synthesis of policy, binding, response
  bytes, artifact bytes or attestation. Re-execution/reissue is required for v0.2.3.3.11 conformance.
- v0.1 remains `LegacyVerificationReport`, never v0.2.3.3.11 PASS.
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
backstop; provider isolation/egress claims; external secret/configuration authorities; provider ID
reuse TOCTOU between inspect and terminate when no atomic conditional terminate exists (V6-11; §7,
§17); no runtime implementation or executed tests.

**Unresolved/partial:** unscheduled R7-06–R7-09 and R7-11–R7-26 remain open; R7-10, SA-08 and SA-09
addressed at contract level pending independent re-audit; RV-18 conformance fixtures/two-
implementation execution; provider-specific policy values; consistent local tamper detection;
cross-process CAS/fencing (out of scope).

### Unresolved issues

- RV-18: fixture specifications are now fully materialized in §2.2.1, but no shared executable fixture
  files or completed two-implementation matrix exist; T-22 remains a meta-test.
- Provider-specific absence policies, lookup visibility, idempotency lifetime/resource identity,
  provider/API versions and case/Unicode filesystem behavior require provider conformance evidence.
- External attestation issuer policy and local-storage tamper anchor remain outside FER.
- Provider ID reuse TOCTOU between inspect and terminate is accepted bounded; implementation
  consequence: adapters cannot claim atomic fencing and SHOULD use conditional terminate where the
  provider supports it; confirmed cleanup still requires post-termination evidence.
- R7-01–R7-05 and v0.2.3.3.9 SA findings, SA-08 admission boundary and SA-09 predicate preservation
  are corrected at contract level only (pending independent re-audit); R7-06–R7-09 and R7-11–R7-26
  remain open with no silent closure.
- No v0.2.3.3.11 implementation or runtime/provider validation exists.

## 10. Implementation-readiness self-assessment

**NOT_READY for implementation authorization.**

SA-09 is corrected at contract level (SA-08 remains pending independent re-audit), but unscheduled
R7 findings remain open, there is no implementation, no executed v0.2.3.3.11 conformance suite, no
shared executable interop fixtures and no independent approval. The contract is not ready for
implementation authorization; deployment/implementation claims are not made.

## 11. Change summary vs v0.2.3.3.10

This revision is documentation-only and changes only the v0.2.3.3.11 files. Actual delta:

- §2.1 SA-08 matrix/aggregation updated for independent predicate preservation: missing/ambiguous
  context evaluate independent predicates and aggregate FAIL>INCOMPLETE (independent FAIL dominates
  admission INCOMPLETE, cleanup failed if independent cleanup FAIL else unknown); invalid
  context/anchor/registry integrity stays fail-closed FAIL with independent predicates still
  evaluated/recorded; mid-verification mutation all-checks-FAIL discards evidence.
- §10.1 rewritten to deterministic 8-step pipeline separating producer validation, context admission
  classification, always-run independent predicate evaluation, prohibited context-dependent
  resolution under non-admitted context, cleanup predicates/claims, verdict aggregation and report
  serialization; removes stop-steps contradiction; SA-06 cleanup inventory/precedence/claim
  protections preserved.
- §11.0 adds per-predicate dependency matrix for every check; §11/§11.1/§11.3 classify
  context-independent vs context-dependent predicates (output-digest O-01..O-12/parser rows vs
  O-05/O-13 schema/O-14/O-15/O-16; output-limit local predicates vs trusted completeness;
  capabilities placement/egress/TTL/digest vs attestation-time normalization; cleanup independent
  failure/observation predicates vs trusted policy/registry/destruction confirmation).
- Review package adds SA-09 disposition/dependency/cross-section audit sections, fixtures
  `SA09-F01…F07` (§2.12), T-121–T-127, S-72–S-78, updated SA08 fixture outcomes and revision
  history. Unscheduled R7 findings remain open; SA-08 not independently closed.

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
- S-44: FIX-O-19/36 artifact metadata/digest matches receipt → parser stage reached; invalid JSON vs malformed UTF-8 distinguished (V6-01/V6-03).
- S-45: schema artifact digest uses raw-byte SHA-256 instead of §8 `artifactDigest` → O-05a; fixture uses §8 artifactDigest (V6-04).
- S-46: schema registry entry payload contains `provenance` → payload validation FAIL; provenance is separate (V6-02).
- S-47: `contextDigest` computed with `validatorBindings` key or unsorted snapshots → invalid; recomputed with `schemaValidators` and sorted snapshots (V6-05).
- S-48: permuted `receipt.outputs`/`report.checks`/limitations/evidence arrays → same digests; no ledger conflict (V6-07).
- S-49: registry entries permuted while `registryDigest` recomputes → FAIL independent order check (V6-06).
- S-50: validator resolves true after abort observed → abort wins/timeout; non-boolean → O-15 error (V6-13).
- S-51: `#foo` anchor or meta-schema-invalid schema → O-13 schema-ref-unresolved / schema-invalid (V6-12/V6-14).
- S-52: provider ID reused between inspect and terminate → bounded accepted TOCTOU residual; post-termination evidence required (V6-11).

- S-53: `AbsencePolicy.responseShapeDigest` does not match JCS digest of resolved ResponseShape → cleanup unknown/INCOMPLETE with response-shape-digest-mismatch (R7-01).
- S-54: registry schema payload has no provenance field → verifier constructs trusted_registry provenance from validated anchor/snapshot/entry; payload with provenance fails strict validation (R7-02).
- S-55: trusted stream payload says truncated while producer evidence says complete with recomputed self digest → payload binding rejects; output-limit/1 FAIL registry-payload-mismatch (R7-03).
- S-56: declared claim with expired/foreign/unverified/valid attestation never becomes documented; attested with invalid attestation caps at documented + attestation-not-verified (R7-04).
- S-57: producer supplies valid-looking 404 providerResponses with matching responseDigest → cleanup unknown/INCOMPLETE with provider-response-unauthenticated + cleanup-unconfirmed; not provider-confirmed (R7-05).

- S-58: receipt claims confirmed with unauthenticated providerResponses evidence → evaluated cleanup/1 INCOMPLETE, cleanupVerdict unknown with cleanup-claim-mismatch (SA-06).
- S-59: receipt claims confirmed with destruction payload mismatch → cleanup/1 FAIL, cleanupVerdict failed, no confirmed (SA-06).
- S-60: attested claim with unrelated scope `["technical.egress"]` → documented + attestation-not-verified, not attested (SA-05).
- S-61: policy in `(R,1)` with responseShapeDigest from `(R,2)` → selected snapshot `(R,1)` mismatch → unknown, no latest fallback (SA-01).
- S-62: trusted stream payload without providerTotalBytes, producer evidence with explicit null → rejected at ingress before digest (SA-02).
- S-63: two snapshots same `(R,1)` conflicting content → no trusted provenance; cleanup unknown with registry-snapshot-ambiguous (R7-10).
- S-64: FIX-O-16 `{"ok":"no"}` vs SCHEMA_B → O-14 schema-validation-failed; previous `{"ok":false}` was schema-valid/V6-F16 (V6-F16).
- S-65: duplicate destruction observationId / wrong carried destructionObservationDigest → cleanup/1 failed, no provider_confirmed_destruction (SA-03).

- S-66: Producer receipt structurally invalid plus missing/invalid VerifierContext → producer structural rejection wins, no report (SA-08).
- S-67: Missing VerifierContext → INCOMPLETE context-admission report, forced context checks INCOMPLETE, cleanup unknown, no PASS/confirmed (SA-08).
- S-68: Structurally invalid context or contextDigest mismatch / invalid anchor / registryDigest mismatch → FAIL context-admission report, cleanup failed, exact limitations (SA-08).
- S-69: Duplicate/conflicting snapshot identity → INCOMPLETE context-admission report, cleanup unknown with registry-snapshot-ambiguous, no trusted provenance (SA-08/R7-10).
- S-70: Missing historical snapshot in valid context → resolution miss INCOMPLETE, no latest fallback; source context mutation after snapshot → continues isolated (SA-08).
- S-71: Mid-verification private snapshot mutation/contextDigest recheck mismatch → fail-closed abort report all checks FAIL, evidence discarded, no PASS/confirmed (SA-08).

- S-72: Missing context + independent O-09 digest mismatch → output-digest/1 FAIL dominates admission INCOMPLETE; verdict FAIL; cleanup unknown; limitations both (SA-09).
- S-73: Missing context + independent O-02 duplicate outputs → output-digest/1 FAIL; verdict FAIL; cleanup unknown (SA-09).
- S-74: Missing context + independent output-limit violation → output-limit/1 FAIL; verdict FAIL; cleanup unknown (SA-09).
- S-75: Ambiguous context + independent metadata FAIL → independent FAIL dominates; verdict FAIL; admission limitation preserved (SA-09).
- S-76: Missing context + all independent predicates pass → context-dependent checks INCOMPLETE; verdict INCOMPLETE; cleanup unknown; no PASS/confirmed (SA-09).
- S-77: Invalid context + independent FAIL → fail-closed admission FAIL plus independent FAIL recorded; verdict FAIL/cleanup failed (SA-09).
- S-78: Mid-verification mutation after independent checks passed → all checks FAIL, prior evidence discarded, verdict FAIL/cleanup failed (SA-09).

Remaining counterexamples: consistent local tamper (accepted residual), provider-specific policies,
untrusted provenance availability/no external verification and no executed implementation/tests.

## 13. Publication status

- Branch: `docs/fer-v0.2.3.3.11`
- Files: `docs/fer-execution-contract-v0.2.3.3.11.md`, `docs/fer-v0.2.3.3.11-review-package.md`
- Baseline: `4ef4663def80b6acc209fc26c809f3ec50e5224b` (v0.2.3.3.10); v0.2.3.3.10 and earlier documents unchanged.
- Issue #9 remains open; no merge, no implementation authorization.
- Status: **DRAFT / NOT NORMATIVE / IMPLEMENTATION NOT AUTHORIZED**.
- Implementation authorization: **NONE**.

## 14. Revision history

| Revision | Branch / commit | Baseline | Scope |
| --- | --- | --- | --- |
| v0.2.3.3.5 | `docs/fer-v0.2.3.3.5` / `191fdbf` | v0.2.3.3.4 `d7c4e44` | Fixture precedence correction (V6 baseline). |
| v0.2.3.3.6 | `docs/fer-v0.2.3.3.6` / `0944344` | v0.2.3.3.5 `191fdbf` | Fixture consistency correction; FIX-O uniqueness and 19/36 distinction. |
| v0.2.3.3.7 | `docs/fer-v0.2.3.3.7` / `80fb38a` | v0.2.3.3.6 `0944344` | Targeted normative correction V6-01–V6-05, V6-07, V6-10; residual V6 dispositions. |
| v0.2.3.3.8 | `docs/fer-v0.2.3.3.8` / `44a2c87` | v0.2.3.3.7 `80fb38a` | Stage A trust semantics R7-01–R7-05. |
| v0.2.3.3.9 | `docs/fer-v0.2.3.3.9` / `ec82fe5` | v0.2.3.3.8 `44a2c87` | Normative closure patch SA-06, SA-05, SA-01, SA-02, R7-10, V6-F16, SA-03, SA-07. |
| v0.2.3.3.10 | `docs/fer-v0.2.3.3.10` / `4ef4663` | v0.2.3.3.9 `ec82fe5` | VerifierContext admission boundary correction SA-08. |
| v0.2.3.3.11 | `docs/fer-v0.2.3.3.11` / this commit | v0.2.3.3.10 `4ef4663` | Independent predicate preservation under context admission SA-09. |
