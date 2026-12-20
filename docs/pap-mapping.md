# FER evidence → PAP v0.1

PAP is the federation's portable assurance envelope. FER is the execution contract. They are
related, but they are not the same layer.

## Mapping

| FER | PAP v0.1 |
| --- | --- |
| `ExecutionRequest` | an input artifact (e.g. `inputs/execution-request.json`) |
| `ExecutionReceipt` | an artifact (e.g. `artifacts/receipt.json`) |
| stdout / stderr / output files | artifacts |
| input bytes | inputs |
| producer claims in the receipt | PAP producer report claims, or opaque receipt content |
| FER verifier report | a separate FER verification record, not a PAP check result |

PAP `PASS` means the package bytes, declared artifacts/inputs and the checks it knows about are
consistent. It does not evaluate FER task binding, egress policy, exit-code correctness, provider
trust, or isolation.

## Digest domains

FER artifact digests are plain SHA-256. PAP uses domain-separated hashes:

- artifact: `H("pap.artifact.v1", bytes)`
- input: `H("pap.input.file.v1", frameRecord("input", [path, normalizedBytes]))`
- claim: `H("pap.claims.v1", bytes)`
- package identity: computed by the verifier from the manifest, never declared by the producer.

A PAP exporter must re-hash the same bytes under the PAP domains; it must not reuse FER digests as
PAP digests.

## Spike A result (2026-12-20)

A real E2B Stage 0 execution (`egress: deny_all`, all egress probes blocked) was packaged as PAP
v0.1 and checked with `@agent-federation/pap-verifier@0.1.0`:

| Case | Verdict | Exit |
| --- | --- | --- |
| Minimal package, `pap.check.digest-integrity/1` | `PASS` | 0 |
| Tampered receipt artifact | `FAIL` | 1 |
| Added required `pap.check.fer-execution/1` | `UNSUPPORTED` | 4 |

The PASS report still carried `pap.trust.policy-absent`; `semanticTruth` and
`legalEnforceability` were `NOT_EVALUATED`. An unknown required FER check made
`coverage.full: false`, which is the honest result.

## Decision

- Keep `ExecutionReceipt` as the FER runtime contract.
- Add PAP export as an optional adapter, not a runtime dependency.
- Keep FER checks (`fer.check.*`) in the FER verifier until PAP exposes a supported custom-check
  or extension mechanism.
- Never present a PAP `PASS` as “the execution was correct”.