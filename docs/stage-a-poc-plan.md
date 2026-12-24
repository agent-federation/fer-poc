# Stage A integration plan: DSH ↔ FER protocol PoC

**Status:** Phase 1 plan for owner review. This document authorizes no implementation, no live provider run, and no Stage B work.

**Issue:** [#56](https://github.com/agent-federation/fer-poc/issues/56), after the Stage A / Stage B scope amendment.

**Baselines inspected:** `fer-poc` `main` at `09a0bd3`; `dsh-superagent-prototype` `main` at `3728992`.

**Scope:** Stage A only. One bounded synthetic request from a DSH context to FER through the experimental
`fer.mvp/0` M2A path, raw evidence preserved, and an independent DSH-owned validator that records its own
`ACCEPT` / `REJECT` / `INCOMPLETE` decision.

## 1. What exists, and what is missing

### FER

`fer.mvp/0` M2A is implemented and usable as a bounded one-shot subprocess:

- `src/mvp/m2a/cli.ts` reads one NDJSON `execute` frame from stdin and writes at most one terminal frame to stdout;
- `FER_MVP_PROVIDER=fake` selects the deterministic `FakeExecutionProvider` — no network, no provider key, no
  credentials;
- `src/mvp/request.ts` defines `requestDigest` over the exact UTF-8 execute-line bytes, excluding the terminating
  `LF`, with no JSON canonicalization;
- `src/mvp/response.ts` keeps `workload`, `termination`, `usage`, artifacts and the FER `report` distinct;
- `MvpError.partial` preserves available receipt/report/artifact evidence when teardown is unconfirmed.

No FER runtime, v0.1 contract, v0.2 contract or verifier change is proposed.

### DSH

- `RemoteExecutionBackend` is named in `docs/design/worker-runtime-adr.md`, but no interface or implementation
  exists in this checkout. Stage A adds the minimal DSH-owned interface and the FER adapter.
- The production DSH `Ticket` is an Engine object that requires a Source, Trigger, Policy and Worker Session.
  Using it for Stage A would pull in the full authorization and worker lifecycle. Stage A therefore proposes a
  small host-owned `PocTicket` record, not a production Ticket change.
- DSH has no FER consumer and no generic FER evidence validator. The validator and decision record are new
  DSH-owned modules.
- The existing DSH Session/tool-scope pattern (`ctx.sessionController`, per-agent `ctx.tools` registration, and
  the test-only session persistence helpers) is sufficient to create two separate DSH contexts without changing
  the production superagent runtime.

## 2. Proposed integration seam and files

### FER repository

No source changes. The DSH adapter invokes the existing M2A CLI as a subprocess:

```text
FER_MVP_PROVIDER=fake
FER_MVP_LIFECYCLE=<run>/lifecycle.json
bun run src/mvp/m2a/cli.ts
```

The FER repository is not imported into DSH. The DSH adapter must not import FER schemas, helper code or
`verifyExecution`.

### DSH repository (`dsh-superagent-prototype`)

New, Stage A-only modules; none are wired into the production `src/index.ts` or `cordis.patch.yml`:

| Path | Purpose |
| --- | --- |
| `src/remote-execution/backend.ts` | Minimal `RemoteExecutionBackend` interface: one-shot, exact request bytes in, raw response bytes out, no FER types |
| `src/fer-poc/contracts.ts` | DSH-owned schemas for `PocTicket`, the `fer.mvp/0` response subset, evidence bundle and decision |
| `src/fer-poc/request.ts` | Build the exact `fer.mvp/0` request bytes from a `PocTicket`; compute SHA-256 over those bytes |
| `src/fer-poc/fer-backend.ts` | `FerRemoteExecutionBackend`: spawn the FER CLI with a sanitized environment, pass exact stdin bytes, capture raw stdout/stderr/exit code |
| `src/fer-poc/evidence.ts` | Run-directory layout, raw-file manifest and strict base64 decoding of artifacts |
| `src/fer-poc/validator.ts` | DSH-owned independent checks and `ACCEPT` / `REJECT` / `INCOMPLETE` decision; no FER imports |
| `src/fer-poc/decision.ts` | Canonical `decision.json` writer with evidence digests and validator Session attribution |
| `src/fer-poc/contexts.ts` | Two DSH Session contexts: initiator and validator, separate workspaces and tool scopes |
| `scripts/fer-poc/stage-a.ts` | Reproducible Stage A runner |
| `tests/fer-poc/*.spec.ts` | Validator tamper tests and the end-to-end run |
| `fixtures/fer-poc/` | Raw request, response, artifacts and cleanup-error fixture sufficient to reproduce the tests |
| `docs/experiments/2026-12-24-fer-stage-a-poc.md` | Short Stage A report (written after the run) |

The DSH adapter never derives its decision from a FER report. The FER report is stored as opaque evidence.

## 3. Synthetic request

One fixed Stage A request exercises the protocol; it is not a general Ticket format:

- `mvpVersion: "fer.mvp/0"`, `kind: "execute"`
- `request.ferVersion: "0.1"`
- `executionId: "fer-poc-exec-1"`, `taskId: "fer-poc-task-1"`, `policyVersion: "fer-mvp-0"`
- one input: `id "input:hello"`, `path "/sandbox/fer/input.txt"`, bytes `6`, digest
  `sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03`, `mediaType "text/plain"`
- `command: "cat /sandbox/fer/input.txt"`, `cwd: "/sandbox/fer"`
- limits: `ttlSeconds 300`, `commandTimeoutSeconds 60`, `maxOutputBytes 65536`
- `egress: { "mode": "deny_all" }`
- `placement: { "slug": "fake/2x4" }`
- `expectedOutput: { "paths": ["/sandbox/fer/out.txt"] }`
- `experiment: { "profile": "synthetic-public-v1", "provider": "fake" }`
- `inputData: [{ "id": "input:hello", "encoding": "base64", "data": "aGVsbG8K" }]`

No `env`, no `placement.providers`. The complete JSON line is generated once by DSH and sent byte-for-byte.
The digest covers the line bytes without the terminating `LF`; the evidence file includes that `LF` for NDJSON
framing.

The `PocTicket` record contains `ticketId`, `createdAt`, `executionId`, `taskId` and `requestDigest`. It binds
the host-owned Ticket record to the exact request file. It is not a production DSH `Ticket`.

The Ticket is a **trusted input, not bundle content**. The host writes it to its own store (for example
`<stateDir>/fer-poc/runs/<runId>/ticket.json`, mode `0600`) before the request is sent, and the DSH validator
receives the expected Ticket from that store through the validation tool call. A `ticket.json` inside the
evidence directory, if one exists at all, is an untrusted copy kept for review and is never the source of the
expected values.

This matters because the evidence bundle is mutable by anyone who can write the run directory: a joint
replacement of Ticket, request, response and `manifest.json` would be internally consistent. `manifest.json` is
an integrity check over the bundle, not a root of trust. Stage A keeps the root of trust minimal: the Ticket
digest and its fields are recorded host-side before execution, and the validator's decision compares the bundle
against those host-owned values.

## 4. End-to-end flow

1. The host records the `PocTicket` in its own trusted store and creates a `0700` run directory with the exact
   `request.ndjson` bytes. The Ticket is not written into the evidence directory.
2. The initiating DSH Session receives the Ticket and calls `fer_poc_submit`.
3. `FerRemoteExecutionBackend` starts the FER M2A CLI with a sanitized environment (no DSH tokens, model keys,
   SSH agent or unrelated host variables), writes exact request bytes to stdin, and captures stdout/stderr and
   the exit code. It does not parse or judge the response.
4. The host writes the raw evidence bundle:
   - `request.ndjson` — exact bytes sent;
   - `response.ndjson` — exact stdout bytes;
   - `artifacts/<id>.bin` — decoded artifact bytes;
   - `manifest.json` — SHA-256 of every raw file;
   - `stderr.log`, `exit.code`;
   - `lifecycle.json` — optional FER lifecycle file for audit only.
5. A second DSH Session is created after the execution, with a clean context and read-only access to the
   evidence directory. It receives the expected `PocTicket` from the host-owned store as a validation tool
   argument, not from a file in the bundle. It has no FER backend tool and no initiator history.
6. The validator Session calls `fer_poc_validate` / `fer_poc_record_decision`. DSH-owned code recomputes the
   bindings and hashes and writes `decision.json`.
7. The run report records the paths, FER exit code, check outcomes and decision.

## 5. Exact data the validator receives

| Data | Contents and use |
| --- | --- |
| `request.ndjson` | Exact UTF-8 execute-line bytes; validator recomputes SHA-256 over bytes excluding one trailing `LF` |
| `response.ndjson` | Exact stdout bytes; one terminal NDJSON frame; never re-serialized before checking |
| `artifacts/<id>.bin` | Raw decoded artifact bytes; validator recomputes SHA-256 and byte count |
| Expected `PocTicket` | Authoritative value supplied by the DSH host at validation time from its own store; never read from the bundle |
| `ticket.json` (optional) | Untrusted copy inside the bundle, kept for review; it cannot change the expected Ticket or the decision |
| `manifest.json` | SHA-256 of raw files; detects a changed file before deeper checks |
| `stderr.log`, `exit.code` | Process diagnostics; do not replace the protocol response |
| `lifecycle.json` | Optional audit evidence; not an input to `ACCEPT` |
| FER `report` | Present in `response.ndjson`; parsed as opaque data and never used as an `ACCEPT` input |

The response is one of:

- `MvpResult` — `mvpVersion`, `kind: "result"`, `executionId`, `requestDigest`, `receipt`, `report`,
  `artifacts[]`;
- `MvpError` — `mvpVersion`, `kind: "error"`, optional `executionId` / `requestDigest`, `code`, `message`,
  `partial?`, `lifecycle?`.

`receipt` carries `requestDigest`, `identity` (`adapterId`, `backendProvider`, `placement`), nested v0.1
`execution`, authoritative `workload` (`status`, optional `exitCode`, timestamps, `durationMs`), independent
`termination` (`cleanup`, `basis`, optional `providerState`), and `usage`.

## 6. DSH-owned validation and decision

The DSH validator must not import FER runtime, schemas or verifier code. It reimplements only the checks the
Stage A decision needs:

1. **Contract:** exactly one terminal response frame, valid UTF-8 JSON, expected `fer.mvp/0` shape; a result
   frame requires the expected fields; an error frame is preserved.
2. **Ticket binding:** `requestDigest` recomputed from `requestBytes` equals the expected host-owned
   `PocTicket.requestDigest`; the Ticket's `executionId` and `taskId` equal the request IDs. The bundle's
   `ticket.json`, if present, is ignored for this check.
3. **Response binding:** response `requestDigest`, `receipt.requestDigest`, `executionId`, receipt
   `executionId`/`taskId`, and receipt identity are bound to the request and trusted configuration.
4. **Input binding:** `inputData` decodes as strict base64; bytes and digest match `request.inputs`;
   `receipt.execution.inputDigests` matches the request.
5. **Artifact integrity:** raw artifact bytes match their declared digest and byte count; metadata matches
   `receipt.execution.outputs`; every `expectedOutput.path` is present; total output is within `maxOutputBytes`;
   `usage.outputBytes` matches the sum of artifact bytes.
6. **Egress consistency:** request egress is `deny_all` and receipt egress equals it. This is a consistency
   check, not proof of enforcement.
7. **Workload outcome:** `completed` requires `exitCode`; non-zero exit is not success; `timed_out`, `cancelled`
   and `failed` are not accepted as a clean success.
8. **Termination outcome:** `confirmed` requires `providerState.state === "completed"`; `unknown` yields
   `INCOMPLETE`, `failed` yields `REJECT`; cleanup is never reported as success without confirmation.
9. **Evidence manifest:** every raw file hash matches `manifest.json`.

Decision rule: any FAIL -> `REJECT`; no FAIL but missing / not evaluated evidence -> `INCOMPLETE`; all checks
evaluated and passed -> `ACCEPT`.

The FER `report` is recorded as opaque evidence and is never included in the decision rule.

## 7. Separating the two DSH contexts

- **Initiator Session:** own workspace, only the `fer_poc_submit` tool. It never sees the validator workspace or
  the evidence bundle's final path before submission.
- **Validator Session:** created after the run, own workspace, only read-only evidence access plus
  `fer_poc_validate` / `fer_poc_record_decision`. It has no FER backend tool, no initiator conversation, and no
  shell/network tool.
- Session/tool scopes use the existing DSH Session/ToolsService pattern; production `DshExecutor` and the
  superagent `Sessions` class are not changed.
- **Stage A limitation:** both Sessions share the same OS process and user. This is a logical Session/tool
  separation, not an OS trust boundary. The report must state that. A second DSH process/profile for the
  validator is a possible later strengthening, not Stage A.

The automated acceptance run does not require a model API key: the two Session contexts are driven
deterministically to invoke their single Stage A tool. This tests the DSH Session/tool separation and the
DSH-owned decision path; it does not demonstrate an LLM's judgment. A real-model manual run can be added
without changing the validator, but is a separate owner decision.

Stage A therefore demonstrates protocol integration, DSH-owned binding and integrity checks, and tool/context
separation between the initiating and validating Sessions. It does **not** demonstrate an autonomous second
agent, resistance to a compromised initiating process, or LLM reasoning; those would be different claims and
are not made here.

## 8. Tamper tests

`manifest.json` is updated in cases 2-4 and 7 so the tests exercise the internal bindings, not only file hashes.
The expected `PocTicket` always comes from the host-owned store, so a test that replaces the bundle's Ticket is
testing the untrusted copy, not the trusted value.

| Case | Expected |
| --- | --- |
| Control: valid request, response and artifacts | `ACCEPT` |
| Request modified (command or whitespace) | `REJECT` — `requestDigest` / binding mismatch |
| Receipt modified (`requestDigest`, `workload.status` or `termination`) | `REJECT` — response binding or consistency |
| Artifact byte modified | `REJECT` — digest / byte count |
| Artifact file missing | `INCOMPLETE` |
| `cleanup_unknown` / `cleanup_failed` error fixture with partial evidence | `INCOMPLETE` / `REJECT`, never `ACCEPT` |
| FER `report.verdict` flipped | decision unchanged; proves it is not an input |
| Raw file changed without updating `manifest.json` | `REJECT` — bundle integrity |
| Joint replacement of the bundle's `ticket.json`, request, response and `manifest.json` | `REJECT` — expected Ticket from the host store still disagrees |

## 9. Acceptance mapping

| Issue #56 criterion | Stage A treatment |
| --- | --- |
| DSH agent submits bounded synthetic Ticket | Initiator DSH Session calls `fer_poc_submit`; deterministic tool invocation |
| FER executes in a distinct sandbox and returns output/exit | **Simulated** by the FER M2A fake provider; no live sandbox |
| Structured receipt with binding, status, timestamps, exit and cleanup | `fer.mvp/0` result with `requestDigest`, `workload`, `termination`, artifacts |
| DSH validates structure and binding independently | DSH-owned validator; no FER imports |
| Second agent records accept/reject/insufficient decision | Second DSH Session records deterministic DSH-owned decision |
| Timeout and cleanup visible; unknown/failed not success | Protocol fields plus fixture tests for cleanup error paths |
| Deliberate network-egress/isolation test | **Stage B only**, not part of Stage A |
| Reproducible run and evidence | `scripts/fer-poc/stage-a.ts`, raw bundle, `manifest.json`, `decision.json` |
| Short PoC report | `docs/experiments/2026-12-24-fer-stage-a-poc.md` after the run |

## 10. Decisions required before Phase 2

No hard blocker exists for Stage A. Three scope decisions need owner confirmation:

1. **`PocTicket` instead of a production DSH Ticket.** Production Ticket creation requires Source/Trigger/Policy
   and a Worker Session; Stage A proposes a host-owned record with the same bounded-request role.
2. **Deterministic DSH Session contexts instead of a real LLM agent.** The automated run invokes one tool per
   Session and makes no claim about model judgment. Confirm this is acceptable for Stage A, or require a
   separate real-model run.
3. **FER fake provider for Stage A.** It simulates workload execution and returns protocol-shaped evidence; it
   does not execute the command in a sandbox and provides no network/isolation evidence. A live E2B fixed-command
   run is protocol-only evidence and is not required by Stage A.

If any of these is rejected, the scope changes (production Ticket, model-driven sessions, or a live provider
run) and needs separate approval. No Stage B, E2B/Sandcovery `deny_all` claim, production deployment, scheduler,
queue, or DSH C-3 closure is included.

## 11. Residual limitations of a successful Stage A

- The workload is simulated by the FER fake provider; no real command execution is demonstrated.
- Provider isolation, egress enforcement, attestation and cleanup reality remain unproven.
- The two DSH Sessions share one OS process/user; this is not an isolation boundary.
- FER can fabricate consistent evidence; Stage A tests protocol, binding and consistency, not a malicious FER.
- The validator's decision is deterministic; no LLM judgment or prompt-injection resistance is claimed.
- There is no signature, key distribution or third-party witness in Stage A.
- Stage A does not close issue #56's Stage B or production-readiness questions.
