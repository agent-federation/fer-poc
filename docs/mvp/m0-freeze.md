# FER experimental MVP — M0 freeze record

**Status:** experimental freeze for the M0–M1 track. It is not a normative contract, not
implementation authorization for M2a, not DSH integration approval and not a conformance claim to
the FER v0.2.3.3.11 draft.

**Baseline:** `agent-federation/fer-poc` `main` at `f0a9238`; scope and acceptance baseline is
`docs/mvp-readiness-assessment.md` (revision 2, merged in #24).

**Frozen surface:** `src/mvp/` and `docs/mvp/`. The v0.1 contract (`src/contract.ts`), the v0.1
runtime, the frozen G7 branch (`docs/g7-audit-report`) and the normative contract documents are
unchanged.

## 1. Frozen identifiers

| Name | Frozen value | Source |
| --- | --- | --- |
| Experimental envelope version | `fer.mvp/0` (`MVP_VERSION`) | §4.2 |
| Experiment profile | `synthetic-public-v1` | §4.2 |
| Adapter-selection environment variable | `FER_MVP_PROVIDER` | §4.1 |
| Default adapter | `sandcovery` | §4.1 |
| Request digest | `sha256:` + lowercase hex SHA-256 of the exact request-line UTF-8 bytes, excluding one terminating LF | §4.3 |
| Per-input decoded cap | 16 KiB | §4.4 |
| Total decoded input cap | 64 KiB | §4.4 |
| Input count cap | 16 | §4.4 |
| Whole request-line cap | 256 KiB | §4.4, §4.6 |
| MVP egress mode | `deny_all` only | §4.5 |

The NDJSON transport profile (§4.6) is frozen as: one `execute` line per process, sequential
handling, one terminal frame, `stdout` protocol only, bounded `stderr`. The M1 track implements only
the single-line parser; process orchestration is deferred to M2a.

## 2. Envelope and `inputData` relationship

`MvpRequest` wraps the frozen v0.1 `ExecutionRequest`; it does not replace or extend it.

```text
MvpRequest
├─ mvpVersion: "fer.mvp/0"
├─ kind: "execute"
├─ request: ExecutionRequest        (v0.1, frozen in src/contract.ts)
├─ experiment: { profile, provider } (provider is an assertion, not a selector)
└─ inputData: MvpInputData[]        (bytes for every request.inputs[].id, and nothing else)
   └─ { id, encoding: "base64", data }
```

Rules frozen from §4.4:

- `inputData` is exactly 1:1 with `request.inputs[].id`: no missing id, no extra id, no duplicate.
- `encoding` is `base64` (standard alphabet, padding required). Non-canonical trailing bits are
  rejected by a decode/re-encode check.
- Each decoded entry must equal the declared `bytes` and hash to the declared `digest`.
- All per-input, total and count caps above are enforced on decoded bytes.
- Decoded bytes go into an in-memory `ArtifactStore` only. `FileArtifactStore` and arbitrary host
  paths are not part of the MVP.

The `inputData.id` and `experiment.provider` fields are trimmed by their runtime schemas (matching
the frozen v0.1 `ArtifactRefSchema.id` trim). This is normalization, not selection: a padded
provider assertion is compared with the trusted `adapterId` after trimming and still cannot switch
the adapter. The digest always covers the raw line bytes; trimming never changes the digest input.

The MVP adds no `requestDigest` field to the wire request. FER and DSH derive it from the exact
bytes (§4.3); object key order, whitespace, escape spelling and number spelling are part of the
input and are never canonicalized.

## 3. Identity taxonomy

| Field | Meaning | Authority | Selection power |
| --- | --- | --- | --- |
| `adapterId` | FER adapter | Trusted configuration only (`FER_MVP_PROVIDER`, default `sandcovery`) | Selects the adapter |
| `backendProvider` | Provider that ran the sandbox | Provider-reported evidence | None; never selects an adapter |
| `placement` | Backend placement hint (`slug`; `providers` rejected by the MVP profile) | Request hint, echoed | None |

`experiment.provider` is an assertion checked against `adapterId`. A mismatch fails closed with
`provider_mismatch` before lifecycle persistence, input decoding or any provider call. Request data
can only make the assertion fail; it can never switch the adapter. There is no fallback provider
and no routing: the MVP registry is one entry.

## 4. Module ownership

| Module | Owns |
| --- | --- |
| `src/mvp/version.ts` | Frozen constants and caps |
| `src/mvp/errors.ts` | Stable validation codes, `ProviderMismatchError` |
| `src/mvp/digest.ts` | Exact-byte `requestDigest` (production implementation) |
| `src/mvp/identity.ts` | Identity schema, trusted-config resolution, provider assertion |
| `src/mvp/request.ts` | `MvpRequest` runtime schema, strict single-line parser (cap, UTF-8, JSON, duplicate keys) |
| `src/mvp/input-data.ts` | Strict base64, 1:1 matching, byte/digest/cap validation, in-memory store |
| `src/mvp/termination.ts` | `TerminationResult`, provider capabilities, capability/member validation, registry, classification, lifecycle translation, v0.1 compatibility view |
| `src/mvp/response.ts` | Runtime result/error/receipt/usage/workload/artifact schemas |
| `src/mvp/predicates.ts` | Workload producer, workload/teardown predicates, partial-evidence error |
| `src/mvp/prepare.ts` | Ingress order: parse → provider assertion → input validation |

`src/mvp/index.ts` is the experimental surface. It is deliberately **not** re-exported from
`src/index.ts`, so the frozen v0.1 public surface does not change.

## 5. Explicit non-goals

- No scheduler, marketplace, worker pool, multi-provider routing or DSH runtime integration.
- No fake-provider vertical slice (M2a), no Sandcovery API call, API key, live E2E or provider
  experiment (M2b) in this track.
- No DSH repository change or DSH import; no architecture-gate closure.
- No change to G7, the normative contracts or unrelated v0.1 runtime behavior.
- No CLI, service or worker orchestration: M1 provides protocol/interface building blocks only.
- No provider attestation, isolation proof, egress-enforcement proof or DSH acceptance authority.
  A FER `PASS` remains an internal-consistency result.

## 6. Reported ambiguities and the M1 reading

These are exact conflicts or gaps in the readiness document. None blocks the M1 interface work
mechanically, but each reading below should be confirmed by the owner before M2a.

1. **`exitCode` requiredness.** §4.5 sketches `WorkloadResult.exitCode: number` (always required),
   while the §4.8 authority table says "Required when `status === 'completed'`". M1 follows §4.8:
   `exitCode` is optional in the runtime schema and required for `completed`, because a timed-out or
   cancelled command may have no exit code.
2. **`experiment.provider` literal.** §4.2 sketches `provider: 'sandcovery'`, while §4.1/§4.9 make
   it an assertion against the configured `adapterId`. M1 uses a bounded string plus a runtime
   equality check. A literal would make `FER_MVP_PROVIDER` overrides and the M2a fake provider
   impossible.
3. **Line-cap boundary.** §4.4/§4.6 say "whole request line ≤ 256 KiB" without saying whether the
   terminating LF counts. M1 applies the cap to the digest input bytes (LF excluded), so the digest
   and the cap cover the same bytes.
4. **`costSource` relationship.** §4.5/§4.8 imply but do not state the pairing with
   `providerCostMicroUsd`. M1 requires the amount for `costSource: 'provider'` and forbids it for
   `'unavailable'`.
5. **`recoverBy: 'unsupported'`.** §4.7 says it "requires neither" recovery member. M1 reads this as
   "must have neither" and rejects a provider that declares `unsupported` while implementing one,
   to keep the declaration truthful.
6. **Open error-code vocabulary.** `MvpError.code` is an arbitrary string. M1 fixes
   `provider_mismatch` (named by the document), `cleanup_unknown`/`cleanup_failed` for teardown
   errors, and the ingress codes in `src/mvp/errors.ts`.
7. **Lifecycle phase for a failed teardown.** §4.7 gives `cleanup_unknown` as the phase for an
   unknown teardown but no phase for a failed one. M1 records both unconfirmed outcomes in the
   `cleanup_unknown` phase, keeping `cleanup` distinct (`cleanup_unknown` vs `cleanup_failed`), which
   matches the existing v0.1 runner behavior. The v0.1 compatibility view throws for `unknown`
   instead of collapsing it into `failed`; callers that need the distinction use
   `terminationToLifecycle`.
8. **Provider state on a confirmed termination.** §4.7 carries `AdapterStatus` without constraining
   it. M1's runtime schema requires `state: 'completed'` for a `confirmed`/`provider-destroyed`
   result; a contradictory result is rejected rather than reported as confirmed.

## 7. M1 acceptance mapping

| §5 M1 criterion | Implementation | Tests |
| --- | --- | --- |
| Runtime schemas parse every complete example | `MvpRequestSchema`, `MvpResponseSchema`, `TerminationResultSchema`, `ProviderCapabilitiesSchema`, `ExecutionIdentitySchema`, `VerificationReportSchema` | `tests/mvp/request.spec.ts`, `tests/mvp/response.spec.ts`, `tests/mvp/termination.spec.ts` |
| Exact-byte `requestDigest`, no object canonicalization | `src/mvp/digest.ts` | `tests/mvp/digest.spec.ts` |
| D1–D8 in two independent implementations | `requestDigest` vs `tests/mvp/reference-digest.ts` (from-scratch SHA-256, no production import) | `tests/mvp/digest.spec.ts` |
| `inputData` 1:1, strict base64, byte/digest, caps | `src/mvp/input-data.ts` | `tests/mvp/input-data.spec.ts` |
| Typed `TerminationResult` producer and capability/member validation | `src/mvp/termination.ts` | `tests/mvp/termination.spec.ts` |
| Workload/teardown separation and partial evidence | `src/mvp/predicates.ts` | `tests/mvp/predicates.spec.ts` |
| `provider_mismatch` and 404 → unknown/ambiguous-404 | `src/mvp/identity.ts`, `src/mvp/termination.ts` | `tests/mvp/identity.spec.ts`, `tests/mvp/termination.spec.ts` |

## 8. D1–D8 results

Both implementations produce `sha256:<hex>`; the table shows the hex. The independent reference
implementation is `tests/mvp/reference-digest.ts`.

| Vector | Exact input | Expected hex | Production | Reference | Match |
| --- | --- | --- | --- | --- | --- |
| D1 | `{"a":1}` | `015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862` | same | same | yes |
| D2 | `{"a":1.0}` | `c29a44abc114a1d75486434c013102c9e736f526b4fd19658d9492b7b224de6d` | same | same | yes |
| D3 | `{"a":"é"}` | `b3a092a6af48807fa9482b2ee140105575daa26d5b24b3c0e60a7e2dee6683b1` | same | same | yes |
| D4 | `{"a":"\u00e9"}` | `57e512a1ff02f75e939e93d2196b8d29ad3721b70ce25a601402d26410f453a2` | same | same | yes |
| D5 | `{"a":null}` | `d091f9c83c091f79652fe8786375b3fe4ce0861a56f5bfbafedbe431877ff0e8` | same | same | yes |
| D6 | `{}` | `44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a` | same | same | yes |
| D7 | `{"a":1,"b":2}` | `43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777` | same | same | yes |
| D8 | `{"b":2,"a":1}` | `3fb75453225c732a76b7899ea2096dda1455189c89817239732182f73fe5a09f` | same | same | yes |

D1–D8 are digest-input vectors, not valid MVP requests. They cover number spelling, Unicode
literal vs escape, null, absent fields and key order. D7 vs D8 and D1 vs D2 prove that no
canonicalization happens.

## 9. Verification commands

```bash
bun run typecheck                 # tsc --noEmit
bun test tests/mvp               # 107 pass, 0 fail
bun run check                   # 156 pass, 2 skip, 0 fail
```

The two skipped tests are the opt-in Sandcovery E2E tests; `SANDCOVERY_API_KEY` is not set and no
live provider call was made in this track.

## 10. Deferred work

- **M2a:** fake-provider vertical slice, bounded runner using the typed termination producer,
  lifecycle integration, NDJSON process framing/correlation/exit codes, artifact transport checks.
- **M2b:** live disposable Sandcovery experiment under the §6 operational preconditions (owner
  decisions on key injection, spend cap and host/VM).
- **M3:** independent DSH-side validator and acceptance predicates; no FER runtime import.
- **M4:** lifecycle reconciliation guarantees, startup/exit pass, known-ID recovery or documented
  residual.
- Parser fuzzing and deeper hardening (A-P3-1), stronger DSH independence (A-P3-2), full usage
  recomputation predicates (A-P3-3), secret-scanning tests (S-P3-2), evidence file permissions
  `0700`/`0600` and ingress-before-persistence in the v0.1 runner (§6.4).

M1 stops here. M2a requires a separate review and owner acceptance.
