# M2a implementation report — fake-provider vertical slice

**Status:** experimental M2a implementation. It is not a normative contract, not a DSH
integration, not M2b and not a conformance claim to the FER v0.2.3.3.11 draft.

**Scope:** one bounded execution path for `fer.mvp/0` using a deterministic fake
`ExecutionProvider`:

`NDJSON input → strict ingress → trusted adapter selection → bounded execution → artifact
collection → typed termination → lifecycle persistence → NDJSON terminal response`

## 1. Baseline and commits

| Item | Value |
| --- | --- |
| Repository | `agent-federation/fer-poc` |
| Baseline `main` (original M2a task) | `47164fe8308ac5e41ef5e0f9a6b5dc9d1d60658e` (`feat(mvp): M0–M1 experimental protocol foundation (#25)`) |
| Rebased onto | `22092dad987330f541edb75273ebd28a290fe395` (`docs(mvp): add M2a acceptance harness and manifest (#26)`) |
| Implementation commits (post-rebase) | `0928780` initial slice; `b632b48` stage deadlines + persistence failures; `dffad92` acceptance gate + path validation |
| Report commits (post-rebase) | `6a7d7eb`, `7ea310b`, and the docs-only commit following `dffad92` |
| Branch | `feat/m2a-fake-provider-slice` |

The branch is rebased onto `22092da` so it contains the merged #26 acceptance contract
(`docs/mvp/m2a-acceptance-harness.md`, `docs/mvp/m2a-acceptance.manifest.json`). The original slice
at `47164fe` added 13 files and 1 831 lines without modifying an existing file; the acceptance
follow-up fills the manifest and adds `scripts/mvp/` and the per-row acceptance spec.

## 2. Architecture and execution flow

```text
CLI (src/mvp/m2a/cli.ts)
  ├─ readExecuteFrame          bounded stdin, ≤ 256 KiB line + LF, reject before parsing
  ├─ install SIGINT/SIGTERM    abort the execution signal only
  └─ runM2a (src/mvp/m2a/runner.ts)
       ├─ prepareMvpRequest    parse → experiment.provider assertion → inputData validation
       │                       (nothing is persisted and no provider is called before this)
       ├─ registry.select      adapterId from trusted config only (FER_MVP_PROVIDER)
       ├─ lifecycle.begin      v0.1 JsonLifecycleStore, after ingress
       ├─ provider.create      bounded execution signal
       ├─ egress check         execution.egress must equal request.egress
       ├─ provider.exec        bounded execution signal; workload result produced here
       ├─ provider.collect     output cap, recomputed bytes/digest, declared paths only
       ├─ provider.terminate   typed TerminationResult under an independent deadline
       ├─ lifecycle.update     confirmed / unknown / failed, phase kept distinct
       └─ response             MvpReceipt + nested v0.1 receipt + FER report
                               → MvpResult, or MvpError with partial evidence
  └─ one terminal frame to stdout, exit code per §4.6
```

**Authority separation.** `workload` is produced only by execution (`produceWorkloadResult`).
`termination` is produced only by the provider's typed `terminate()`. The nested v0.1
`receipt.execution.status` is a compatibility view of the workload, never of teardown. The runner
never calls the lossy `terminationToAdapterStatus` view.

**Teardown.** `terminateBounded` converts a throw, an abort, a deadline expiry or an invalid
result into `unknown`/`no-response`; only an explicit typed result can be `confirmed` or `failed`.
A 404 returned by the provider is `unknown`/`ambiguous-404`. `terminationToLifecycle` maps
`unknown → cleanup_unknown` and `failed → cleanup_failed`, both in the `cleanup_unknown` phase.
An unconfirmed teardown returns `MvpError` with `partial.receipt`, `partial.report`,
`partial.artifacts` and `lifecycle` wherever the evidence exists.

**Fake provider.** `FakeExecutionProvider` implements the M1 `ExecutionProvider` interface,
declares `termination: 'provider-status'`, `cost` consistent with its scenario and
`recoverBy: 'unsupported'` (it implements no recovery member). It makes no network calls. Its
scenarios cover successful execution, non-zero exit, timeout (block until abort), teardown success,
ambiguous 404, no usable response, explicit teardown failure, tampered artifact metadata/bytes and
output-cap overflow.

**Bounds.**

| Bound | Value |
| --- | --- |
| Request line | 256 KiB frozen M0 cap, checked before parsing |
| Input data | 16 KiB per input, 64 KiB total, 16 inputs (M1) |
| Command execution | `request.limits.commandTimeoutSeconds`, optionally lowered (never raised) by `maxExecutionMs` |
| Teardown | Independent 30 s default (`teardownTimeoutMs`), enforced by both an abort signal and a hard deadline |
| Output | `request.limits.maxOutputBytes`, enforced after collection |
| Response frame | `ceil(maxOutputBytes × 4/3) + 128 KiB`; oversize responses become an error frame, never a sliced frame |
| Diagnostic stderr | 64 KiB with one explicit truncation marker |
| Protocol stdout | One frame only; no diagnostics |

**Sandbox paths.** The frozen `AbsolutePathSchema` only requires a leading `/`. M2a validates
`expectedOutput.paths` at ingress and every collected artifact path again before transport:
absolute, normalized, no `.`/`..` segments, no NUL, no trailing slash (`src/mvp/m2a/paths.ts`). A
traversal path is rejected before lifecycle persistence; a provider-returned traversal path is an
execution-level error that still reaches independent teardown.

**Acceptance gate.** `scripts/mvp/acceptance.ts` executes every row of the #26 manifest with a
scrubbed environment, a per-row timeout, raw logs, per-row JSON and `summary.json`;
`scripts/mvp/scope-check.ts` enforces the M2A-08 path, `src/contract.ts` and forbidden-reference
invariants. The recorded run is in §4.

## 3. Files changed

| File | Purpose |
| --- | --- |
| `src/mvp/m2a/limits.ts` | Process-level bounds and the derived response-frame cap |
| `src/mvp/m2a/errors.ts` | `M2aError` codes and the bounded wire-error builder |
| `src/mvp/m2a/clock.ts` | Wall and monotonic clock interface (injectable for determinism) |
| `src/mvp/m2a/transport.ts` | Bounded stdin reader, frame encoder, `BoundedStderr`, exit codes |
| `src/mvp/m2a/artifacts.ts` | Base64 transport with recomputed byte count/SHA-256, decode check, receipt ref |
| `src/mvp/m2a/paths.ts` | Sandbox-path validation: absolute, normalized, no `.`/`..`, NUL or trailing slash |
| `src/mvp/m2a/fake-provider.ts` | Deterministic fake `ExecutionProvider` and scenarios (including non-cooperative stages) |
| `src/mvp/m2a/runner.ts` | Bounded runner, stage deadlines, lifecycle persistence tracking, typed termination, path validation, response assembly |
| `src/mvp/m2a/cli.ts` | Process entry point: bounded stdin, signal handling, one frame, exit code |
| `src/mvp/m2a/index.ts` | M2a surface (not re-exported from `src/mvp/index.ts` or `src/index.ts`) |
| `scripts/mvp/acceptance.ts` | Manifest-driven acceptance harness: scrubbed env, timeouts, predicates, cleanup, logs and `summary.json` |
| `scripts/mvp/scope-check.ts` | M2A-08 path, `src/contract.ts`, G7 and forbidden-reference check |
| `docs/mvp/m2a-acceptance.manifest.json` | #26 manifest with every row's command, predicates and cleanup filled |
| `tests/mvp/m2a-fixtures.ts` | Deterministic request/clock/temp-lifecycle fixtures |
| `tests/mvp/m2a-runner.spec.ts` | Runner and fake-provider boundary tests (33) |
| `tests/mvp/m2a-transport.spec.ts` | NDJSON, stderr, frame-encoding tests (9) |
| `tests/mvp/m2a-cli.spec.ts` | Real process tests for one frame, exit 2 and no persistence (3) |
| `tests/mvp/m2a-acceptance.spec.ts` | One executable test per M2A-01…M2A-09 manifest row (9) |

## 4. Test commands and actual results

Run on Bun 1.4.2 on the post-rebase branch:

```text
$ bun run typecheck
$ tsc --noEmit
(exit 0)

$ bun test tests/mvp
161 pass, 0 fail, 578 expect() calls
Ran 161 tests across 11 files.

$ bun run check
210 pass, 2 skip, 0 fail, 708 expect() calls
Ran 212 tests across 19 files.

$ bun scripts/mvp/acceptance.ts --manifest docs/mvp/m2a-acceptance.manifest.json \
    --run-id m2a-final --evidence-dir tmp/m2a-evidence/m2a-final
M2A-01 PASS   M2A-02 PASS   M2A-03 PASS   M2A-04 PASS   M2A-05 PASS
M2A-06 PASS   M2A-07 PASS   M2A-08 PASS   M2A-09 PASS
Verdict: PASS (9 pass, 0 fail, 0 blocked)
```

The acceptance run records `manifestDigest`
`sha256:106f4f16743026971174adaff880ece4a74c9a0ccc61bb5465d242a441c1ea70`, Bun 1.4.2, uname
`6.12.116+deb13-cloud-amd64`, a scrubbed environment and `SANDCOVERY_API_KEY` absent. Evidence is
written under the git-ignored `tmp/m2a-evidence/m2a-final/` and attached to PR #27 as the summary;
it is not committed.

The two skips are the opt-in Sandcovery E2E tests (`tests/sandcovery.e2e.test.ts`,
`tests/sandcovery.idempotency.e2e.test.ts`): `SANDCOVERY_API_KEY` is not set, so no live provider
call was made. They are unrelated to M2a and were already skips at the baseline.

## 5. Acceptance criteria mapping

| §6 criterion | Evidence |
| --- | --- |
| One bounded fake-provider execution succeeds end-to-end | `M2a runner: bounded execution > one bounded fake-provider execution succeeds end to end`; `M2a CLI process > writes one result frame to stdout and persists confirmed lifecycle` |
| Runner uses the frozen `fer.mvp/0` M1 schemas and interfaces | Runner consumes `prepareMvpRequest`, `MvpReceiptSchema`, `MvpResponseSchema`, `TerminationResultSchema`, `verifyExecution` and `JsonLifecycleStore` unchanged; happy-path test decodes the result through `MvpResult`; all M1 tests remain green |
| Ingress rejection before lifecycle persistence and provider invocation | `M2a runner: ingress before persistence and provider calls >` all three tests (tampered input data, inconsistent ids, provider mismatch) assert `lifecycle.list() === []` and `provider.calls.create === 0` |
| Workload and teardown outcomes remain independent | `M2a runner: workload authority is independent of teardown > a non-zero exit with a completed workload is not a teardown failure`; `> a timed-out command keeps its timed_out workload with confirmed teardown`; `M2a runner: teardown outcomes > a 404 teardown is cleanup_unknown with the cleanup_unknown phase` |
| 404 maps to unknown cleanup, never confirmed | `a 404 teardown is cleanup_unknown with the cleanup_unknown phase` (response `cleanup_unknown`, persisted phase/cleanup, pending record, live resource) |
| Failed teardown preserves available partial evidence | `a failed teardown is cleanup_failed / cleanup_unknown and keeps partial evidence` (`partial.receipt`, `partial.report`, `partial.artifacts`, `checkPartialEvidence` PASS) |
| Artifact transport and digest/byte checks work end-to-end | Happy path (`decodeArtifact`, receipt outputs = response artifact refs, `usage.outputBytes`); `a tampered artifact (tamper-digest/tamper-bytes/tamper-data) is detected and never transported`; `the output cap is enforced without emitting oversized artifacts` |
| Required adversarial tests pass | Matrix in §6 below |
| NDJSON framing and exit semantics follow §4.6 | `bounded NDJSON input` and `one terminal frame per process` tests; `an oversize response becomes an error frame, never a truncated protocol frame`; `a lifecycle persistence failure is a fatal internal failure` |
| `bun run typecheck` passes | §4, exit 0 |
| `bun test tests/mvp` passes | §4, 161 pass / 0 fail |
| `bun run check` passes, skips explained | §4, 210 pass / 2 skip / 0 fail; skips are the opt-in Sandcovery E2E tests without a key |
| M2A acceptance manifest is executable | §4 and §7.3: the `m2a-final` harness run reports `M2A-01…M2A-09` all PASS |
| No live provider calls, credentials, DSH dependencies or normative changes | §8 |

## 6. Required adversarial case matrix

| §3 case | Tests |
| --- | --- |
| 1. Tampered request | `tampered input data is rejected before lifecycle persistence and provider invocation`; `inconsistent inputData ids are rejected before persistence`; `a truncated JSON frame is a protocol error, never partial JSON` |
| 2. Tampered artifact | `a tampered artifact (tamper-digest) is detected and never transported`; `(tamper-bytes)`; `(tamper-data)` |
| 3. Tampered egress | `a provider that widens the egress policy is rejected before exec` (asserts `exec`/`collect` were not called) |
| 4. Tampered digest | `the digest covers the raw line bytes, not a re-serialization` (independent reference SHA-256, two byte-distinct lines); input digest mismatch in `tampered input data ...` |
| 5. Tampered usage | `inconsistent recomputable usage values in a real response are detected` (`commandDurationMs > wallMs`, `outputBytes` mismatch) |
| 6. 404 teardown | `a 404 teardown is cleanup_unknown with the cleanup_unknown phase` |
| 7. Failed teardown | `a failed teardown is cleanup_failed / cleanup_unknown and keeps partial evidence` |
| 8. Workload/teardown independence | `a non-zero exit with a completed workload is not a teardown failure`; `a 404 ...` (`isCleanSuccess === false`); `a timed-out command ...` |
| 9. Provider assertion | `a mismatched experiment.provider fails closed before persistence and invocation` |
| 10. NDJSON framing | `accepts exactly the frozen request-line cap plus its LF`; `rejects an oversize input before parsing, across chunk boundaries`; `a valid request with a terminating LF emits exactly one frame`; `two execute lines in one process are rejected`; `an oversize input frame is rejected without hanging or parsing` |
| 11. Exit codes | Protocol (2): `an empty input is a protocol error`, `a truncated JSON frame ...`, CLI `a protocol error frame exits 2 and persists nothing`. Execution-level error (0 with terminal frame): teardown 404/failed tests. Fatal (3): `a lifecycle persistence failure is a fatal internal failure`, `an oversize response ...` |
| 12. Resource bounds | `the output cap is enforced without emitting oversized artifacts`; `caps diagnostics and writes the truncation marker exactly once`; `an oversize response becomes an error frame, never a truncated protocol frame` |

## 7. Review follow-ups (PR #27)

Two independent reviews requested changes. Every blocking finding from both is addressed below.

### 7.1 Runner-side stage deadlines (review `6460058608`)

**Root cause.** The execution timer only aborted an `AbortSignal`, while `provider.create`, `provider.exec`
and `provider.collect` were awaited directly. A provider that ignores cancellation could block the
runner indefinitely.

**Fix** (`src/mvp/m2a/runner.ts`: `remainingExecutionMs`, `stageDeadline`). Each stage is raced
against the runner's remaining execution budget with a timer-backed `Promise.race`. The abort
signal is still passed to the provider, but it is no longer the enforcement mechanism: on expiry
the signal is also aborted and a stage-specific error is produced.

| Stage | On deadline expiry |
| --- | --- |
| `create` | `create_ambiguous`; a resource may exist even though no handle returned |
| `exec` | `execution_timed_out`; workload becomes `timed_out` |
| `collect` | `output_collection_timed_out`; workload stays `completed` |

Collection also retries transient provider failures a bounded number of times (never re-running the
workload). If every attempt fails while the workload is `completed`, the error code is
`output_collection_failed` instead of the generic `execution_failed`, and `partial.reconcile`
states whether a collect-only reconcile is available (`supported: false` in the current M2b path).

`exec` and `collect` still fall through to the independent `terminateBounded`, whose hard
deadline is unchanged. Workload and teardown results remain separate. The fake provider gained
non-cooperative scenarios (`create: 'ignore-signal'`, `exec: { kind: 'ignore-signal' }`,
`collect: 'ignore-signal'`) that return never-settling promises and ignore the signal.

**Tests added.**

- `a create that ignores its abort signal cannot block the runner` — returns in under 1 s,
  `create_ambiguous`, lifecycle `cleanup_unknown`/`cleanup_unknown`, no `terminate` (no handle),
  resource left pending.
- `an exec that ignores its abort signal still reaches bounded teardown` — returns in under 1 s,
  `timed_out` workload, `terminate` called once, confirmed teardown.
- `a collect that ignores its abort signal still reaches bounded teardown` — returns in under 1 s,
  `completed` workload, `terminate` called once, confirmed teardown.

**Why a non-cooperative provider cannot block the runner.** `withDeadline` rejects the race from its
own timer whether or not the provider promise ever settles. The provider promise is left pending
but remains observed by the race, so it cannot wedge the runner or surface as an unhandled
rejection.

**Remaining limitation.** A `create` that times out returns no execution handle, so a resource the
provider may have allocated cannot be terminated by the runner. It is recorded `cleanup_unknown`
and left pending; provider TTL remains the backstop.

### 7.2 Lifecycle persistence failures (review `6460058608`)

**Root cause.** `safeLifecycleUpdate` caught and swallowed write errors. `JsonLifecycleStore.update()`
advances its in-memory record before persisting, so a failed final write could leave the durable
file at `cleanup_pending` while the response claimed `cleanup_confirmed`.

**Fix** (`src/mvp/m2a/runner.ts`: `LifecyclePersistenceState`, `persistLifecycle`). Every update is
tracked: the last-durable snapshot advances only after a successful write, and a failure is recorded
and logged to bounded stderr. At the end, any failure produces an `MvpError` with code
`lifecycle_persistence_failed`, the last durable `lifecycle` snapshot, the available partial
evidence, and exit 3. The unpersisted in-memory state is never presented as durable.

**Tests added.**

- `a failed update after begin is reported, not swallowed` — every post-begin write is sabotaged;
  the response reports `creating`/`cleanup_pending`, the in-memory record shows
  `completed`/`cleanup_confirmed`, and the preserved durable file shows
  `creating`/`cleanup_pending`.
- `a failed final cleanup transition never claims cleanup_confirmed` — the final write is sabotaged
  after termination; the response lifecycle is `completed`/`cleanup_pending` (not confirmed), the
  partial receipt and artifacts are retained, the durable backup is `completed`/`cleanup_pending`,
  and the in-memory record is `completed`/`cleanup_confirmed`.

**Remaining limitation.** The v0.1 store has no rollback, so its in-memory record can remain ahead
after a failed write. The runner makes that inconsistency explicit and refuses to claim durability;
it does not repair the store.

### 7.3 Executable acceptance gate (review `6460303821`)

**Root cause.** The branch was based on `47164fe`, before #26, so it contained neither the
acceptance harness contract nor the manifest. Every `M2A-01…M2A-09` row still had
`"command": null`, which the contract defines as `BLOCKED`, never `PASS`.

**Fix.** The branch is rebased onto `22092da` (#26). Then:

- `docs/mvp/m2a-acceptance.manifest.json`: every row has an executable `command`, ordered
  `predicates` and a `cleanup` command.
- `scripts/mvp/acceptance.ts`: implements the
  contract's exit codes (`0` all PASS, `1` any FAIL, `2` BLOCKED, `3` harness error), scrubbed
  environment, per-row timeout, cleanup even after failure, first-false predicate semantics with
  expected/actual, raw stdout/stderr logs, per-row JSON, `summary.json`, and the environment
  fingerprint (`uname`, Bun, git HEAD, manifest digest, key absence).
- `scripts/mvp/scope-check.ts`: the M2A-08 invariant check over the merge base with `origin/main`
  (allowed path prefixes, `src/contract.ts` unchanged, no G7 change, no Sandcovery provider import,
  DSH import, signing/authority, or key reference in the runtime slice).
- `tests/mvp/m2a-acceptance.spec.ts`: one test per manifest row. Each row command filters that test
  by name, and its predicates require exit 0, `1 pass` and `0 fail` so a filter that matches nothing
  cannot pass. Bun writes test results to stderr, so the predicates read stderr. M2A-08 runs
  `scope-check.ts && bun run check`.

**Evidence.** Run `m2a-final`: **9 PASS, 0 FAIL, 0 BLOCKED**, manifest digest
`sha256:106f4f16743026971174adaff880ece4a74c9a0ccc61bb5465d242a441c1ea70`. Raw logs and
`summary.json` are under `tmp/m2a-evidence/m2a-final/` and the summary is attached to PR #27.

**Remaining limitation.** The contract's SIGTERM action is still covered at the runner level by an
external `AbortSignal`, not by sending a real signal to the CLI (see §8). The evidence directory is
not committed, per the harness contract.

### 7.4 Artifact path traversal (review `6460303821`)

**Root cause.** The collect loop only checked `allowedPaths.has(item.path)`. The frozen
`AbsolutePathSchema` is `/^\//`, so `/../../etc/passwd` was schema-valid and would be transported
verbatim (no host write, but no traversal control).

**Fix.** `src/mvp/m2a/paths.ts` adds `assertSandboxPath`: absolute, normalized (`path.posix.normalize`
equals the input), no `.`/`..` segments, no NUL and no trailing slash. `runM2a` applies it to
`request.expectedOutput.paths` at ingress, before lifecycle persistence or any provider call, and
again to every collected artifact path before the allowed-path check.

**Tests.** `M2a runner: sandbox path validation` covers `/../../etc/passwd`, `/sandbox/./out.txt`,
`/sandbox//out.txt`, `/sandbox/out/` and a NUL path; each is rejected with exit 2, `path_invalid`,
no provider call and no lifecycle record. The acceptance row M2A-05 repeats the traversal control.

**Remaining limitation.** The check is syntactic normalization, not proof that the provider honors
sandbox confinement; provider isolation remains an unattested claim.

## 8. Known limitations and unverified assumptions

- **Fake provider only.** No live Sandcovery behavior was observed. M2b is not started; no
  credential was provisioned or used.
- **Execution stages are hard-bounded by a runner-side race.** The abort signal is still sent to
  `create`, `exec` and `collect`, but a provider that ignores it cannot block the runner. A create
  that times out is ambiguous: there is no handle to terminate a resource the provider may have
  allocated, so it is recorded `cleanup_unknown` and left pending (provider TTL is the backstop).
  Exec/collect timeouts still proceed to independent, hard-deadline teardown.
- **CLI signal path not integration-tested.** SIGINT/SIGTERM handling is thin (abort the execution
  signal) and the bounded-teardown behavior is tested at the runner level with an external
  `AbortSignal` (`an external signal cancels the workload but teardown gets its own signal`).
- **Acceptance evidence is not committed.** The harness writes raw logs and `summary.json` under
  the git-ignored `tmp/m2a-evidence/<run-id>/` as the #26 contract requires; the `m2a-final`
  summary is attached to PR #27 instead of being committed.
- **Lifecycle persistence is the v0.1 `JsonLifecycleStore`.** Evidence file permissions
  (`0700`/`0600`) and cross-process locking are not implemented here; they remain M2b/M4
  preconditions per the readiness assessment. In-process state is shared per normalized path.
  `update()` has no rollback, so after a failed write the in-memory record can be ahead of the
  durable file; the runner reports `lifecycle_persistence_failed` with the last durable snapshot
  instead of claiming the unpersisted state.
- **No reconciliation run.** An unresolved 404 or failed teardown is persisted as pending
  (`cleanup_unknown` / `cleanup_failed`) and left for a bounded reconciliation pass; M2a claims no
  crash recovery and executes no scheduler.
- **Ambiguous create has no execution handle.** It is recorded as `cleanup_unknown` and left
  pending; M2a does not claim it can recover that resource.
- **Provider metadata is evidence, not attestation.** `backendProvider`, cost and teardown
  provider state are provider-reported. The FER report is an internal-consistency result, not DSH
  acceptance, isolation proof or egress-enforcement proof.
- **Measured fields.** `commandDurationMs` is the runner's monotonic measurement around `exec`
  (the provider's `durationMs` is not trusted); `wallMs` surrounds the run and is never smaller
  than `commandDurationMs`. `outputBytes` is the sum of validated transported artifact bytes.
- **Bounded, not lossless, error text.** Wire error messages are capped at 4 000 characters and
  stderr at 64 KiB, each with an explicit marker. Protocol frames themselves are never truncated.
- **CLI registers only the fake provider.** With the frozen default `FER_MVP_PROVIDER=sandcovery`
  the CLI fails closed with `provider_selection_failed` (exit 3). M2a invocation requires
  `FER_MVP_PROVIDER=fake` and `experiment.provider: "fake"`.

## 9. Invocation

```bash
# request.ndjson: one fer.mvp/0 execute line with experiment.provider = "fake"
FER_MVP_PROVIDER=fake FER_MVP_LIFECYCLE=tmp/fer-mvp/lifecycle.json \
  bun run src/mvp/m2a/cli.ts < request.ndjson
```

`FER_MVP_LIFECYCLE` defaults to `tmp/fer-mvp/lifecycle.json` (already git-ignored via `tmp/`).
Exit codes: `0` terminal frame written (including execution-level errors), `2` protocol/input
error frame, `3` fatal internal failure.

```bash
# Acceptance gate over every manifest row (evidence under the git-ignored tmp/)
bun scripts/mvp/acceptance.ts \
  --manifest docs/mvp/m2a-acceptance.manifest.json \
  --run-id m2a-final --evidence-dir tmp/m2a-evidence/m2a-final
```

## 10. Scope confirmation

- No Sandcovery API was called and `SANDCOVERY_API_KEY` was neither read nor required. The only
  registered M2a provider is `FakeExecutionProvider`, which makes no network calls.
- No DSH repository or DSH code was modified or imported.
- `src/contract.ts`, `src/index.ts`, the v0.1 runtime (`src/run.ts`, `src/verifier.ts`,
  `src/lifecycle.ts`, `src/ledger.ts`, `src/adapter.ts`, `src/store.ts`), `src/mvp/*` M1 modules,
  the G7 branch and the normative FER contract are unchanged. The branch diff against `22092da`
  touches only `src/mvp/`, `tests/mvp/`, `scripts/mvp/` and `docs/mvp/`; `scripts/mvp/scope-check.ts`
  enforces that in the M2A-08 row.
- No M2b/M3/M4 work, no scheduler, worker pool, marketplace, retry framework or multi-provider
  routing was introduced.
