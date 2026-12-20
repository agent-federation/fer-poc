# Bounded lifecycle reconciliation

FER owns one narrow recovery responsibility: reconciling its **own provider resources** after an
ambiguous create or an unconfirmed teardown. It does not retry tasks, re-execute work, queue,
prioritize or schedule across tasks. Those remain caller-owned.

See the boundary gate in [architecture-gate.md](architecture-gate.md) and the follow-up in
[#3](https://github.com/agent-federation/fer-poc/issues/3).

## State machine

```text
begin
  → creating / cleanup_pending
       ├─ create success → created / cleanup_pending
       │    ├─ completed + terminate confirmed → completed / cleanup_confirmed
       │    └─ failure + terminate confirmed   → failed / cleanup_confirmed
       ├─ ambiguous create → cleanup_unknown / cleanup_unknown
       └─ non-ambiguous create failure → failed / cleanup_confirmed

reconcilePending (one bounded pass)
  ├─ recover found + terminate confirmed → reconciled / cleanup_confirmed
  ├─ recover found + terminate failed    → cleanup_unknown / cleanup_failed
  ├─ recover found nothing               → cleanup_unknown / cleanup_unknown
  ├─ recover failed                      → cleanup_unknown / cleanup_unknown
  ├─ attempts exhausted                  → skipped
  └─ deadline passed                     → cleanup_unknown / cleanup_unknown
```

## Cleanup states

| State | Meaning |
| --- | --- |
| `cleanup_pending` | The execution is live or a create may be live; teardown is not yet confirmed. |
| `cleanup_confirmed` | The adapter reported a terminal teardown; the resource is not claimed live. |
| `cleanup_unknown` | FER cannot establish whether the resource exists. This is not a success. |
| `cleanup_failed` | A recovery attempt found the resource but teardown failed. |

A record is never moved to `cleanup_confirmed` merely because recovery returned nothing. That
case stays `cleanup_unknown` until the provider can confirm the resource or the deadline passes.
A `terminate()` call that returns any state other than `completed` is `cleanup_failed`, even when
it does not throw.

## Bounds

- `reconcilePending()` performs at most one recovery attempt per pending record per call.
- `maxAttempts` defaults to 3 and is checked before every attempt.
- A pass atomically claims a record (increments `attempts`, sets `lastAttemptAt` and a bounded
  `leaseUntil`) under the shared lock. A concurrent pass skips a live lease, so one claim produces
  at most one provider call.
- The claim is persisted **before** calling `recover()`, so a process crash during recovery still
  consumes an attempt; the lease expires if that process never returns.
- Every record has an absolute `deadlineAt` (default 10 minutes after `begin`).
- The remaining deadline becomes the recovery signal; `recover()` cannot run past it.
- An exhausted record is `skipped`; an expired record is marked `cleanup_unknown`.
- There is no background loop, no queue and no infinite polling. The caller decides when to call
  reconciliation again.

## Persistence

`JsonLifecycleStore` writes one JSON document atomically (temporary file + rename). All instances
for the same normalized path share one record map and one write queue in the current process, so
two instances cannot overwrite each other's in-memory changes. A new process reloads the file from
disk. It is **not** a cross-process lock and it is **not** tamper-evident.

## Provider-neutral tests first

The state machine is tested with `FakeExecutionAdapter` in `src/testing/fake-adapter.ts`:

- provider-side success with a lost response;
- recovery finds the live resource;
- unrecoverable resource stays `cleanup_unknown`;
- teardown failure becomes `cleanup_failed`;
- deadline expiry does not claim success;
- state reloads from a new store instance.

No Sandcovery dependency is needed for these tests.

## Sandcovery idempotency experiment

On 2026-12-20, an identical `POST /api/v1/sandboxes` retry with the same `Idempotency-Key` and
body returned the **same sandbox id** and `created_at` (HTTP 201 both times). The opt-in test is
`tests/sandcovery.idempotency.e2e.test.ts`.

Once the POST has returned a sandbox id, a later `waitRunning()` failure keeps that id and cleans
up by it, including a caller abort during a polling sleep. The original cancellation error is
preserved when cleanup succeeds. Only a `destroyed` DELETE response confirms cleanup; any other
status or a failed DELETE is `CleanupFailedError`, never `cleanup_confirmed`.

`SandcoveryAdapter.recover()` therefore retries the create with the same idempotency key and does
not upload inputs; reconciliation only needs the resource id to terminate it. This behavior is
verified for the current provider and must be re-checked if the provider changes.

## Remaining limitations

- An ambiguous create with no id can still leave a resource until provider TTL if recovery cannot
  find it or the store is lost.
- Recovery relies on the provider's idempotency behavior; it is not an attestation.
- The lifecycle store is local and not cross-process safe.
- Provider isolation and egress enforcement remain claims, not attestations.