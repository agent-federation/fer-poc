# FER PoC architecture audit — 2026-12-20

**Subject:** `a373db7` (`main`, after #5 and #7)
**Status:** audit pass and findings. Not an external security review and not an approval to
integrate with DSH.
**Scope:** `src/`, `tests/`, and the architecture/lifecycle/PAP documents in this repository.
**Method:** line-by-line review against the ten invariants in
[architecture-gate.md](architecture-gate.md); targeted probes for the contract and lifecycle edge
cases listed below; current test and opt-in E2E runs.

## Verdict

The architecture direction holds. FER remains an execution lifecycle boundary, not a scheduler,
identity authority, trust authority, or a wrapper that gives Sandcovery federation-level meaning.
The bounded reconciliation design is real: attempts are claimed under a lock, the lease is
persisted before the provider call, cleanup states stay distinct, and provider-neutral tests run
against a fake adapter.

The current contract is **not yet sufficient to claim a provider-independent, independently
verifiable execution boundary**. Three findings are high severity:

1. a receipt does not bind the request's command, policy, limits or placement;
2. `terminate()` overloads an execution status with teardown confirmation;
3. `SandcoveryAdapter.recover()` cannot return a resource that POST already identified as
   `failed`, so reconciliation cannot terminate it.

The remaining findings are medium/low contract, validation and operational issues. None of them
show FER becoming a scheduler or trust root. They do mean the architecture gate is **not ready to
close for a DSH integration spike** until the findings are fixed or explicitly accepted.

## Evidence

| Check | Result |
| --- | --- |
| `bun run check` on `a373db7` | 49 passed, 2 skipped (opt-in E2E), 0 failed |
| E2B `deny_all` E2E | passed; egress probes blocked; receipt verified `PASS` |
| Sandcovery idempotency E2E | passed; identical retry returned the same sandbox id |
| Live sandboxes after E2E | none (`status != destroyed` empty) |
| Probe: request command changed, same receipt | verifier `PASS` |
| Probe: receipt provider `evil`, request placement `e2b/2x4` | verifier `PASS` |
| Probe: false `fer.claim.outputs: FAIL` | verifier `PASS` |
| Probe: `recover()` on a POST-returned `failed` sandbox | `SandcoveryError create_failed` |
| Probe: request without `egress` | `AmbiguousCreateError`, lifecycle `cleanup_unknown`, zero POSTs |

The probes were local, not committed, and used the public contract/verifier and a mocked
Sandcovery fetch. They are reproducible from the evidence in this document; the findings below
name the relevant code paths.

## Findings

Severity: **High** breaks a claimed boundary or can produce false evidence/cleanup; **Medium**
needs resolution before DSH integration; **Low** hardening or documentation.

### A-01 — High: the receipt is not bound to the request

`ExecutionReceipt` contains `executionId`, `taskId`, `inputDigests` and `outputs`, but not a
request digest, `policyVersion`, `command`, `cwd`, `limits`, `expectedOutput` or placement.
`fer.check.task-binding/1` therefore checks only the identifiers, not the operation that was
requested. A runner can produce a receipt for a different command, policy or placement and still
receive `PASS`.

Evidence:

- `src/contract.ts:97-118` — receipt fields; `policyVersion` and `command` are absent.
- `src/verifier.ts:79-84` — binding checks `ferVersion`, `executionId`, `taskId`,
  `providerExecutionId`.
- Probe: changing `request.command` while keeping the receipt and output bytes produced `PASS`.
- Probe: a receipt with `provider: "evil"` passed while the request asked for `e2b/2x4`.

This is a gap against RFC #46's requirement to bind the requested operation and execution policy,
and against the architecture gate's "FER executes and verifies" boundary. It is the main input
for the contract RFC.

Recommendation: add a canonical `requestDigest` to the receipt, computed over the complete
`ExecutionRequest` (including `policyVersion`, command, cwd, limits, expected outputs and
placement), and verify it. Optionally echo selected fields for readability; the digest is the
binding. The verifier should reject a receipt that cannot be tied to exactly one request.

### A-02 — High: `terminate()` conflates execution status with teardown confirmation

`ExecutionAdapter.terminate()` returns `AdapterStatus`, whose `state` enum describes an execution
(`completed`, `failed`, `timed_out`, `cancelled`). FER treats `state === 'completed'` as
"teardown confirmed" in `runExecution()` and in `reconcilePending()`. The contract does not
require that meaning. A provider adapter could return `completed` for a completed workload while
deletion is still asynchronous, and FER would write `cleanup_confirmed`.

Evidence:

- `src/adapter.ts:28-38` — one status type for execution and termination.
- `src/run.ts:134-141` — `termination.state !== 'completed'` is the only cleanup test.
- `src/lifecycle.ts:267-280` — same test in reconciliation.
- `src/providers/sandcovery.ts:374-384` — Sandcovery maps `destroyed` to `completed`, which is
  correct for this adapter but is not expressed in the provider-neutral contract.

Recommendation: introduce a distinct termination result, for example
`{ cleanup: 'confirmed' | 'unknown' | 'failed', providerStatus?: AdapterStatus, evidence?: ... }`.
Keep provider workload state separate. `cleanup_confirmed` must require `cleanup: 'confirmed'`,
not an overloaded `completed`.

### A-03 — High: `recover()` cannot terminate a sandbox POST already identified as failed

`recover()` calls `submitCreate()`, which returns only a running sandbox; for any other state it
waits. If the idempotent POST retry returns an existing `failed` (or `destroyed`) sandbox,
`waitRunning()` throws `create_failed`. `reconcilePending()` catches this and records
`cleanup_unknown`; it never receives the id and never calls `terminate()`. The probe confirmed
`SandcoveryError create_failed` for a POST-returned failed sandbox.

Evidence:

- `src/providers/sandcovery.ts:263-269` — `submitCreate()` waits unless the sandbox is running.
- `src/providers/sandcovery.ts:230-233` — failed/destroyed ends with `create_failed`.
- `src/lifecycle.ts:289-294` — recover error becomes `cleanup_unknown`.

A failed sandbox may already have ended, but FER has no confirmation. This contradicts the #3
claim that a recovered resource is terminated and leaves a known provider id unused.

Recommendation: for reconciliation, accept any POST response that carries a sandbox id; only
`create()` needs the running wait. A separate `recoverResource()` path, or a `requireRunning`
flag, would let reconciliation terminate `failed`, `destroyed` and other terminal resources.

### A-04 — Medium: DELETE 404 is reported as confirmed cleanup

`SandcoveryAdapter.terminate()` maps any HTTP 404 on DELETE to
`{ state: 'completed', endReason: 'already_destroyed' }`. FER then writes `cleanup_confirmed`.
A 404 means "not found", not "destroyed". It can come from eventual consistency, a wrong id, a
proxy, or a resource that never existed. The reconciliation document says a record is never
moved to `cleanup_confirmed` merely because recovery returned nothing; this is the same class of
claim.

Evidence: `src/providers/sandcovery.ts:385-387`; `docs/reconciliation.md` cleanup-state table.

Recommendation: define an explicit `already_absent` outcome. Either keep it `cleanup_unknown`
until a provider-specific documented idempotent-delete experiment justifies it, or record a
distinct confirmation basis with a limitation. Do not fold it into `destroyed` silently.

### A-05 — Medium: no ingress validation; malformed input becomes provider ambiguity

`runExecution()` accepts the typed `ExecutionRequest` and passes it to the lifecycle and adapter
without `ExecutionRequestSchema.parse()` or `safeParse()`. The verifier validates later, after a
provider call has had a chance to happen. In the probe, a missing `egress` made
`toApiEgress()` throw `TypeError`; `isAmbiguousCreate()` treats every `TypeError` as ambiguous, so
the call failed as `AmbiguousCreateError` and the lifecycle recorded `cleanup_unknown` despite
zero POSTs.

Evidence:

- `src/run.ts:42-57` — no request validation before `begin()`/`create()`.
- `src/providers/sandcovery.ts:98-107` — `TypeError` is classified as ambiguous.
- Probe result above.

Classifying all `TypeError`s as ambiguous is also too broad for a provider boundary: a
programming error before a request is sent should not create a reconciliation obligation.

Recommendation: parse the request at ingress, before `lifecycle.begin()` and any adapter call.
Separate contract errors from provider ambiguity. Treat an unclassified create error as ambiguous
by default, or require adapters to throw `AmbiguousCreateError` explicitly.

### A-06 — Medium: `fer.claim.outputs` is emitted but not verified

`runExecution()` adds a producer claim `fer.claim.outputs`, but
`fer.check.producer-claims/1` only compares `fer.claim.exit-code` and `fer.claim.egress-policy`.
A receipt with `fer.claim.outputs: FAIL` still received `PASS` in the probe. Duplicate claim ids
are also silently collapsed by a `Map`.

Evidence: `src/run.ts:79-86`; `src/verifier.ts:154-166`.

Recommendation: either verify the outputs claim against the receipt and expected paths, or stop
emitting it and document that output correctness is covered solely by the digest/bounds checks.
Reject duplicate claim ids while here.

### A-07 — Medium: `waitTimeoutMs` does not bound an individual request

`waitRunning()` checks its deadline between polling GETs, but each `this.json()` call has no
timeout of its own; it receives only the caller signal. A fetch that never settles can block past
`waitTimeoutMs` indefinitely. `runExecution()` has no independent wall-clock budget either; the
request TTL is a provider-side control, not an FER-enforced one.

Evidence: `src/providers/sandcovery.ts:218-246`; `sandcovery.ts:118-125`; `src/run.ts:42-111`.

Recommendation: combine the caller signal with a bounded per-request signal derived from the
remaining wait deadline, and add an overall execution deadline. Add a test with a fetch that
never resolves and assert the adapter rejects within the bound.

### A-08 — Medium: reconciliation loses the known provider id when teardown throws

After `recover()` returns an execution, if `terminate()` throws, the catch updates the record to
`cleanup_failed` without `providerExecutionId`. The id was known and should be retained for the
next attempt and for operators; losing it makes recovery depend on idempotency again.

Evidence: `src/lifecycle.ts:282-287` (the catch omits `providerExecutionId`), compared with the
non-completed branch at `lifecycle.ts:269-273`.

Recommendation: persist the execution id immediately after `recover()` returns, before calling
`terminate()`, and add a test where teardown throws and the record still carries the id.

### A-09 — Medium: reconciliation assumes provider idempotency without a capability declaration

`ReconciliationAdapter.recover()` is defined as "recover by its idempotency key". Sandcovery's
behavior was measured for one API, but the provider-neutral contract has no capability flag or
alternative lookup. A provider whose create is not idempotent can create a second resource during
recovery; terminating only the returned one leaves the first behind.

Evidence: `src/adapter.ts:68-76`; `docs/reconciliation.md` "Sandcovery idempotency experiment".

Recommendation: add a provider capability descriptor (for example `idempotentCreate: boolean`,
`recoverBy: 'idempotency-key' | 'lookup' | 'unsupported'`). Fail closed during reconciliation when
the capability is absent. Keep the empirical Sandcovery result as evidence, not as a universal
contract.

### A-10 — Medium: the lifecycle store replays a persisted request without validation

`JsonLifecycleStore.begin()` stores `structuredClone(request)`, including `env`, and `loadFile()`
casts each record without schema validation. A corrupted or tampered local file can cause
`reconcilePending()` to replay an arbitrary request. The store is documented as not
tamper-evident, but that does not remove the need for structural validation and a secret policy.

Evidence: `src/lifecycle.ts:79-93`, `src/lifecycle.ts:109-128`.

Recommendation: validate loaded records against the contract schema; reject invalid records
instead of replaying them; define whether `env` may be persisted, and redact or prohibit values
that are not safe to store. Document file permissions as an operational requirement.

### A-11 — Low: ledger idempotency masks conflicting records

`JsonlLedger.recordOnce()` returns the first record for an `executionId` and silently ignores a
second receipt or report with the same id. Idempotency is intended, but a conflicting record is
not detected or surfaced.

Evidence: `src/ledger.ts:34-40`.

Recommendation: compare the incoming receipt/report with the existing record and fail or mark a
conflict when they differ.

### A-12 — Low: stdout/stderr are not covered by the output bound

`maxOutputBytes` bounds collected artifacts, but `ExecResult.stdout` and `stderr` are unbounded
strings in the adapter contract. A provider that returns a large log can consume memory before
FER applies any limit.

Evidence: `src/adapter.ts:40-45`; `src/providers/sandcovery.ts:350-362`.

Recommendation: add explicit stdout/stderr caps or stream/discard beyond a limit, and carry the
truncation as evidence. At minimum document that this bound is provider-controlled.

## What holds

- FER does not schedule tasks or retry failed work; reconciliation is bounded to one attempt per
  record per pass, with an absolute deadline and a persisted lease.
- `cleanup_confirmed`, `cleanup_unknown` and `cleanup_failed` remain distinct in the lifecycle
  state machine and in the fake-adapter tests.
- The Sandcovery adapter always sends an explicit egress policy; Stage 0 and E2E runs show
  `deny_all` blocks egress. Provider claims remain claims.
- Sandbox ids survive GET, `create_failed`, `create_timeout` and polling-abort paths; a
  `destroyed` DELETE is required by the create path before cleanup is treated as confirmed.
- The verifier recomputes supplied output bytes, requires an exact output set, compares artifact
  metadata, and reports limitations instead of a single trust boolean.
- PAP remains an optional evidence envelope; a PAP `PASS` is not an execution-correctness claim.
- The provider-neutral fake adapter is the first lifecycle test target; Sandcovery is one backend.

## Accepted residual risks

These are already documented and are not new findings:

- Provider-reported egress is compared with the request, not independently attested; the Stage 0
  probe is evidence, not a continuous guarantee.
- Provider isolation is not verified.
- The lifecycle and ledger stores are local, not cross-process safe and not tamper-evident.
- Provider TTL remains a backstop, not the primary cleanup control.
- FER has no identity authority and does not integrate with DSH.

## Architecture gate status

| Checklist item | Status |
| --- | --- |
| #3 reconciliation complete or residual risk accepted | **No** — A-03, A-04, A-08 remain |
| Provider-neutral fake-adapter tests | **Yes** |
| Sandcovery idempotency measured | **Yes for Sandcovery**; not a provider-neutral capability (A-09) |
| DSH spike owns retry/acceptance decisions | Not started; no spike authorized |
| No credentials/ambient authority in worker | Design holds; still needs a negative test in the spike |
| Failure/cancellation/timeout/partial/unknown explicit | Partially — A-07 and A-10 remain |
| RFC #46 / DSH #35 status checked | Yes; neither is ratified and neither is changed by this PoC |
| Gate reviewed by maintainers/auditors | This audit is input; not an approval |

## Recommended next step

Do not start a DSH integration spike. Prepare the FER contract RFC around the gaps above:

1. request binding (A-01);
2. a termination result distinct from execution status (A-02);
3. explicit create/recover outcome types and provider capabilities (A-03, A-05, A-09);
4. cleanup-confirmation semantics, including 404/absence (A-04);
5. ingress validation and bounded transports (A-05, A-07);
6. evidence and lifecycle-store hardening (A-06, A-08, A-10).

The RFC should decide which items are contract requirements and which remain provider-specific
operational assumptions. No DSH integration is authorized by this document.