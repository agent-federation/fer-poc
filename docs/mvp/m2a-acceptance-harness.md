# FER M2a acceptance harness (fake-provider vertical slice)

**Status:** acceptance contract. M2a is in progress; no implementation and no pass is claimed. The
normative scope is `docs/mvp-readiness-assessment.md` (revision 2) §5 M2a and
`docs/mvp/m0-freeze.md` §10. This document adds the executable gate, not a new contract.

**Scope:** one bounded execution through a fake provider, the NDJSON process profile, the typed
termination producer with lifecycle translation, partial-evidence errors and the bounded artifact
transport. No Sandcovery API call, no key, no DSH import, no scheduler.

## 1. Principles

1. Every row produces raw logs and a machine-readable verdict; a summary table is derived.
2. A row is `PASS` only from a recorded command, exit code and predicate evaluation. A missing
   command is `BLOCKED`, never `PASS`.
3. No live provider, no `SANDCOVERY_API_KEY`, no DSH state or import. A leaked credential in a log
   fails the row.
4. The v0.1 contract and G7 stay frozen; a diff outside `src/mvp/`, `tests/mvp/`, `scripts/mvp/`,
   `docs/mvp/` fails the scope row unless the PR explains it.
5. M2a does not claim isolation, provider attestation, egress enforcement or DSH acceptance.

## 2. Layout and runner

```
docs/mvp/
  m2a-acceptance-harness.md        this contract
  m2a-acceptance.manifest.json     machine-readable rows (commands filled by M2a)
  evidence/<run-id>/               raw logs + per-row JSON + summary.json (not committed)
```

The runner is `scripts/mvp/acceptance.ts` (added with the first executable M2a rows):

```text
bun scripts/mvp/acceptance.ts --manifest docs/mvp/m2a-acceptance.manifest.json \
  --run-id m2a-<date>-<n> [--only M2A-03[,M2A-04]] [--keep-going] [--evidence-dir <path>]
```

- Exit `0` only when every selected row is `PASS`; `1` for any `FAIL`; `2` for `BLOCKED` and no
  `FAIL`; `3` for a harness error.
- A row with `"command": null` is `BLOCKED` with `not-implemented`.
- Commands run with a scrubbed environment, a per-row timeout and no interactive input; `cleanup`
  runs even after a failure.
- Predicates are evaluated in order; the first false predicate fails the row with expected/actual
  values recorded.
- The runner records the environment fingerprint: `uname -r`, bun version, repo HEAD, manifest
  digest, and whether `SANDCOVERY_API_KEY` is absent.

## 3. Row result schema

```json
{
  "id": "M2A-03",
  "status": "PASS | FAIL | BLOCKED",
  "reason": "predicate-failed | timeout | not-implemented | prerequisite-missing | harness-error",
  "startedAt": "2026-12-22T12:00:00Z",
  "finishedAt": "2026-12-22T12:00:04Z",
  "command": "bun test tests/mvp/...",
  "exitCode": 0,
  "predicates": [
    { "expr": "lifecycle.cleanup == 'cleanup_unknown'", "expected": true, "actual": true, "ok": true }
  ],
  "artifacts": ["M2A-03.stdout.log", "M2A-03.stderr.log"]
}
```

## 4. Acceptance rows

| ID | Requirement | Setup / action | Pass predicate | Negative / edge |
| --- | --- | --- | --- | --- |
| **M2A-01** | Fake-provider bounded execution | Run one `execute` frame through the M2a runner with the fake provider; no network/key | One result frame; `receipt.workload`, `receipt.termination`, `receipt.usage` present; `checkResponse` PASS; exactly one execution | No provider call; second frame refused; no live key read |
| **M2A-02** | NDJSON process profile | Send one execute line; inspect stdout/stderr/exit code; repeat with two lines, truncated JSON, oversize line and SIGTERM | One terminal frame; `executionId`/`requestDigest` on responses; exit `0` only with terminal frame; stderr bounded; truncated/oversize rejected | Two frames refused or single-request process exits; second line never executed |
| **M2A-03** | 404 teardown is unknown, not confirmed | Fake provider returns 404 on DELETE; run one execution | `termination.cleanup == 'unknown'`, basis `ambiguous-404`; lifecycle `cleanup_unknown`, phase `cleanup_unknown`; reservation not released; response is an `MvpError` with partial evidence | 404 never becomes `confirmed`; `terminationToAdapterStatus` is not used for unknown |
| **M2A-04** | Teardown failure keeps evidence | Fake provider succeeds on exec/collect, fails on teardown | `MvpError.code == 'cleanup_failed'`; `partial.receipt/report/artifacts` match the available evidence; `checkPartialEvidence` PASS | No evidence dropped; no `confirmed` result |
| **M2A-05** | Bounded artifact transport | Collect artifacts with known bytes; tamper data/digest/bytes and exceed the cap | Every artifact digest and byte count recompute; total output ≤ `maxOutputBytes`; path-safe ids; PASS for valid run | Tampered bytes/digest, oversized artifact, path traversal rejected before a result |
| **M2A-06** | Tamper matrix | Mutate the request digest, provider assertion, egress, artifact and usage fields | Each mutation is rejected or fails the corresponding `mvp.check.*` predicate with a recorded reason | A valid control run passes; no predicate is skipped |
| **M2A-07** | Deadline and cancellation | Fake provider hangs in exec/collect; run with a deadline and with an abort; send SIGTERM | Execution ends within the deadline; cleanup attempted; bounded stderr; no success from partial output | Timeout/cancel produce an error or explicit workload status, never `completed` |
| **M2A-08** | Scope and invariants | Diff the branch; grep for Sandcovery key/live calls/DSH imports; run `bun run check` | `src/contract.ts` byte-identical; no G7/DSH change; no key/live call; no signing/authority; `bun run check` green | A skipped E2E test stays opt-in; no secret in argv/logs/receipts |
| **M2A-09** | Docs match the slice | Read `m0-freeze.md` and the M2a status table | M2a behavior and limits documented; no claim of DSH integration, isolation or conformance | A deferred item is named as deferred, not implied done |

## 5. Manifest

`m2a-acceptance.manifest.json` contains one row per ID above:

```json
{
  "id": "M2A-03",
  "specRef": "readiness §5 M2a; m0-freeze §10",
  "requires": ["fake-provider", "runner", "lifecycle"],
  "command": null,
  "timeoutSeconds": 300,
  "predicates": [],
  "cleanup": null,
  "negativeControls": ["404 never becomes confirmed", "reservation not released"]
}
```

`command: null` is `BLOCKED`/`not-implemented`. The M2a PR must fill the command, predicates and
cleanup for every row, then attach the `summary.json` and raw logs. Changing a predicate after a run
is a contract change; it needs review, not a silent edit.

## 6. Current status

- M2a: **in progress**; the manifest rows are `BLOCKED` until the implementation supplies commands.
- M1 is merged (`47164fe`): protocol/interface foundation only.
- No live Sandcovery evidence, no DSH integration, no isolation claim. M2b needs the §6
  operational preconditions from the readiness assessment; M3/M4 remain separate.

## 7. Non-goals

No scheduler, multi-provider routing, DSH runtime change, provider attestation, egress-enforcement
proof, signing authority or production deployment. A green M2a harness means the fake-provider slice
is internally consistent; it does not close the architecture gate.
