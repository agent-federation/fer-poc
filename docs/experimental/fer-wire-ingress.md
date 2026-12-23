# Experimental FER v0.2 wire ingress (E1a)

**Status: EXPERIMENTAL / NON-NORMATIVE.** This is a bounded prototype of strict
byte-level ingress and `ExecutionRequest` validation. It is not a normative FER
implementation, not a conformance claim, and not production software.

- Baseline: FER execution contract `v0.2.3.3.11`, commit
  `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, pinned copy at
  [`audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md`](../../audits/g7/baseline/fer-execution-contract-v0.2.3.3.11.md).
- Authorization: Issue #39 owner comment
  `APPROVE — E1a EXPERIMENTAL IMPLEMENTATION GO`.
- Pinned contract status: `DRAFT / NOT NORMATIVE`. Nothing here changes that.

## 1. Scope

Implemented:

1. strict UTF-8/JSON parsing of supplied request bytes, with no repair;
2. duplicate-key rejection at every object level;
3. rejection of unpaired surrogate escapes, non-finite numbers, malformed
   UTF-8/JSON, oversized input and over-deep input;
4. strict §4 `ExecutionRequest` validation in the contract's order: schema,
   path/identifier refinements, limit ranges/defaults, semantic duplicates;
5. pure §3 `PreflightError` and `PreflightFailedOutcome` construction.

Not implemented (explicitly excluded by #39): `ExecutionReceipt` and
`VerificationInput` schemas, `VerifierContext`/trust anchors, digest
computation, RFC 8785 JCS, registry/evidence binding, JSON Schema validation of
outputs, concrete execution predicates, provider-response authentication,
Sandcovery/E2B, PAP/DSH/federation integration, deployment.

## 2. Module map

| File | Contents |
| --- | --- |
| `src/experimental/wire/strict-json.ts` | strict UTF-8 decode and recursive-descent JSON parser; size/depth caps; duplicate-key and Unicode-scalar checks |
| `src/experimental/wire/execution-request.ts` | wire types, §4 bounds, four validation phases, `PreflightError`/`PreflightFailedOutcome` construction, byte-ingress entry point |
| `src/experimental/wire/index.ts` | wire surface |
| `tests/experimental/wire-strict-json.spec.ts` | parser positive/negative cases |
| `tests/experimental/wire-execution-request.spec.ts` | request validation, boundary, duplicate, ingress and preflight cases |
| `tests/experimental/wire-fixtures.ts` | implementation-generated fixtures (not normative vectors) |

Nothing in these modules imports a provider, the lifecycle store, the ledger or
the v0.1 verifier. Validation is a pure function over supplied bytes or values.

## 3. Source-to-code traceability

| Rule | Pinned source | Code | Test |
| --- | --- | --- | --- |
| `contractVersion` is exactly `'0.2'`; request carries no `ferVersion`/`requestDigest` | §2 version taxonomy; §4 type and validation step 1 | `checkRequestSchema`, `TOP_LEVEL_KEYS` | "rejects the wrong contract version"; "rejects unknown top-level fields..." |
| Exact top-level fields; required present; optional omitted, never `null` | §4 `ExecutionRequest` type and "Optional fields MUST be omitted when absent; explicit `null` is invalid" | `checkExactKeys`, `checkRequestSchema` | "rejects explicit null for optional wire fields"; "rejects explicit null for required fields" |
| Nested objects are strict too | §4 "`ExecutionRequest` is strict"; §3.1 "All fields are strict; unknown fields fail validation" | `checkInputsSchema`, `checkEnvironmentSchema`, `checkLimitsSchema`, `checkEgressSchema`, `checkPlacementSchema`, `checkExpectedOutputSchema` | "rejects unknown fields inside every nested object" |
| `Digest` is `sha256:` + 64 lowercase hex | §3.1 `Digest`; §4 `expectedOutput.schema`, `placement.configurationDigest`; §11.4 | `checkDigest`, `DIGEST_PATTERN` | "rejects invalid digest formats" |
| Inputs length 1–16; each `id` 1–256 | §4 invariants | `checkLimitRanges`, `checkPathAndIdentifierRefinements` | "enforces input count..."; "enforces input id length..." |
| Input path absolute normalized POSIX, no `.`/`..`, no NUL | §4 invariants; §5 path rules | `isCanonicalAbsolutePosixPath`, `checkPath` | "rejects non-canonical or traversing paths..." |
| Each input `bytes` non-negative integer ≤ 64 MiB; total ≤ 256 MiB | §4 invariants | `checkLimitRanges` | "enforces input count, per-input bytes and total input bytes" |
| `command` length 1–65,536 | §4 invariants | `checkPathAndIdentifierRefinements` | "enforces command length..." |
| `cwd` and `expectedOutput.paths[]` are paths; max 16 expected paths; duplicate paths fail | §4 invariants; §5 | `checkPath`, `checkLimitRanges`, `checkSemantics` | "rejects non-canonical..."; "enforces placement-provider, slug and expected-path bounds"; "rejects duplicate placement providers and expected-output paths" |
| `expectedOutput.schema` is a `Digest` | §4; §11.4 | `checkDigest` | "rejects invalid digest formats" |
| Environment name grammar; duplicate names by exact code-point equality; literal ≤ 8 KiB; secret refs are references | §4 invariants; §5 string/duplicate rules; §17 (secret-ref syntax is external) | `checkEnvironmentSchema`, `checkPathAndIdentifierRefinements`, `checkLimitRanges`, `checkSemantics` | "enforces the environment-name grammar"; "rejects duplicate environment names..."; "enforces environment literal size in UTF-8 bytes"; "rejects an empty secret reference" |
| Placement providers max 16, duplicates fail, empty array allowed; slug max 64; configuration digest | §4 invariants | `checkLimitRanges`, `checkSemantics`, `checkDigest` | "enforces placement-provider, slug and expected-path bounds"; duplicate-provider case |
| Allowlist destinations non-empty, no duplicates, no empty strings | §4 invariants | `checkSemantics` | "rejects invalid allowlist combinations" |
| Limit ranges | §4 invariants | `checkRange`, `checkLimitRanges` | "enforces every §4 limit range at its boundary" |
| Log-budget defaults 65,536 | §4 invariants; §5 normalization; §5.1 "A request that omits `maxStdoutBytes`/`maxStderrBytes`..." | `DEFAULT_LOG_BUDGET_BYTES`, `validateExecutionRequest` | "accepts a minimal request and resolves the §5.1 log-budget defaults"; "§5.1 Vector B..." |
| Validation order: schema → paths/identifiers → limits/defaults → duplicates → preflight | §4 "Validation MUST occur in this order" | `validateExecutionRequest` phase sequence | phase assertions in the rejection tests |
| Duplicate detection is exact code-point equality, before canonicalization | §5 duplicate-detection rules | `checkSemantics` (`Map` on exact strings) | duplicate cases, case-sensitive `PATH`/`Path` |
| Invalid request creates no lifecycle record and calls no provider | §4 final invariant | no provider/lifecycle imports in the wire modules; rejection returns no request | "rejects an invalid request at the request stage without returning a request" |
| Preflight error and outcome shapes | §3 `PreflightError`, `PreflightFailedOutcome`, `NoResourceCleanup`; §8 `NotAttemptedEvidence` | `PreflightError`, `PreflightFailedOutcome`, `toPreflightError`, `createPreflightFailedOutcome` | "constructs the §3 PreflightError..." |
| Strict UTF-8, no lossy decoding | §11.4 JSON parsing rules (applied to request ingress by #39) | `parseStrictJson` (`TextDecoder` with `fatal: true`) | "rejects malformed UTF-8 instead of substituting U+FFFD" |
| Invalid JSON rejected; non-finite numbers rejected | §11.4 | `StrictJsonParser`, `parseNumber` | "rejects malformed JSON without repair"; "rejects non-finite numbers" |
| Duplicate object keys rejected, never last-wins | §11.4 (the contract's only stated duplicate-key parsing rule; applied at request ingress by #39) | `parseObject` | "rejects duplicate keys at every level..." |
| Strings are Unicode scalar sequences; unpaired surrogates invalid | §5 string rules; §11.4 strict decoding | `parseUnicodeEscape`, `isWellFormedUnicode` | "rejects unpaired surrogate escapes..."; "recognizes well-formed and ill-formed Unicode strings" |

## 4. Validation phases

`validateExecutionRequest(value)` returns a request only if all four phases pass:

| Phase | Contents | Example problem code |
| --- | --- | --- |
| 1. `strict-schema` | exact keys, required/optional presence, `null` rejection, types, discriminants, digest shape | `unknown-field`, `null-not-allowed`, `digest-invalid` |
| 2. `path-identifier` | POSIX path shape, input-id and command lengths, identifier non-emptiness, environment-name grammar | `path-invalid`, `identifier-invalid`, `length-invalid` |
| 3. `limits` | input count/bytes/total, all limit ranges, literal-value bytes, provider/path counts, log-budget defaults | `limit-range`, `limit-count`, `limit-bytes` |
| 4. `semantic` | duplicate input ids/paths, environment names, allowlist entries, placement providers, expected paths; allowlist non-empty | `duplicate-input-id`, `allowlist-invalid` |

A rejection is mapped to one §3 `PreflightErrorCode` with a documented priority
(`contract_version`, `unknown_field`, `path_invariant`, `duplicate_input`,
`limit_invalid`, `invalid_request`). The detailed `problems` and human-readable
`issues` are retained; no partially validated request is returned.

## 5. Ambiguities and documented decisions

The contract is not fully explicit at this boundary. These are the decisions
made, kept visible rather than silently normalized:

1. **`ExecutionLimits` type vs defaults.** §4's type marks all five fields
   required, but §4's prose gives log-budget defaults and §5.1 explicitly
   requires an omitted `maxStdoutBytes`/`maxStderrBytes` to be defaulted to
   65,536. This implementation follows the more specific §5.1 rule: omission is
   accepted and defaults are resolved; explicit `null` is rejected.
2. **Top-level identifier grammar.** §4 gives no length or character grammar
   for `executionId`, `taskId` or `policyVersion`. They are required to be
   non-empty, well-formed strings; no other grammar is invented.
3. **Secret-reference syntax.** §17 states that secret-ref syntax/authority is
   external. Only a non-empty `ref` string is required; no scheme or authority
   is validated.
4. **Length units.** §4 says "length" without a unit. Command and id lengths
   are counted in Unicode code points (matching §5's scalar-value semantics);
   "KiB" values are counted as UTF-8 bytes.
5. **Limit integrality.** §4 states ranges only for limits, unlike the explicit
   "non-negative integer"/safe-integer language used for byte counts elsewhere
   (§4 inputs, §9 evidence). This implementation accepts finite numbers in
   range and does not invent an integer restriction. Fractional byte budgets
   therefore remain an open contract question.
6. **Maximum wire size.** §4 defines no document-size cap. The implementation
   default is 4 MiB (`MAX_EXECUTION_REQUEST_BYTES`), configurable at the call
   site down or up to the absolute 64 MiB ceiling
   (`MAX_JSON_BYTES_HARD_CEILING`). The ceiling cannot be raised by call-site
   configuration.
7. **Nesting depth.** §4 defines no depth cap. The implementation default is
   128 (`DEFAULT_MAX_JSON_DEPTH`), configurable at the call site down or up to
   the absolute 256 ceiling (`MAX_JSON_DEPTH_HARD_CEILING`). The ceiling cannot
   be raised by call-site configuration.
8. **Byte-order mark.** JSON RFC 8259 permits parsers to ignore a BOM; this
   implementation rejects it rather than silently stripping it.
9. **JSON number precision.** Numbers are parsed as IEEE-754 doubles; values
   that overflow are rejected. Lossy large integers are not separately
   rejected, because every numeric field in this request has a bounded range
   that rejects them in phase 3.

## 6. Static-analysis dispositions

SonarCloud reported `D Security Rating on New Code` (required ≥ A) on PR #40.
Its issue API is not accessible without a token, but the GitHub check-run
annotations expose 13 findings. All were addressed in the code, none was
suppressed or marked false-positive:

| Count | Finding | Location | Disposition |
| --- | --- | --- | --- |
| 7 | "Make sure publicly writable directories are used safely here." | `tests/experimental/wire-fixtures.ts` L30, L45, L46, L49, L65 (×2), L80 | The fixtures only carry path strings and never touch the filesystem. The fixture root was changed from `/tmp/fer` to the non-world-writable `/srv/fer` (`FIXTURE_ROOT`), so the hardcoded public-directory literals are gone. |
| 6 | "Add at least one assertion to this test case." | `tests/experimental/wire-execution-request.spec.ts` L160, L273, L290, L300, L352, L360 | Each test now contains a direct `expect(...)` assertion on the value under test (rejection code, accepted environment count, egress value or resolved limit) instead of relying only on assertion helpers. |

The Sonar issue keys for the annotations above were `AaKjdY0P-M9U2pWyg79i`, `…79j`, `…79k`, `…79l`, `…79m`, `…79n`, `…79o` (fixtures) and `AaKjdYzQ-M9U2pWyg79c`, `…79d`, `…79e`, `…79f`, `…79g`, `…79h` (tests). No Quality Gate condition was edited.

## 7. Tests

```bash
bun test tests/experimental/wire-strict-json.spec.ts tests/experimental/wire-execution-request.spec.ts
bun run typecheck
bun test tests/experimental
```

The fixtures are deterministic and offline. Digests come from the pinned §5.1
examples, but the request objects are implementation-generated wire fixtures:
§5.1 shows canonical intents with normalized `null` members, not wire requests.
No test claims to be a normative FER vector.
