# FER execution-provider MVP — readiness assessment

**Status:** revision 2, consolidated audit disposition and #35 status correction. Documentation only. This is not
implementation authorization, not a normative contract and not a DSH integration approval. It
makes no conformance claim to the FER v0.2.3.3.11 draft.

**Supersedes:** the initial assessment at `e0af607`.

**Reviewed baseline:** `agent-federation/fer-poc#24`, reviewed HEAD `e0af607`, base `main`
`a859e72`.

**Date:** 2026-12-22

**Baselines inspected:**

| Item | Value |
| --- | --- |
| `fer-poc` `main` | `a859e72` (clean working tree) |
| G7 PR #23 head (`docs/g7-audit-report`) | `9676032` — frozen for this workstream |
| FER v0.2.3.3.11 draft branch | `origin/docs/fer-v0.2.3.3.11` at `c10f0fe` (docs-only) |
| DSH checkout | `dsh-superagent-prototype` `main` at `0e5838b` (snapshot; current `main` `ff05790`) |
| DSH #35 | open; U16-C revision 13 accepted with implementation GO granted 2026-12-22; runtime evidence AC-36/AC-43…AC-54 outstanding |
| Bun | 1.4.2 |

**Test evidence:** `bun run check` in `fer-poc` → **49 pass, 2 skip, 0 fail**. The two skipped
tests are the opt-in Sandcovery E2E tests; `SANDCOVERY_API_KEY` is not set in this environment, so
they were not run in this assessment. The last recorded live evidence in the repository is the
evidence table in `docs/audit-01.md:35-38`, which this assessment did not independently reproduce.

**Bottom line:** FER today is a bounded-execution library with a Sandcovery adapter, a FER-side
verifier, a local ledger and a bounded reconciliation state machine. It is **not** an
execution-provider MVP and **not** a DSH integration. This revision keeps that distinction and
turns the two independent reviews into one bounded implementation plan: protocol P1s are resolved
in this document; security P1s become explicit operational preconditions for a disposable
experiment; P3 hardening is deferred with rationale.

---

## 0. How to read this document

Every material statement is classified:

| Label | Meaning |
| --- | --- |
| **[Implemented]** | Exists in `src/` and is covered by a test or is directly readable from source. |
| **[Proposed]** | A design in this document. It is not code and must not be described as a control. |
| **[Operational]** | A procedure or environment precondition performed by an operator. It is not enforced by FER. |
| **[Provider-reported]** | A claim from Sandcovery or the sandbox backend. It is not attestation. |
| **[Not implemented]** | Known to be absent. |

A readiness assessment is a plan, not a claim that the plan is implemented. A conditional pass
is not implementation authorization.

---

## 1. Consolidated audit disposition register

Two independent reviews of `e0af607` were published on PR #24: Architecture & Protocol and
Security & Threat Model. This register is the working disposition baseline for this revision.

### 1.1 Blockers to defining/implementing the first vertical slice

| Finding | Severity | Disposition | Resolution in this document |
| --- | --- | --- | --- |
| A-P1-1: termination semantics are not connected to the provider interface | P1 | **ACCEPT** | §4.7 defines the typed termination producer and capability/member validation; §4.8 separates workload and teardown authority. |
| A-P1-2: input artifact bytes have no defined wire transport | P1 | **ACCEPT** | §4.4 defines inline base64 `inputData`, 1:1 validation, and reconciled per-input/total/frame caps. |
| A-P1-3: `requestDigest` canonicalization is underspecified | P1 | **ACCEPT** | §4.3 defines the digest input as the exact request-line bytes, with cross-language vectors; no object canonicalization is applied. |
| A-P1-4: workload status is conflated with teardown status | P1 | **ACCEPT** | §4.8 defines workload authority, teardown independence, cross-field predicates and partial evidence. |

These four must be resolved in the document before M1 is implementation-ready. They are resolved
here as a specification; no code has been written.

### 1.2 Preconditions for a live experiment

| Finding | Severity | Disposition | Resolution in this document |
| --- | --- | --- | --- |
| S-P1-1: same-UID trust domain between DSH, harness and FER | P1 | **ACCEPT WITH SCOPE LIMITATION** | §6.2/§6.6 require a dedicated disposable host or VM with no DSH instance, state or credentials; no isolation claim is made. Separate UID/namespaces are future alternatives, not assumed. |
| S-P1-2: Sandcovery key custody is not established | P1 | **ACCEPT WITH SCOPE LIMITATION** | §6.3 requires a dedicated low-value key and an explicit spend/quota limit; key handling is an operational precondition, not a FER guarantee. No confidentiality claim against same-UID processes. |
| S-P1-3: evidence files can be group/world-readable and ingress can persist rejected secrets | P1 | **ACCEPT** | §6.4 specifies `0700` evidence directories and `0600` lifecycle/ledger files, plus ingress validation before lifecycle persistence. These are marked **[Proposed]/[Not implemented]** until code and tests demonstrate them. |

These are preconditions for a live Sandcovery experiment, not permission to integrate FER with
DSH.

### 1.3 Resolve before the dependent milestone

| Finding | Severity | Disposition | Resolution in this document |
| --- | --- | --- | --- |
| A-P2-1: provider identity and selection have multiple meanings/owners | P2 | **ACCEPT** | §4.1 separates `adapterId`, `backendProvider` and `placementHint`; mismatch fails closed; `placement.providers` is rejected by the MVP profile. |
| A-P2-2: wire message types and examples disagree | P2 | **ACCEPT** | §4.5 defines a runtime-schema-validated discriminated union and identifies envelope vs nested receipt fields; illustrative placeholders are labeled. |
| A-P2-3: NDJSON transport semantics are incomplete | P2 | **ACCEPT, MINIMAL MVP PROFILE** | §4.6 defines one execute per process, sequential processing, correlation, exit behavior, truncated/oversize frames and bounded stderr. No general multi-request service. |
| S-P2-1: FER control-plane egress is not enforced | P2 | **ACCEPT WITH SCOPE LIMITATION** | §6.5 stops claiming enforcement. The disposable experiment requires a trusted clean host/network; pinning the base URL and ignoring proxy overrides are proposed, not implemented. |
| S-P2-2: egress probe is task-controlled; `deny_all` is provider-reported | P2 | **ACCEPT** | §6.5 classifies the probe as a producer claim, not layer-3 proof, and preserves the provider-attestation limitation. |
| S-P2-3: deadlines, bounded I/O and crash recovery are incomplete | P2 | **ACCEPT, PHASED** | §4.8/§5/M4 require an overall execution deadline, per-request timeouts, bounded stdio, mandatory lifecycle persistence and a startup/exit reconciliation pass for the live experiment. No automatic crash recovery is claimed. |
| S-P2-4: DELETE 404 can become confirmed cleanup | P2 | **ACCEPT** | Resolved once in §4.7: 404 is `unknown`/`ambiguous-404`; only provider-reported destruction is `confirmed`. No duplicate semantics. |
| S-P2-5: synthetic-data and no-DSH-state rules are policy, not enforcement | P2 | **ACCEPT WITH SCOPE LIMITATION** | §6.6 requires a dedicated disposable environment and states that input classification is an operator procedure until confinement exists. |
| S-P2-6: empty worker environment and no host mounts are provider claims | P2 | **ACCEPT** | §6.5 rewords the enforced statement to “FER forwards no request environment variables”; actual worker environment and host mounts are provider-reported/unattested. |

### 1.4 Deferred hardening

| Finding | Disposition | Rationale |
| --- | --- | --- |
| A-P3-1: streaming parser hardening, fuzzing, deeply nested/duplicate-key defenses | **DEFERRED** | The MVP parser profile is strict and bounded; fuzzing is valuable but does not block defining the first slice. |
| A-P3-2: stronger DSH validator independence beyond boundary and ownership | **DEFERRED** | §4.10 defines the boundary now (no FER runtime imports; DSH owns predicates); strengthening is a later DSH decision. |
| A-P3-3: detailed usage-field recomputation and tamper predicates | **DEFERRED** | §4.8 classifies usage fields; the full predicate set can follow once the first slice produces real values. |
| A-P3-4: minor evidence-accuracy and line-count corrections | **DEFERRED except the corrections applied in §8** | The incorrect `wc -l` command claim was corrected. Remaining cosmetic issues do not block the assessment. |
| S-P3-1: advanced content-addressed artifact storage and parser hardening | **DEFERRED** | §4.4 already uses bounded inline transport; content-addressed file storage is a later optimization. |
| S-P3-2: additional secret scanning | **DEFERRED** | No secret-scanning tests exist today; §6.3/§6.4 do not claim they do. Adding them is deferred, not rejected. |

**No disposition is blocked for this document revision.** Two operational choices remain owner
decisions before a live run:

1. The Sandcovery key injection mechanism (for example a `0400` file or an inherited file
   descriptor) and the spend/quota value.
2. Provisioning the disposable host/VM used for the experiment.

This document records both as preconditions; it does not assume either has been done.

---

## 2. Current implementation capability matrix

| Capability | State | Evidence | MVP readiness |
| --- | --- | --- | --- |
| Versioned request/receipt | **Implemented, v0.1 only** | `src/contract.ts:9` (`FER_VERSION='0.1'`), `:42-70`, `:97-119` | Reusable as the inner envelope; no experimental version namespace |
| Strict request schema | **Implemented** | `src/contract.ts:42-69`; duplicate input ID/path checks | Reusable |
| Ingress validation before provider calls | **Not implemented** | `src/run.ts:43-57` does not parse the request before `lifecycle.begin()` or `adapter.create()`; audit A-05 | Must be added before M2b |
| Receipt binds the full request | **Not implemented** | Receipt has no `requestDigest`, command, policy, limits or placement (`src/contract.ts:97-119`); binding checks only IDs (`src/verifier.ts:80-86`); audit A-01 | Must be added for independent DSH validation |
| Provider-neutral adapter interface | **Implemented** | `src/adapter.ts:52-66` (`create`, `inspect`, `exec`, `collect`, `terminate`); optional `recover` at `:74-76` | Reuse; experimental wrapper adds typed termination |
| Typed termination result | **Not implemented** | `terminate()` returns `AdapterStatus` (`src/adapter.ts:65`); `runExecution` and `reconcilePending` branch on `state === 'completed'` (`src/run.ts:134-141`, `src/lifecycle.ts:267-280`) | Must be defined and implemented in the MVP track |
| Sandcovery adapter | **Implemented** | Key held by adapter (`src/providers/sandcovery.ts:123-134`); create/upload `:248-322`; recover `:329-331`; exec `:349-360`; collect `:362-372`; terminate `:374-389` | Reuse behind an experimental provider descriptor |
| Provider selection/registry | **Not implemented** | `runExecution(adapter, …)` takes an already-constructed adapter (`src/run.ts:43-48`); `src/index.ts:1-10` exports no registry | Must add a one-entry registry; no routing |
| Ephemeral provisioning | **Implemented via Sandcovery** | `POST /sandboxes` with idempotency key (`sandcovery.ts:263-267`); wait-running `:218-242` | Live only with a provider key |
| Command execution | **Implemented** | `POST /sandboxes/{id}/exec` (`sandcovery.ts:349-353`) | Reuse |
| Bounded artifact collection | **Implemented** | Streaming download with `maxBytes` cancellation (`sandcovery.ts:171-216`, `:362-372`) | Reuse; add transport cap |
| Bounded `stdout`/`stderr` | **Not implemented** | `ExecResult` carries unbounded strings (`src/adapter.ts:40-45`); audit A-12 | Required for live experiment |
| Input artifact transport on the wire | **Not implemented** | Inputs are `ArtifactRef`s only (`src/contract.ts:17-25`); the adapter receives an `ArtifactStore` (`src/adapter.ts:8-11`) | §4.4 defines it |
| Artifact persistence/transport | **Not implemented** | `RunResult` returns in-memory `CollectedArtifact[]` (`src/run.ts:19-23`); no CLI or file transport | §4.5 defines the wire artifact |
| Receipt generation | **Implemented** | `src/run.ts:89-109` | Extend experimentally |
| FER verification report | **Implemented** | `src/verifier.ts:60-171`; seven named checks; explicit limitations | Reuse as FER evidence, **not** DSH acceptance |
| Usage/cost exposure | **Partial** | `ExecutionCostSchema` (`contract.ts:89-94`); Sandcovery maps provider cost (`sandcovery.ts:282`, `:382`); runner copies it (`run.ts:77`, `:106`) | No usage object, no `costSource`, no “unavailable” reason |
| Append-only ledger | **Implemented locally** | `src/ledger.ts:16-61`; JSONL, in-process serialization, idempotent by execution ID; default file modes, not `0600` | Extend record with request digest; still not cross-process safe |
| Lifecycle reconciliation | **Implemented, bounded, known gaps** | `src/lifecycle.ts:12-16`, `:109+`, `:230-298`; `run.ts` cleanup paths | Reuse; experimental semantics must address A-02/A-03/A-04/A-08/A-09 or explicitly accept them |
| Provider-neutral lifecycle tests | **Implemented** | `src/testing/fake-adapter.ts:1-104`; `tests/lifecycle.spec.ts:25-201` (14 tests) | Reuse and extend |
| Live Sandcovery E2E | **Implemented, opt-in** | `tests/sandcovery.e2e.test.ts:13-42`; idempotency `tests/sandcovery.idempotency.e2e.test.ts:26-42` | Not run in this assessment |
| Secret-scanning tests for receipt/ledger/logs/artifacts | **Not implemented** | No such tests in `tests/`; §6.3 does not claim them | Deferred (S-P3-2) |
| Evidence file permissions (`0600`/`0700`) | **Not implemented** | `JsonLifecycleStore` writes with default modes (`src/lifecycle.ts:101-107`); `JsonlLedger` appends with default modes (`src/ledger.ts:38-39`) | Required before a live experiment |
| FER control-plane egress restriction | **Not implemented** | No network namespace, firewall or proxy control in `src/` | Operational scope limit for the disposable experiment |
| DSH-side harness | **Not implemented** | No FER import in DSH `src/`; only design-document references (`docs/design/issue-35-security-hardening-design.en.md:702`) | Must be added outside the DSH runtime |
| Wire boundary / service / CLI | **Not implemented** | `package.json:12-17` has only `typecheck`, `test`, `test:e2e`, `check`; no `bin` or `start` | §4.6 defines the minimal profile |
| Independent DSH validation | **Not implemented** | The only verifier is FER's own `src/verifier.ts`; DSH has no FER consumer | §4.10 defines the boundary |
| Scheduler / marketplace / worker pool / multi-provider routing | **Intentionally absent** | `docs/architecture-gate.md:30-34`, `:61-66` | Keep absent |

Two additional current-implementation facts:

- `adapter.inspect()` exists in the interface and in both adapters, but `runExecution()` never
  calls it (`src/run.ts:57-66`). Provider state is inferred from `terminate()`.
- A teardown that **throws** can end in `CleanupFailedError` with no receipt or artifacts
  (`src/run.ts:144-150`). A teardown that returns a non-`completed` status does not throw: the
  runner writes `cleanup_failed` and returns a receipt whose v0.1 `status` is teardown-derived
  (`src/run.ts:66-74`, `:93`). The MVP must not preserve that ambiguity.

---

## 3. Readiness levels and verdicts

These levels are deliberately separate. A pass at one level does not imply the next.

| Level | Description | Verdict |
| --- | --- | --- |
| 1. Existing Stage 1 runtime | The current `fer-poc` library: v0.1 contract, adapter, Sandcovery implementation, verifier, ledger, bounded reconciliation. | **READY AS A LIBRARY POC.** It is not an execution-provider MVP service and not a DSH integration. |
| 2. Experimental fake-provider vertical slice | `fer.mvp/0` envelope, fake provider, harness, independent validator; no Sandcovery key and no DSH. | **READY TO SPECIFY (M1); NOT YET IMPLEMENTED.** M2a is the target. |
| 3. Live disposable Sandcovery experiment | Same slice against Sandcovery on a dedicated disposable host/VM with a low-value key and explicit spend cap. | **CONDITIONAL.** Requires every §6 precondition; not yet approved or run. |
| 4. DSH integration spike | A DSH-owned consumer of FER evidence inside a bounded DSH test. | **BLOCKED** by DSH #35 and the open architecture gate. |
| 5. Real DSH workflow | Production DSH work executed through FER. | **NOT READY.** DSH #35, task-scoped capabilities, credential isolation, host-owned audit integrity and host/Worker isolation are unresolved. |

A FER `PASS` never promotes level 3 to level 4 or level 4 to level 5.

---

## 4. MVP vertical slice: identity, protocol and interfaces

The MVP is one bounded, non-sensitive task executed through one configured Sandcovery adapter,
with FER reporting evidence and DSH evaluating it independently. It introduces no scheduler,
marketplace, worker pool or multi-provider routing.

### 4.1 Identity taxonomy

“Provider” is overloaded today. The MVP separates three concepts:

```ts
export interface ExecutionIdentity {
  /** FER adapter selected from trusted configuration (e.g. 'sandcovery'). */
  adapterId: string
  /** Provider that actually ran the sandbox, as reported by the backend (e.g. 'e2b'). */
  backendProvider: string
  /** Request hint passed to the backend; never a FER adapter selector. */
  placement: { slug?: string; providers?: string[] }
}
```

Rules:

- `adapterId` is selected solely from trusted configuration (`FER_MVP_PROVIDER`, default
  `sandcovery`). The request cannot select it.
- `experiment.provider` is an **assertion**. A mismatch with `adapterId` fails closed with
  `provider_mismatch` before lifecycle persistence or any provider call.
- `backendProvider` is provider-reported evidence, not authority. It is recorded in the receipt
  and never used to choose the FER adapter.
- `placement.slug` is a hint passed to Sandcovery.
- `placement.providers` is **rejected by the MVP profile**. It must not let request data influence
  the backend provider set in the first slice.

### 4.2 Experimental envelope

The v0.1 contract remains frozen. The MVP wraps it:

```ts
export const MVP_VERSION = 'fer.mvp/0' as const

export interface MvpInputData {
  id: string                 // must match exactly one request.inputs[].id
  encoding: 'base64'
  data: string               // standard base64 with padding
}

export interface MvpRequest {
  mvpVersion: typeof MVP_VERSION
  kind: 'execute'
  request: ExecutionRequest  // existing v0.1 envelope
  experiment: {
    profile: 'synthetic-public-v1'
    provider: 'sandcovery'   // assertion against configured adapterId
  }
  inputData: MvpInputData[]  // bytes for every request input, and nothing else
}
```

The MVP adds no `requestDigest` field to the wire request. The digest is derived by FER and DSH
from the exact request-line bytes (§4.3). This avoids a digest that could disagree with the bytes
it claims to cover.

### 4.3 `requestDigest`: exact input, no object canonicalization

**Definition:** `requestDigest = "sha256:" + lowercase_hex(SHA-256(exact UTF-8 bytes of the
`execute` line excluding the terminating LF))`.

- The digest covers the **raw request line**, not a parsed or default-applied object.
- No JSON canonicalization is applied. Object key order, whitespace, escape spelling and number
  spelling are part of the input. This is intentional: the schema's defaults (`mediaType`) and
  trims (`id`) must not create a second representation.
- The parser rejects duplicate object keys and non-JSON values; it never normalizes them. A
  rejected line has no digest.
- DSH computes the digest over the exact bytes it sends; FER computes it over the exact bytes it
  receives. A transport that re-encodes the line will produce a mismatch by design.
- DSH implements its own digest from the vectors below. It must not import a FER helper.

Cross-language vectors (UTF-8, no trailing newline):

| Vector | Exact bytes | SHA-256 |
| --- | --- | --- |
| D1 | `{"a":1}` | `015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862` |
| D2 | `{"a":1.0}` | `c29a44abc114a1d75486434c013102c9e736f526b4fd19658d9492b7b224de6d` |
| D3 | `{"a":"é"}` | `b3a092a6af48807fa9482b2ee140105575daa26d5b24b3c0e60a7e2dee6683b1` |
| D4 | `{"a":"\u00e9"}` | `57e512a1ff02f75e939e93d2196b8d29ad3721b70ce25a601402d26410f453a2` |
| D5 | `{"a":null}` | `d091f9c83c091f79652fe8786375b3fe4ce0861a56f5bfbafedbe431877ff0e8` |
| D6 | `{}` | `44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a` |
| D7 | `{"a":1,"b":2}` | `43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777` |
| D8 | `{"b":2,"a":1}` | `3fb75453225c732a76b7899ea2096dda1455189c89817239732182f73fe5a09f` |

D1–D8 are digest-input vectors, not valid MVP requests. They cover number spelling, Unicode
literal vs escape, null, absent fields and key order. A full request fixture vector is added with
the M1 schema fixtures.

### 4.4 Input artifact transport

Input bytes travel separately from the `ExecutionRequest` so that the inner request remains a
valid v0.1 `ExecutionRequest`:

- `inputData` has exactly one entry per `request.inputs[].id`, no duplicates and no extras.
- `encoding` is `base64` (standard alphabet, padding required). Each entry decodes to bytes whose
  length equals `bytes` and whose SHA-256 equals `digest`; otherwise the request fails before
  lifecycle persistence.
- FER builds an **in-memory** `ArtifactStore` from the decoded bytes. It never maps an input to an
  arbitrary host path. `FileArtifactStore` is not used by the MVP.
- Caps are per input ≤ 16 KiB decoded, total decoded input ≤ 64 KiB, at most 16 inputs, and the
  whole request line ≤ 256 KiB. These are consistent: 64 KiB decoded is at most ~88 KiB of
  base64 before the envelope.

Complete valid request example (one input, real digest and base64 of `hello\n`):

```json
{"mvpVersion":"fer.mvp/0","kind":"execute","request":{"ferVersion":"0.1","executionId":"exec-mvp-1","taskId":"task-mvp-1","policyVersion":"fer-mvp-0","inputs":[{"id":"input:hello","path":"/tmp/fer/input.txt","digest":"sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03","bytes":6,"mediaType":"text/plain"}],"command":"cat /tmp/fer/input.txt","cwd":"/tmp/fer","limits":{"ttlSeconds":300,"commandTimeoutSeconds":60,"maxOutputBytes":65536},"egress":{"mode":"deny_all"},"placement":{"slug":"e2b/2x4"},"expectedOutput":{"paths":["/tmp/fer/out.txt"]}},"experiment":{"profile":"synthetic-public-v1","provider":"sandcovery"},"inputData":[{"id":"input:hello","encoding":"base64","data":"aGVsbG8K"}]}
```

### 4.5 Wire message types

The wire is a discriminated union validated by **runtime schemas** (Zod or equivalent). TypeScript
interfaces alone are not ingress validation.

```ts
export interface MvpArtifact extends ArtifactRef {
  encoding: 'base64'
  data: string
}

export interface WorkloadResult {
  status: 'completed' | 'failed' | 'timed_out' | 'cancelled'
  exitCode: number
  startedAt?: string
  endedAt?: string
  durationMs: number
}

export interface MvpUsage {
  commandDurationMs: number   // FER-measured from exec
  wallMs: number              // FER-measured around the run
  outputBytes: number         // sum of decoded artifacts
  providerCostMicroUsd?: number // provider-reported only
  costSource: 'provider' | 'unavailable'
}

export interface MvpReceipt {
  mvpVersion: typeof MVP_VERSION
  requestDigest: Digest
  identity: ExecutionIdentity
  execution: ExecutionReceipt  // nested v0.1 receipt, compatibility only
  workload: WorkloadResult     // authoritative workload outcome
  termination: TerminationResult
  usage: MvpUsage
}

export interface MvpResult {
  mvpVersion: typeof MVP_VERSION
  kind: 'result'
  executionId: string
  requestDigest: Digest
  receipt: MvpReceipt
  report: VerificationReport
  artifacts: MvpArtifact[]
}

export interface MvpError {
  mvpVersion: typeof MVP_VERSION
  kind: 'error'
  executionId?: string
  requestDigest?: Digest
  code: string
  message: string
  partial?: {
    receipt?: MvpReceipt
    report?: VerificationReport
    artifacts?: MvpArtifact[]
  }
  lifecycle?: { phase: LifecyclePhase; cleanup: CleanupStatus }
}

export type MvpResponse = MvpResult | MvpError
```

Ownership of fields:

| Field | Belongs to | Authority |
| --- | --- | --- |
| `mvpVersion`, `kind`, `requestDigest` | MVP envelope | FER-derived, DSH-recomputed |
| `identity.adapterId` | MVP envelope | Trusted configuration |
| `identity.backendProvider` | MVP envelope | Provider-reported |
| `identity.placement` | MVP envelope | Request hint, echoed |
| `receipt.execution` | Nested v0.1 receipt | Compatibility; not authoritative where §4.8 says otherwise |
| `receipt.workload` | MVP envelope | Authoritative workload outcome |
| `receipt.termination` | MVP envelope | Teardown outcome |
| `receipt.usage` | MVP envelope | Mixed measured/claim; classified in §4.8 |
| `artifacts` | MVP envelope | Untrusted bytes plus recomputable metadata |
| `report` | FER verifier | FER evidence; never DSH acceptance |

The `profile` is a schema refinement, not prose: `egress.mode === 'deny_all'`, no `env`, no
`placement.providers`, caps from §4.4, and `experiment.provider === adapterId`.

### 4.6 NDJSON minimal profile

- Exactly **one** `execute` frame per process. The process handles it sequentially and exits after
  one terminal frame. There is no multi-request service and no pipelining.
- Every `result` and `error` frame carries `executionId` when the request parsed, and
  `requestDigest` when the digest could be computed. No anonymous error frame for a parsed
  request.
- Exit codes: `0` = a terminal frame was written (including an execution-level `error`); `2` =
  protocol/input error with no terminal frame or an explicit protocol error frame; `3` = fatal
  internal failure. The harness treats any non-zero exit as a failed run.
- A truncated final line is a protocol error, never partial JSON. Oversize frames are rejected
  before parsing; if a response cannot fit its cap, FER emits an error frame within the cap or
  exits `3`; it never truncates a frame silently.
- `stdout` is protocol only. `stderr` is bounded to 64 KiB with an explicit truncation marker and
  is never parsed as protocol.
- `SIGINT`/`SIGTERM` trigger bounded teardown with an independent timeout and, if possible, an
  error frame. `SIGKILL` cannot be handled; provider TTL remains the backstop.
- No cancellation frame is defined in the first slice. Cancellation is process signal plus the
  bounded teardown rule.

### 4.7 Provider interface and the termination producer

`TerminationResult` is produced by the experimental provider, not by the v0.1
`ExecutionAdapter.terminate()`:

```ts
export type ProviderCapabilities = {
  id: string
  termination: 'provider-status' | 'documented-synchronous-delete' | 'none'
  cost: 'provider-reported' | 'unavailable'
} & (
  | { recoverBy: 'idempotency-key' }
  | { recoverBy: 'known-id' }
  | { recoverBy: 'unsupported' }
)

export interface ExecutionProvider extends Omit<ExecutionAdapter, 'terminate'> {
  readonly capabilities: ProviderCapabilities
  /** The only producer of TerminationResult. */
  terminate(execution: AdapterExecution, signal?: AbortSignal): Promise<TerminationResult>
  /** Required when capabilities.recoverBy === 'idempotency-key'. */
  recoverByKey?(request: ExecutionRequest, store: ArtifactStore, signal?: AbortSignal): Promise<AdapterExecution | undefined>
  /** Required when capabilities.recoverBy === 'known-id'. */
  recoverById?(providerExecutionId: string, signal?: AbortSignal): Promise<AdapterExecution | undefined>
}

export type TerminationResult =
  | { cleanup: 'confirmed'; basis: 'provider-destroyed'; providerState: AdapterStatus }
  | { cleanup: 'unknown'; basis: 'ambiguous-404' | 'no-response'; detail: string }
  | { cleanup: 'failed'; basis: 'provider-refused' | 'operation-failed'; detail: string }

export interface ProviderRegistry {
  select(id: string): ExecutionProvider
}
```

Registry construction validates capabilities against members: `recoverBy: 'idempotency-key'`
requires `recoverByKey`; `known-id` requires `recoverById`; `unsupported` requires neither. A
declared capability without its member is a construction error, not a runtime surprise.

For Sandcovery, the MVP provider wrapper performs the DELETE and classifies the outcome by what
is known about the resource, not by whether the HTTP call returned an error:

| Observed outcome | Classification | Meaning |
| --- | --- | --- |
| Provider reports `destroyed` | `confirmed` / `provider-destroyed` | Destruction is confirmed. |
| HTTP 404 | `unknown` / `ambiguous-404` | Absence is ambiguous: eventual consistency, a wrong id, a proxy or a resource that never existed. |
| Timeout, connection loss, or no usable response | `unknown` / `no-response` | The outcome is unknown and must be reconciled; the resource may still exist. |
| Explicit provider refusal | `failed` / `provider-refused` | The provider definitively refused the operation. |
| Confirmed operation failure | `failed` / `operation-failed` | The provider definitively reports that deletion did not succeed. |

`no-response` covers transport errors and inconclusive provider responses (for example a 5xx)
when they do not establish the resource outcome. An HTTP error status is not by itself a
confirmed failure: 404 is ambiguous, and an inconclusive 5xx is unknown, not `failed`.

**Lifecycle translation [Proposed].** The experimental runner calls the typed `terminate()` and
writes the lifecycle record from it: `confirmed` → `cleanup_confirmed`; `unknown` →
`cleanup_unknown` with the `cleanup_unknown` phase, the reservation still charged and no temp
deletion; `failed` → `cleanup_failed`. The existing `runExecution`/`reconcilePending` still consume
`AdapterStatus` and branch on `state === 'completed'` (`src/run.ts:134-141`,
`src/lifecycle.ts:267-280`), so the experimental path uses a compatibility wrapper rather than
mutating the v0.1 adapter; that wrapper must preserve the typed result and must never turn a 404 into
`completed`. M2a asserts both the typed termination result and the persisted lifecycle
`phase`/`cleanup` values, plus the partial-evidence envelope.

The current `SandcoveryAdapter.terminate()` maps 404 to `{state: 'completed'}` (`sandcovery.ts:385-387`), so the distinction is already lost inside the v0.1 adapter. Until the experimental
wrapper exists, the M1 404 criterion **cannot pass**; it must not be simulated by string-matching
`endReason`.

### 4.8 Workload authority versus teardown authority

| Field | Authority | Producer | Consistency rule |
| --- | --- | --- | --- |
| `workload.status` | Workload | `exec` result (and `inspect` if used) | `completed` when exec returned, regardless of exit code; `timed_out`/`cancelled`/`failed` reflect the execution outcome |
| `workload.exitCode` | Workload | `exec` | Required when `status === 'completed'`; a non-zero value is not a teardown failure |
| `workload.startedAt/endedAt/durationMs` | Workload | `exec`/`inspect` | Never taken from `terminate()` |
| `termination.cleanup/basis` | Teardown | Provider `terminate()` | Independent of workload outcome; 404 is never `confirmed` |
| `receipt.execution.status` | Compatibility view | MVP runner | Must equal `workload.status` when populated; never teardown-derived |
| `receipt.execution.endedAt` | Compatibility view | Workload end | Teardown timestamps stay in `termination.providerState` |
| `usage.commandDurationMs` | Measured | `exec` | Recomputable only by FER; DSH carries a limitation |
| `usage.wallMs` | Measured | FER around the run | DSH may sanity-check against timestamps |
| `usage.outputBytes` | Measured | Sum of decoded artifacts | DSH recomputes from artifacts |
| `usage.providerCostMicroUsd` | Provider claim | Sandcovery metadata | DSH cannot recompute; `costSource` says `provider` or `unavailable` |

Cross-field predicates:

- A non-zero `workload.exitCode` with `workload.status === 'completed'` means the command ran and
  failed. It is not a successful task.
- `termination.cleanup !== 'confirmed'` means the run is not a clean success, even if the workload
  completed. The response must carry partial evidence, not discard it.
- If `termination.cleanup === 'confirmed'`, the receipt may say so; it must not imply provider
  attestation or isolation.
- If teardown fails after exec/collect, FER returns an `MvpError` with `partial.receipt`,
  `partial.report` and `partial.artifacts` populated where available. It does not throw away the
  evidence.
- DSH check 7 (“status/exitCode internally consistent”) is defined by these predicates, not by
  the v0.1 verifier's weaker lifecycle check.

### 4.9 Provider selection

- `adapterId` comes from trusted configuration. No request field, placement hint or environment
  proxy can silently override it.
- `experiment.provider` must equal `adapterId`; otherwise `provider_mismatch`, before lifecycle
  persistence.
- `placement.slug` is forwarded as a hint. `placement.providers` is rejected in the MVP profile.
- The receipt records all three identities and marks `backendProvider` as provider-reported.
- There is no fallback provider and no routing.

### 4.10 DSH independent validator boundary

DSH owns the acceptance predicate set and the `ACCEPT`/`REJECT`/`INCOMPLETE` verdict. The MVP
proposes a minimum:

1. Response version and runtime schema are valid.
2. `requestDigest` recomputes from the exact request bytes.
3. Receipt `executionId`/`taskId` bind to the request.
4. Every artifact digest and byte count recompute from the transported bytes.
5. Artifact metadata matches the receipt; total output ≤ request `maxOutputBytes`.
6. Receipt egress equals request egress.
7. Workload status/exit code satisfy §4.8.
8. Termination and usage records satisfy §4.8.
9. Every `expectedOutput.path` is present.
10. The FER report is recorded but is **not** an input to `ACCEPT`.

The DSH validator may import nothing from the FER runtime: no schema, no digest helper, no
verifier code. It implements from this document and the vector table. Stronger independence
requirements are deferred (A-P3-2); the boundary and ownership are fixed here.

---

## 5. Milestones and acceptance criteria

The sequence is the minimum. M2b is not a prerequisite for M2a. M2a is not DSH integration.

| Milestone | Work | Finite acceptance criteria | Blocks |
| --- | --- | --- | --- |
| **M0** | Freeze the experimental envelope and its boundaries | `fer.mvp/0` schema names and ownership recorded; no `src/contract.ts` change; no G7 change; identity taxonomy and non-goals fixed | Nothing further |
| **M1** | Resolve protocol/interface semantics and schemas | Runtime schemas parse every complete example; D1–D8 vectors match in two independent implementations; `inputData` 1:1 validation; `TerminationResult` producer and capability/member validation defined; workload/teardown predicates defined; `provider_mismatch` and 404→unknown tests specified | M2a |
| **M2a** | Implement and test the fake-provider vertical slice | No Sandcovery key and no DSH import; `bun run check` green; tests cover tampered request, artifact, egress, digest, usage; teardown 404→unknown with the lifecycle translation above; teardown failure yields partial evidence; one bounded execution | M2b, M3 |
| **M2b** | Live disposable Sandcovery experiment | Only after §6 preconditions: dedicated disposable host/VM with no DSH; low-value key with spend cap; `0700`/`0600` evidence; ingress before lifecycle; overall deadline; explicit acceptance of provider egress claims; sandbox destroyed or `cleanup_unknown` recorded; no key in receipt/ledger/artifacts | Level 3 readiness |
| **M3** | Independent DSH-side validation design and acceptance predicates | DSH-owned document/PR defines its predicate set and verdicts; no FER runtime import; validator rejects five tampered responses; FER report recorded but not trusted; no DSH credentials or state access | DSH integration spike (still blocked by #35) |
| **M4** | Lifecycle reconciliation and cleanup guarantees | Explicit boundedness; one attempt per record per pass; deadline and lease tests; known-ID recovery or documented residual; startup/exit reconciliation pass specified; no automatic crash recovery claimed; no scheduler | Live confidence |

M1 is not implementation-ready until the four protocol P1s are resolved as above. M2b is not
approved by this document.

---

## 6. Threat model and credential/egress boundaries

### 6.1 Assets and actors

| Asset | Why it matters |
| --- | --- |
| Sandcovery API key | Provider spend and sandbox control |
| DSH state directory, management token, connector credentials | Host authority; must not be reachable from the MVP |
| FER lifecycle/ledger files | Evidence integrity and replay input |
| Artifact bytes and receipt | What DSH evaluates |
| Provider quota and cost | Availability and spend |
| Host filesystem and process | The MVP must not create a host execution path |

| Actor | Capability assumed | In scope |
| --- | --- | --- |
| Untrusted task content / prompt-injected worker | Can influence the command or output | Yes |
| Malicious code inside the sandbox | Arbitrary code as the sandbox user | Yes |
| **Same-UID host process** (including a DSH Worker) | Can read parent `/proc/<pid>/environ`, ptrace where permitted, read DSH state and `$HOME` | **Yes, as an accepted scope limit** |
| Different-UID unprivileged process | Can read world-readable files, reach loopback | Yes, as a weaker limit |
| Compromised/misbehaving Sandcovery or network | Can lie about metadata or delay deletion | Yes, as a claim-source limit |
| Operator error | Misconfiguration, leaking env, wrong provider | Yes |
| Root / compromised host | Full control | No |

The same-UID row is the important correction: “local unprivileged process” did not describe a
process running as the same user as DSH, harness and FER.

### 6.2 Trust boundaries and operational scope

| Boundary | What crosses | Control | Classification / what is not proven |
| --- | --- | --- | --- |
| DSH harness ↔ FER | Request, receipt, report, artifacts | Stdio process boundary, strict schema, size caps | **[Proposed]** No UID/namespace isolation. Not an isolated environment. |
| FER ↔ Sandcovery API | Create/exec/collect/delete, bearer key | HTTPS, key only in FER process, explicit egress policy, idempotency key | **[Operational]** Key custody is a procedure. Provider honesty/isolation unproven. |
| Sandbox ↔ network | Task traffic | `deny_all` policy sent explicitly | **[Provider-reported]** Enforcement is not attested. |
| Sandbox ↔ host | Task inputs only | No host mounts are configured by FER | **[Provider-reported]** Provider isolation and actual mounts are unattested. |
| FER ↔ DSH validation | Evidence | Independent validator, no shared authority | **[Proposed]** DSH policy remains DSH's. |

**Same-UID scope limitation:** the disposable experiment must run on a dedicated disposable
host or VM with **no DSH instance, DSH state or DSH credentials present**. Environment scrubbing
and “does not read the DSH state directory” are behavior, not isolation. A separate UID and
mount/PID/network namespaces are documented as a future alternative control; they are not assumed
to exist. If the experiment is run on a host with DSH present, that is a different, unreviewed
scope.

### 6.3 Credential custody

- The only credential is a **dedicated low-value Sandcovery API key** with an explicit spend/quota
  limit for the experiment. The limit value is an owner decision before the live run.
- Key injection is an **[Operational]** procedure (for example a `0400` file or an inherited file
  descriptor). It is not argv, and it is not a FER security guarantee.
- The key is **not confidential from same-UID processes**. The document does not claim otherwise.
- The harness must not hold the key when it can avoid it; where it spawns FER, the key is passed
  only to the child. This is a best-effort procedure, not a boundary.
- Provider error text is redacted for known secret patterns before persistence. Redaction is
  **[Proposed]**; no test currently proves it.
- No DSH credentials, GitHub write token, Telegram token, SSH agent or cloud metadata credentials
  are available to the harness, FER or worker.
- Secret-scanning tests over receipt, ledger, lifecycle, logs and artifacts are **[Not
  implemented]** and deferred (S-P3-2). They must not be described as existing.

### 6.4 Evidence storage and ingress

- Evidence directories: **`0700`**. Lifecycle and ledger files: **`0600`**. These are
  **[Proposed]/[Not implemented]**: `JsonLifecycleStore` and `JsonlLedger` currently use default
  modes (`src/lifecycle.ts:101-107`, `src/ledger.ts:38-39`).
- Ingress validation (schema, caps, MVP profile, forbidden `env`) must happen **before**
  `lifecycle.begin()` and before any adapter call. This is **[Not implemented]**: `src/run.ts:54-57`
  currently calls `lifecycle.begin()` before the adapter rejects an environment variable.
- The lifecycle store persists the whole request (`src/lifecycle.ts:117`). Rejecting `env` at
  ingress, and again in the store as defense in depth, is required so a rejected secret is never
  written. Secret-bearing `command`, `cwd` or input paths are forbidden by the MVP data policy.
- File permissions are an operational confidentiality control, not a sandbox boundary.

### 6.5 Egress and provider claims

- **FER control-plane egress is not restricted.** There is no network namespace, firewall or
  proxy enforcement in `src/`. The statement “limited to Sandcovery” is an **[Operational]**
  scope for a trusted clean host/network, not a control. Pinning `baseUrl` and ignoring proxy
  overrides are **[Proposed]** and not implemented.
- The sandbox egress policy is always sent explicitly **[Implemented/Tested]**
  (`sandcovery.ts:254-258`; `tests/sandcovery.spec.ts`). That only proves the policy was sent.
- `deny_all` actually blocking egress is **[Provider-reported]**. The task probe is
  **[Producer-reported]**, not independent layer-3 proof: an untrusted task controls both the
  probe and the file it writes. A fixed probe in a separate sandbox or before the task would be
  stronger; it is not in the first slice.
- DNS, metadata endpoints and non-HTTP egress are not independently tested. Carry the limitation
  into the DSH verdict.
- **Worker environment:** the only enforced statement is “FER forwards no request environment
  variables” **[Implemented/Tested in the adapter]**. The worker necessarily gets a provider
  environment; that it contains no secrets is **[Assumed/Provider-controlled]**, not verified.
- **No host mounts:** **[Provider-reported/Unattested]**. FER does not configure host mounts, but
  it cannot verify the provider's actual configuration.

### 6.6 Data classification and confinement

“Synthetic/public data only” and “no DSH state access” are **[Operational]** procedures in the
first slice, not enforceable confinement. `FileArtifactStore` can read any mapped host path
(`src/store.ts:27-38`), and the harness decides which files become inputs. The MVP therefore uses
only inline `inputData` (§4.4) and runs on the dedicated disposable host. Input-root confinement,
data classification and a UID that cannot read DSH state or `$HOME` are prerequisites for a
stronger claim; they are not implemented here.

### 6.7 What the MVP does not prove

Provider isolation, egress enforcement, semantic correctness, DSH authorization, sandbox
attestation, cross-process ledger integrity, multi-tenant safety or credential confidentiality
from same-UID processes. A FER `PASS` remains an internal-consistency result.

---

## 7. Dependencies: architecture gate and DSH #35

### Architecture gate

`docs/architecture-gate.md:50-59` has **all checklist items unchecked**. `docs/audit-01.md:19-29`
explicitly says the gate is not ready to close for a DSH integration spike. The MVP cannot claim
gate closure.

| Gate item | Current status | MVP consequence |
| --- | --- | --- |
| #3 reconciliation complete or residual accepted | **No** — A-03/A-04/A-08 remain per audit-01 | MVP must fix the experimental termination/recovery path or explicitly accept the residual |
| Provider-neutral fake-adapter tests | **Yes** (`tests/lifecycle.spec.ts`) | Extend them; do not make Sandcovery the definition |
| Sandcovery idempotency measured | **Yes for Sandcovery**, not provider-neutral (A-09) | Keep it as empirical evidence; declare capability, fail closed otherwise |
| DSH spike owns retry/acceptance/follow-up | **Not started** | MVP assigns acceptance to DSH, task retry to the caller, provider lifecycle only to FER |
| No credentials/ambient authority in worker | Design holds; negative test still needed | M2b/M3 add env and secret-scan requirements; secret scans are not implemented yet |
| Failure/cancel/timeout/partial/cleanup_unknown explicit | **Partial** — A-07/A-10 remain | M4 covers these experimentally |
| RFC #46 / DSH #35 status checked | **Yes**; neither ratified | Do not treat PoC or MVP as ratification |
| Gate reviewed by maintainers/auditors | **Not yet** | Review required before calling the MVP a DSH integration spike |

### DSH #35

- GitHub issue **#35 is open** (“Security hardening: enforce host/Worker isolation and
  task-scoped capabilities”). Comment counts are point-in-time and are deliberately not used as
  evidence.
- The repository design document remains **DRAFT, revision 2, “No implementation authorization,
  no code, no PR”** (`docs/design/issue-35-security-hardening-design.en.md:1-8`). The
  authoritative U16-C implementation specification is **revision 13 in issue #35**: accepted with
  B4/B5 resolved, and an **implementation GO was granted on 2026-12-22**. Implementation is in
  progress; **AC-36 and AC-43…AC-54 runtime evidence is still unexecuted**, and Worker run,
  rollout and deployment remain unauthorized. #35 stays open.
- DSH `main` contains security work referencing #35 (for example
  `ff05790 fix(github): read notified threads past delayed notification timestamps (#76)`), but
  the issue is not closed.
- DSH source has **no FER dependency**. The only FER references are design text (for example
  `docs/design/issue-35-security-hardening-design.en.md:702`), and DSH's current sandbox is its
  own rootless-Docker implementation (`src/app/sandbox-docker.ts:1-33`,
  `src/app/sandbox.ts:1-35`), not FER.
- The MVP harness stays outside the DSH runtime: a standalone script/test with no DSH
  credentials, no DSH state, no management API and no Executor path. It may represent the DSH
  consumer side for acceptance logic, but it is not a DSH workflow.
- The existing Stage 1 FER runtime is not a DSH integration, and this assessment does not make it
  one.

---

## 8. Complexity, deferrals and risks

### Estimate

Summing the TypeScript files under `src/` and `tests/` gives **2,297 lines**. The MVP additions are
roughly:

- experimental contract, identity and digest: ~200 lines
- provider descriptor/registry, termination result and capability validation: ~250 lines
- ingress/deadline/stdio service: ~300 lines
- artifact transport and runtime schemas: ~150 lines
- DSH harness + independent validator: ~300 lines
- tests: ~500 lines

That is **~1.5–1.8k new lines**, or **9–14 engineer-days** for one engineer familiar with the
repo, **2–4 calendar weeks** including review and live-provider debugging. Fake-provider-only
work is faster; live Sandcovery behavior and the disposable-host setup are the main variance.

### Deferred hardening

| Item | Disposition | Rationale |
| --- | --- | --- |
| A-P3-1 parser fuzzing/deep nesting | **DEFERRED** | Strict bounded profile first; fuzzing does not block M1. |
| A-P3-2 stronger DSH independence | **DEFERRED** | Boundary and ownership are fixed in §4.10; DSH decides the rest. |
| A-P3-3 full usage recomputation predicates | **DEFERRED** | §4.8 classifies fields; full predicates follow real values. |
| A-P3-4 minor evidence accuracy | **DEFERRED except the line-count correction** | Corrected in this section; remaining items are cosmetic. |
| S-P3-1 advanced artifact storage/parser hardening | **DEFERRED** | Inline bounded transport is sufficient for the first slice. |
| S-P3-2 additional secret scanning | **DEFERRED** | No such tests exist today; adding them is follow-up work, not a current claim. |

Deferred does not mean rejected.

### Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Receipt cannot bind command/policy/placement (A-01) | **High** | `requestDigest` over raw request bytes; DSH independently recomputes |
| Termination conflates workload and cleanup (A-02), 404 confirms cleanup (A-04) | **High** | Typed `TerminationResult`; 404 → `unknown`; workload authority separated |
| Recovery cannot terminate a POST-identified failed resource (A-03); idempotency assumed (A-09) | **Medium/High** | Capability descriptor; known-ID path or explicit residual; never infer recovery from absence |
| Egress enforcement is a provider claim | **High trust risk** | `deny_all`, explicit policy, producer-claim probe, carried limitations |
| Same-UID exposure of key, DSH state and evidence | **High** | Dedicated disposable host with no DSH; low-value capped key; `0600`/`0700`; no isolation claim |
| Provider key leaks through env, lifecycle, logs or artifacts | **High** | Ingress before persistence; reject `env`; redaction proposed; secret scans deferred and not claimed |
| Artifact handling creates a host path or executes untrusted bytes | **Medium** | Inline base64, digest recompute, size caps, no host execution, no sandbox-path writes |
| FER `PASS` mistaken for DSH acceptance | **High** | Independent DSH validator; FER report not an input to `ACCEPT` |
| Scope creep into scheduler/multi-provider routing | **Medium** | One-entry registry; explicit non-goals; review check |
| DSH #35 or gate treated as resolved | **High** | MVP stays outside DSH runtime; §7 states both remain open |
| Live provider behavior differs (async delete, 404, cost fields) | **Medium** | Fake-provider default; opt-in live test; capability declarations; record measurements |

### Owner decisions before a live run

1. Sandcovery key injection mechanism and spend/quota value.
2. Disposable host/VM provisioning.
3. DSH adoption of the proposed validator predicates (DSH owner, at level 4).

**Recommendation:** proceed with **M0–M1** as a separate experimental track. Do not start a live
Sandcovery run or any DSH runtime change until M1 is green and the owner decisions above are
made. Do not close the architecture gate, do not modify the frozen G7 branch, and do not claim
v0.2.3.3.11 conformance at any milestone.

---

## Evidence index

- `fer-poc` `main` = `a859e72`; clean working tree; one worktree.
- `docs/g7-audit-report` = `9676032`; PR #23 open, base `a859e72`; 14 docs/audit files, no `src/`.
- `origin/docs/fer-v0.2.3.3.11` = `c10f0fe`; docs-only.
- `bun run check` = 49 pass, 2 skip, 0 fail.
- `SANDCOVERY_API_KEY` unset → live E2E not run.
- `src/` and `tests/` read in full; `docs/architecture-gate.md`, `docs/audit-01.md`,
  `docs/reconciliation.md`, `docs/pap-mapping.md` read.
- DSH checkout `0e5838b`; FER appears only in DSH design docs; #35 confirmed open.
- PR #24 reviews consolidated: Architecture & Protocol (comment 7948189588) and Security &
  Threat Model (comment 7948492283).
