# FER execution-provider MVP — readiness assessment

**Status:** read-only readiness assessment, for audit. Not implementation authorization, not a
normative contract and not a DSH integration approval. It makes no conformance claim to the
FER v0.2.3.3.11 draft.

**Date:** 2026-12-22

**Baselines inspected:**

| Item | Value |
| --- | --- |
| `fer-poc` `main` | `a859e72` (clean working tree) |
| G7 PR #23 head (`docs/g7-audit-report`) | `9676032` — frozen for this workstream |
| FER v0.2.3.3.11 draft branch | `origin/docs/fer-v0.2.3.3.11` at `c10f0fe` (docs-only) |
| DSH checkout | `dsh-superagent-prototype` `main` at `0e5838b` |
| DSH #35 | open ("Security hardening: enforce host/Worker isolation and task-scoped capabilities") |
| Bun | 1.4.2 |

**Test evidence:** `bun run check` in `fer-poc` → **49 pass, 2 skip, 0 fail**. The two skipped
tests are the opt-in Sandcovery E2E tests; `SANDCOVERY_API_KEY` is not set in this environment, so
they were not run in this assessment. The last recorded live evidence in the repository is the
evidence table in `docs/audit-01.md:35-38`, which this assessment did not independently reproduce.

**Bottom line:** FER today is a real bounded-execution library with a Sandcovery adapter, a
FER-side verifier, a local ledger and a bounded reconciliation state machine. It is **not yet an
execution-provider MVP**: there is no experimental versioned envelope, no full request binding,
no provider selection, no wire/service boundary, no artifact transport, no explicit usage record,
no DSH-side harness and no independent DSH validator. The shortest safe path is a separate
experimental track that reuses the existing adapter and lifecycle code without touching the
frozen v0.1 contract, the G7 branch or DSH runtime authority.

---

## 1. Current implementation capability matrix

| Capability | State | Evidence | MVP readiness |
| --- | --- | --- | --- |
| Versioned request/receipt | **Implemented, v0.1 only** | `src/contract.ts:9` (`FER_VERSION='0.1'`), `:42-70`, `:97-119` | Reusable as the inner envelope; no experimental version namespace |
| Strict request schema | **Implemented** | `src/contract.ts:42-69`; duplicate input ID/path checks | Reusable |
| Ingress validation before provider calls | **Partial/Absent** | `src/run.ts:43-57` does not parse the request before `lifecycle.begin()` or `adapter.create()`; audit A-05 | Must be added |
| Receipt binds the full request | **Absent** | Receipt has no `requestDigest`, command, policy, limits or placement (`src/contract.ts:97-119`); binding checks only IDs (`src/verifier.ts:80-86`); audit A-01 | Must be added for independent DSH validation |
| Provider-neutral adapter interface | **Implemented** | `src/adapter.ts:52-66` (`create`, `inspect`, `exec`, `collect`, `terminate`); optional `recover` at `:74-76` | Reuse |
| Sandcovery adapter | **Implemented** | Key held by adapter (`src/providers/sandcovery.ts:123-134`); create/upload `:248-322`; recover `:329-331`; exec `:349-360`; collect `:362-372`; terminate `:374-389` | Reuse behind an experimental provider descriptor |
| Provider selection/registry | **Absent** | `runExecution(adapter, …)` takes an already-constructed adapter (`src/run.ts:43-48`); `src/index.ts:1-10` exports no registry | Must add a one-entry registry; no routing |
| Ephemeral provisioning | **Implemented via Sandcovery** | `POST /sandboxes` with idempotency key (`sandcovery.ts:263-267`); wait-running `:218-242` | Live only with a provider key |
| Command execution | **Implemented** | `POST /sandboxes/{id}/exec` (`sandcovery.ts:349-353`) | Reuse |
| Bounded artifact collection | **Implemented** | Streaming download with `maxBytes` cancellation (`sandcovery.ts:171-216`, `:362-372`) | Reuse; add transport cap |
| Artifact persistence/transport | **Absent/Partial** | `RunResult` returns in-memory `CollectedArtifact[]` (`src/run.ts:19-23`); no CLI or file transport | Must add a bounded wire representation |
| Receipt generation | **Implemented** | `src/run.ts:89-109` | Extend experimentally |
| FER verification report | **Implemented** | `src/verifier.ts:60-171`; seven named checks; explicit limitations | Reuse as FER evidence, **not** DSH acceptance |
| Usage/cost exposure | **Partial** | `ExecutionCostSchema` (`contract.ts:89-94`); Sandcovery maps provider cost (`sandcovery.ts:282`, `:382`); runner copies it (`run.ts:77`, `:106`) | No usage object, no `costSource`, no "unavailable" reason |
| Append-only ledger | **Implemented locally** | `src/ledger.ts:16-61`; JSONL, in-process serialization, idempotent by execution ID | Extend record with request digest; still not cross-process safe |
| Lifecycle reconciliation | **Implemented, bounded, known gaps** | `src/lifecycle.ts:12-16`, `:109+`, `:230-298`; `run.ts` cleanup paths | Reuse; experimental semantics must address A-02/A-03/A-04/A-08/A-09 or explicitly accept them |
| Provider-neutral lifecycle tests | **Implemented** | `src/testing/fake-adapter.ts:1-104`; `tests/lifecycle.spec.ts:25-201` (14 tests) | Reuse and extend |
| Live Sandcovery E2E | **Implemented, opt-in** | `tests/sandcovery.e2e.test.ts:13-42`; idempotency `tests/sandcovery.idempotency.e2e.test.ts:26-42` | Not run in this assessment |
| DSH-side harness | **Absent** | No FER import in DSH `src/`; only design-document references (`docs/design/issue-35-security-hardening-design.en.md:702`) | Must be added outside the DSH runtime |
| Wire boundary / service / CLI | **Absent** | `package.json:12-17` has only `typecheck`, `test`, `test:e2e`, `check`; no `bin` or `start` | Must be added |
| Independent DSH validation | **Absent** | The only verifier is FER's own `src/verifier.ts`; DSH has no FER consumer | Must be added as a separate implementation |
| Scheduler / marketplace / worker pool / multi-provider routing | **Intentionally absent** | `docs/architecture-gate.md:30-34`, `:61-66` | Keep absent |

Two additional gaps worth naming:

- `adapter.inspect()` exists in the interface and in both adapters, but `runExecution()` never
  calls it (`src/run.ts:57-66`). Provider state is inferred only from `terminate()`.
- A successful command with failed teardown throws `CleanupFailedError` and returns **no receipt
  or artifacts** (`src/run.ts:144-150`). The MVP needs a partial-evidence error envelope instead
  of losing the evidence.

---

## 2. Exact missing components for the MVP

Mapping the eight MVP steps to today's code:

| MVP step | Current support | Exact missing piece |
| --- | --- | --- |
| 1. DSH harness submits an experimental versioned request | None | `fer.mvp/0` request envelope, transport client, harness script |
| 2. FER selects configured Sandcovery provider | None | One-entry provider registry + capability descriptor + fail-closed unknown-provider error |
| 3. FER provisions an ephemeral runtime | Sandcovery adapter | Wire the adapter through the registry; keep provider key out of request/response |
| 4. Runtime executes the assigned task | `adapter.exec` | Experimental ingress validation, overall execution deadline, bounded stdio |
| 5. FER collects bounded artifacts | `adapter.collect` | Artifact transport (base64 or content-addressed run directory), MVP transport cap, path-safe manifest |
| 6. FER produces receipt and verification report | `runExecution` + `verifyExecution` | `requestDigest`, typed termination result, usage record, partial receipt on failure |
| 7. FER exposes usage/cost where available | Optional `cost` only | `usage` object with measured fields, provider cost when present, explicit `costSource: 'unavailable'` |
| 8. DSH independently validates and evaluates | None | Separate DSH-side validator with its own predicates and `ACCEPT`/`REJECT`/`INCOMPLETE` verdict |

Concretely, the missing modules are:

1. **Experimental contract** (`fer.mvp/0`), separate from `src/contract.ts`: outer envelope,
   canonical request digest, experimental receipt, usage, termination result, error envelope.
2. **Provider registry and descriptor**: exactly one configured provider; no fallback, no routing.
3. **Termination result**: `confirmed` / `unknown` / `failed`, with a basis. A DELETE 404 must not
   become `confirmed` (A-04).
4. **Ingress and deadline enforcement**: schema parse and MVP size caps before
   lifecycle/persistence/provider calls; `executionDeadlineMs` combined with caller cancellation.
5. **Wire boundary**: a local stdio NDJSON service or equivalent, with strict frame size limits
   and no network listener.
6. **Artifact transport and manifest**: bounded, digest-addressed, never written by the
   artifact's sandbox path.
7. **Usage/cost record**: measured duration/output bytes plus provider-reported cost or an
   explicit unavailable marker.
8. **DSH-side harness**: constructs synthetic/public input, submits, receives, persists evidence,
   and does not touch DSH state or credentials.
9. **Independent DSH validator**: no import of FER verifier code; recomputes digests and binding
   itself.
10. **Negative tests**: tampered request, tampered artifact, widened egress, false producer claim,
    ambiguous create, timeout, partial output, cleanup unknown/failed.

---

## 3. Proposed minimal provider interface and wire boundary

### 3.1 Experimental contract

Keep the frozen v0.1 contract untouched. Add a thin experimental envelope around it:

```ts
// src/experimental/contract.ts — new file, no edits to src/contract.ts
export const MVP_VERSION = 'fer.mvp/0' as const

export interface MvpRequest {
  mvpVersion: typeof MVP_VERSION
  request: ExecutionRequest          // existing v0.1 envelope
  experiment: {
    profile: 'synthetic-public-v1'
    provider: 'sandcovery'           // configured provider id
  }
}

export interface MvpReceipt {
  mvpVersion: typeof MVP_VERSION
  requestDigest: Digest              // canonical digest of the MvpRequest
  execution: ExecutionReceipt        // existing v0.1 receipt
  termination: TerminationResult
  usage: {
    commandDurationMs: number
    wallMs: number
    outputBytes: number
    providerCostMicroUsd?: number
    costSource: 'provider' | 'unavailable'
  }
}
```

`requestDigest` is `sha256:` over UTF-8 canonical JSON (object keys sorted, arrays in order, no
insignificant whitespace). For the MVP, `env` is forbidden at ingress, so the digest can cover the
entire envelope without a secret-redaction rule. This directly closes the A-01 gap for the
experimental path without changing the v0.1 receipt.

### 3.2 Provider interface

Reuse the existing `ExecutionAdapter`; add only a descriptor and a termination result:

```ts
export interface ProviderCapabilities {
  id: string
  recoverBy: 'idempotency-key' | 'known-id' | 'unsupported'
  termination: 'provider-status' | 'documented-synchronous-delete' | 'none'
  cost: 'provider-reported' | 'unavailable'
}

export interface ExecutionProvider extends ExecutionAdapter {
  readonly capabilities: ProviderCapabilities
}

export interface ProviderRegistry {
  /** Exactly one configured provider per run. Unknown id fails closed. */
  select(id: string): ExecutionProvider
}

export type TerminationResult =
  | { cleanup: 'confirmed'; basis: 'provider-destroyed'; providerState: AdapterStatus }
  | { cleanup: 'unknown'; basis: 'ambiguous-404' | 'no-response'; detail: string }
  | { cleanup: 'failed'; basis: 'provider-refused' | 'error'; detail: string }
```

Sandcovery's descriptor would be:

```ts
{
  id: 'sandcovery',
  recoverBy: 'idempotency-key',       // empirically measured, not attestation
  termination: 'provider-status',    // DELETE response must report destroyed
  cost: 'provider-reported',          // only when the API returns cost
}
```

This keeps the architecture gate's "Sandcovery is replaceable" invariant: the lifecycle driver
depends on `ExecutionProvider`, and the registry happens to contain one entry.

### 3.3 Wire boundary

For the MVP, use **stdio NDJSON** rather than a network listener. It avoids inventing another
unauthenticated loopback management API while DSH #35 is open.

Request line:

```json
{"mvpVersion":"fer.mvp/0","kind":"execute","request":{"ferVersion":"0.1","executionId":"exec-mvp-1","taskId":"task-mvp-1","policyVersion":"fer-mvp-0","inputs":[],"command":"...","cwd":"/tmp/fer","limits":{"ttlSeconds":300,"commandTimeoutSeconds":60,"maxOutputBytes":65536},"egress":{"mode":"deny_all"},"placement":{"slug":"e2b/2x4"},"expectedOutput":{"paths":["/tmp/fer/out.txt"]}},"experiment":{"profile":"synthetic-public-v1","provider":"sandcovery"}}
```

Result line:

```json
{"mvpVersion":"fer.mvp/0","kind":"result","requestDigest":"sha256:...","receipt":{},"report":{},"artifacts":[{"id":"output:/tmp/fer/out.txt","path":"/tmp/fer/out.txt","mediaType":"text/plain","bytes":5,"digest":"sha256:...","encoding":"base64","data":"ZG9uZQo="}]}
```

Error line:

```json
{"mvpVersion":"fer.mvp/0","kind":"error","code":"cleanup_unknown","message":"...","partial":{"receipt":null,"report":null,"artifacts":[]},"lifecycle":{"phase":"cleanup_unknown","cleanup":"cleanup_unknown"}}
```

Transport rules:

- One JSON object per line; stdout is protocol only, stderr is logs.
- Request ≤ 128 KiB; response ≤ 4 MiB; decoded artifacts ≤ 1 MiB total for the MVP. Requests with
  `maxOutputBytes > 1 MiB` are rejected at ingress.
- `inputs`: at most 16 artifacts, each ≤ 64 KiB, synthetic/public data only.
- `env` is rejected for the MVP; the Sandcovery adapter's `allowedEnv` remains empty.
- Provider selection comes from `FER_MVP_PROVIDER` (default `sandcovery`) and a one-entry config;
  the request cannot select an arbitrary provider. No routing, fallback or load balancing.
- `SANDCOVERY_API_KEY` is read only by the FER process. It is never placed in the request,
  response, lifecycle record, ledger, receipt, artifact or worker environment.
- The harness spawns FER with a scrubbed environment and refuses to run if obvious
  DSH/GitHub/Telegram credentials are present.

### 3.4 DSH independent validation

The DSH-side validator must be a separate implementation, not an import of
`@agent-federation/fer-poc`. Minimal checks:

1. Response version and schema are valid.
2. `requestDigest` recomputes from the request.
3. Receipt `executionId`/`taskId` bind to the request.
4. Every artifact digest and byte count recompute from the transported bytes.
5. Artifact metadata matches the receipt; total output ≤ request `maxOutputBytes`.
6. Receipt egress equals request egress.
7. `status`/`exitCode` are internally consistent.
8. Termination and usage records are internally consistent.
9. Every `expectedOutput.path` is present.
10. The FER report is recorded but not trusted; the DSH verdict is `ACCEPT`, `REJECT` or
    `INCOMPLETE` from the independent checks.

This preserves the required separation: FER executes and reports evidence; DSH evaluates and
accepts.

### 3.5 Explicit non-goals

No scheduler, queue, worker pool, marketplace, multi-provider routing, DSH privilege expansion or
DSH production workflow. No claim that the experimental receipt is the normative v0.2.3.3.11
contract.

---

## 4. Threat model and credential/egress boundaries

### 4.1 Assets and actors

| Asset | Why it matters |
| --- | --- |
| Sandcovery API key | Provider spend and sandbox control |
| DSH state directory, management token, connector credentials | Host authority; must never be reachable from the MVP |
| FER lifecycle/ledger files | Evidence integrity and replay input |
| Artifact bytes and receipt | What DSH evaluates |
| Provider quota and cost | Availability and spend |
| Host filesystem and process | The MVP must not create a host execution path |

| Actor | Capability assumed | In scope |
| --- | --- | --- |
| Untrusted task content / prompt-injected worker | Can influence the command or output | Yes |
| Malicious code inside the sandbox | Arbitrary code as the sandbox user | Yes |
| Local unprivileged process | Can read world-readable files, reach loopback | Yes, as a limit |
| Compromised/misbehaving Sandcovery or network | Can lie about metadata or delay deletion | Yes, as a claim-source limit |
| Operator error | Misconfiguration, leaking env, wrong provider | Yes |
| Root / compromised host | Full control | No |

### 4.2 Boundaries

| Boundary | What crosses | Control | What is not proven |
| --- | --- | --- | --- |
| DSH harness ↔ FER | Request, receipt, report, artifacts | Stdio process boundary, strict schema, size caps, no DSH credentials | FER correctness |
| FER ↔ Sandcovery API | Create/exec/collect/delete, bearer key | HTTPS, key only in FER, explicit egress policy, idempotency key | Provider honesty, isolation |
| Sandbox ↔ network | Task traffic | `deny_all` policy sent explicitly; task probe records blocked egress | Enforcement is a provider claim |
| Sandbox ↔ host | Task inputs only | No host mounts, no ambient credentials, empty env, ephemeral sandbox | Provider isolation is not attested |
| FER ↔ DSH validation | Evidence | Independent validator, no shared authority | DSH's local policy remains DSH's |

### 4.3 Credential rules

- The only credential in the MVP is the Sandcovery API key, held by the FER process.
- No DSH credentials, GitHub write token, Telegram token, SSH agent or cloud metadata credentials
  are available to the harness, FER or the worker.
- The worker gets task inputs and an empty environment. `ExecutionRequest.env` is rejected at MVP
  ingress; `SandcoveryAdapter.allowedEnv` stays empty.
- Lifecycle records persist the request (`src/lifecycle.ts:117`); forbidding `env` prevents secret
  persistence there.
- Receipts, ledger rows, logs and artifacts are scanned in tests for the provider key and known
  secret patterns.
- The harness runs with a scrubbed environment and does not read the DSH state directory.

### 4.4 Egress rules

- Every request is `deny_all` for the MVP; `allow_all` and `allowlist` are rejected by the MVP
  profile even though the v0.1 contract supports them.
- The Sandcovery adapter always sends an explicit policy (`sandcovery.ts:254-258`); it never
  relies on the provider default.
- The task includes a bounded probe (for example `curl` to a public host) and writes
  `EGRESS_BLOCKED` or `EGRESS_OPEN`; this is layer-3 evidence, not attestation.
- FER's control-plane egress is limited to the Sandcovery API (plus local stdio). No GitHub
  access.
- The verifier compares requested and reported policy (`verifier.ts:137-139`) but explicitly
  reports `fer.trust.egress-enforcement-unverified` (`:76-77`). DSH must carry the same
  limitation.

### 4.5 What the MVP does not prove

Provider isolation, egress enforcement, semantic correctness, DSH authorization, sandbox
attestation, cross-process ledger integrity or multi-tenant safety. A FER `PASS` remains an
internal-consistency result.

---

## 5. Implementation milestones with finite acceptance criteria

| Milestone | Work | Finite acceptance criteria |
| --- | --- | --- |
| **M0 — Baseline/freeze** | Record SHAs and gate status; no code | `fer-poc` main `a859e72`; PR #23 head `9676032` unchanged; DSH #35 open; no commits on G7 branch; baseline note committed on the MVP track only |
| **M1 — Experimental contract + fake provider** | `fer.mvp/0` schemas, canonical digest, termination result, usage; fake provider | `bun run check` green; tests prove request-digest mismatch, artifact tamper, egress widening, 404 → `cleanup: unknown`, absent cost → `costSource: 'unavailable'`; no network calls |
| **M2 — Sandcovery single-provider slice** | Registry, capabilities, ingress validation, deadline, artifact transport, live run | Opt-in live E2E passes with `SANDCOVERY_API_KEY`; sandbox destroyed; egress probe blocked; receipt has cost or explicit unavailable; no key in response/ledger/artifacts; one bounded execution |
| **M3 — Stdio service + DSH harness** | NDJSON server, harness, independent validator, evidence directory | Harness returns `ACCEPT` for a valid synthetic/public run; rejects five tampered cases (request, artifact, egress, digest, usage); no DSH credentials or state access; both FER and DSH verdicts recorded |
| **M4 — Failure/cancellation/reconciliation** | Timeout, abort, ambiguous create, partial output, cleanup unknown/failed | Each case has a test and an explicit state; `cleanup_confirmed` only after confirmation; bounded attempts; no task retry or scheduler; no live sandbox left where the provider confirms deletion |
| **M5 — Evidence pack/review** | Run logs, receipt, report, DSH verdict, limitations, gate mapping | Reproducible command; hashes recorded; no v0.2.3.3.11 conformance claim; architecture-gate checklist unchanged; DSH #35 not marked resolved |

Recommended order: **M0–M1 now**, **M2 only with an operator-provided key and explicit cost
acceptance**, **M3 after M1–M2**, **M4 before any "MVP complete" claim**, **M5 for review**.

---

## 6. Explicit dependencies on the architecture gate and DSH #35

### Architecture gate

`docs/architecture-gate.md:50-59` has **all checklist items unchecked**. `docs/audit-01.md:19-29`
explicitly says the gate is not ready to close for a DSH integration spike. The MVP therefore
cannot claim gate closure.

| Gate item | Current status | MVP consequence |
| --- | --- | --- |
| #3 reconciliation complete or residual accepted | **No** — A-03/A-04/A-08 remain per audit-01 | MVP must either fix the experimental termination/recovery path or explicitly accept the residual |
| Provider-neutral fake-adapter tests | **Yes** (`tests/lifecycle.spec.ts`) | Extend them; do not make Sandcovery the definition |
| Sandcovery idempotency measured | **Yes for Sandcovery**, not provider-neutral (A-09) | Keep it as empirical evidence; declare capability, fail closed otherwise |
| DSH spike owns retry/acceptance/follow-up | **Not started** | MVP proposal assigns acceptance to DSH, task retry to the caller, provider lifecycle only to FER |
| No credentials/ambient authority in worker | Design holds; negative test still needed | M2/M3 add env and secret-scan tests |
| Failure/cancel/timeout/partial/cleanup_unknown explicit | **Partial** — A-07/A-10 remain | M4 covers these experimentally |
| RFC #46 / DSH #35 status checked | **Yes**; neither ratified | Do not treat PoC or MVP as ratification |
| Gate reviewed by maintainers/auditors | **Not yet** | Review required before calling the MVP a DSH integration spike |

### DSH #35

- GitHub issue **#35 is open** ("Security hardening: enforce host/Worker isolation and
  task-scoped capabilities"), with 117 comments at the time of this assessment and recent
  updates on 2026-12-22.
- The DSH design document is marked **DRAFT, revision 2, "No implementation authorization, no
  code, no PR"** (`docs/design/issue-35-security-hardening-design.en.md:1-8`).
- DSH `main` contains security work referencing #35 (for example
  `0e5838b feat(security): confine the Main Session tool surface (#35) (#75)`), but the issue is
  not closed.
- DSH source has **no FER dependency**. The only FER references are design text (for example
  `docs/design/issue-35-security-hardening-design.en.md:702`), and DSH's current sandbox is its
  own rootless-Docker implementation (`src/app/sandbox-docker.ts:1-33`,
  `src/app/sandbox.ts:1-35`), not FER.
- Therefore the MVP harness must remain **outside the DSH runtime**: a standalone script/test
  that uses no DSH credentials, no DSH state, no management API and no Executor path. It may
  represent the DSH consumer side for acceptance logic, but it is not a DSH workflow.

---

## 7. Estimated implementation complexity and risks

### Estimate

The existing FER code is about **2.3k lines** including tests (`wc -l src tests` = 2,297). The MVP
additions are roughly:

- experimental contract + digest: ~150 lines
- provider descriptor/registry + termination result: ~200 lines
- ingress/deadline/stdio service: ~250 lines
- artifact transport: ~80 lines
- DSH harness + independent validator: ~300 lines
- tests: ~500 lines

That is **~1.3–1.6k new lines**, or **8–12 engineer-days** for one engineer familiar with the
repo, **2–3 calendar weeks** including review and live-provider debugging. Fake-provider-only
work is faster; live Sandcovery behavior is the main source of variance.

### Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Current receipt cannot bind the command/policy/placement (A-01) | **High** | `requestDigest` in the experimental receipt; DSH independently recomputes it |
| Termination conflates workload status and cleanup (A-02) and 404 is treated as confirmed (A-04) | **High** | Typed `TerminationResult`; 404 → `unknown`; only provider-reported destruction → `confirmed` |
| Recovery cannot terminate a POST-identified failed resource (A-03); idempotency is assumed (A-09) | **Medium/High** | Capability descriptor; known-ID recovery path or explicit residual acceptance; never claim recovery from absence |
| Egress enforcement is a provider claim | **High trust risk** | `deny_all`, explicit policy, probe, and carried limitations; never claim enforcement |
| Provider key leaks through env, lifecycle, logs or artifacts | **High** | Key only in FER process; empty worker env; reject request `env`; secret scans |
| Artifact handling creates a host path or executes untrusted bytes | **Medium** | Content-addressed transport, digest recompute, size caps, no host execution, no sandbox-path writes |
| A FER `PASS` is mistaken for DSH acceptance | **High** | Independent DSH validator; FER report recorded, not trusted |
| Scope creep into scheduler/multi-provider routing | **Medium** | One-entry registry; explicit non-goals; review check |
| DSH #35 or gate status is implicitly treated as resolved | **High** | MVP stays outside DSH runtime; documentation states gate/#35 unchanged |
| Live provider unavailable or behavior differs (async delete, 404, cost fields) | **Medium** | Fake-provider default; opt-in live test; capability declarations; record measurements |

**Recommendation:** proceed with **M0–M1** as a separate experimental track. Do not start a live
Sandcovery run or any DSH runtime change until M1 is green and an operator provides the key with
explicit cost acceptance. Do not close the architecture gate, do not modify the frozen G7 branch,
and do not claim v0.2.3.3.11 conformance at any milestone.

---

## Evidence index

- `fer-poc` `main` = `a859e72`; clean working tree; one worktree.
- `docs/g7-audit-report` = `9676032`; PR #23 open, base `a859e72`; 14 docs/audit files, no `src/`.
- `origin/docs/fer-v0.2.3.3.11` = `c10f0fe`; docs-only.
- `bun run check` = 49 pass, 2 skip, 0 fail.
- `SANDCOVERY_API_KEY` unset → live E2E not run.
- `src/` and `tests/` read in full; `docs/architecture-gate.md`, `docs/audit-01.md`,
  `docs/reconciliation.md`, `docs/pap-mapping.md` read.
- DSH checkout `0e5838b`; FER appears only in DSH design docs; #35 fetched and confirmed open.
