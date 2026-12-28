# FER architecture gate

**Status:** proposed review gate. Not a normative specification and not implementation authorization.
**Placement:** between [orphan reconciliation (#3)](https://github.com/agent-federation/fer-poc/issues/3) and any DSH integration spike.

## Purpose

The gate prevents a technically successful prototype from silently becoming a scheduler, an
identity authority, a trust authority, or a mandatory Sandcovery dependency. It records the
boundaries FER must preserve before DSH sends it real work.

## Responsibility boundaries

| Area | Owns | Must not become |
| --- | --- | --- |
| DSH Superagent | Coordination, task formation, local mandate, acceptance of results | Universal execution trust root |
| FER | Execution lifecycle, provider adapter boundary, receipt, FER verification | Task scheduler, federation trust authority, identity authority |
| Worker | Bounded execution of the declared task | Holder of coordinator identity or ambient authority |
| PAP | Portable evidence packaging and its own checks | FER verifier, execution-correctness proof |
| UIA / CORE-001 | Identity, credentials, lineage, assessment | Sandbox lifecycle owner |
| Sandcovery | Provisioning and execution infrastructure | Federation identity or authority source |
| Trust-aware gateway | Gateway-specific enforcement and trust processing | Mandatory intermediary for every execution |

## Invariants

1. **FER executes and verifies; DSH decides.** A `FER PASS` does not require DSH to accept the
   result, trust the executor, or continue a workflow.
2. **FER does not own identity or authority.** `executionId`, `taskId` and future participant
   references are opaque bindings. Identity semantics belong to UIA when it is ready.
3. **FER is not a scheduler.** It runs the bounded request it receives. FER may perform bounded,
   policy-defined retries only to reconcile its own provider lifecycle state (ambiguous create,
   teardown confirmation, TTL/expiry checks). Task retries, task re-execution, queueing, priority
   and cross-task scheduling remain caller-owned. Lifecycle reconciliation must never become a
   general-purpose scheduler.
4. **Provider claims are not attestation.** Provider-reported egress, isolation, attempts and cost
   remain claims. `FER PASS` covers structure, binding, digests and declared checks only. A layer-3
   egress probe is application-level: a request sent with no reply is `denied`; a completed
   handshake is evidence of nothing. See
   [mvp/m2b-layer3-probe-semantics.md](mvp/m2b-layer3-probe-semantics.md).
5. **Sandcovery is replaceable.** Provider-neutral lifecycle tests must run against an in-memory
   or fake adapter. Provider-specific behavior stays behind the adapter.
6. **No silent protocol assumptions.** Sandcovery idempotency, TTL and reconciliation behavior must
   be verified empirically or documented as unverified before a protocol depends on it.
7. **Receipts and ledger are evidence, not authority.** A ledger row, digest or exit code does not
   authorize a follow-up action.
8. **PAP is an evidence export.** `PAP PASS` means package integrity and declared checks, not
   execution correctness.
9. **No real DSH workflow while #35 is open.** The integration spike uses a bounded test task, no
   production credentials, no GitHub write path, and no privilege expansion.
10. **Cancellation and ambiguity have explicit states.** `cleanup_unknown` is not reported as
    success; a destroyed sandbox is claimed only after confirmation.

## Gate checklist

- [ ] #3 reconciliation is complete or its remaining risk is explicitly accepted.
- [ ] Reconciliation tests use a provider-neutral fake adapter, not only Sandcovery.
- [ ] Sandcovery idempotency and ambiguous-create behavior are measured, not assumed.
- [ ] The DSH spike states who owns retry, acceptance and follow-up decisions.
- [ ] The spike cannot place credentials or ambient authority in the worker.
- [ ] Failure, cancellation, timeout, partial receipt and `cleanup_unknown` are handled explicitly.
- [ ] RFC #46 and DSH #35 statuses are checked; neither is treated as ratified by the PoC.
- [ ] The gate document is reviewed by the maintainers/auditors who requested it.

## Non-goals

- Defining a federation-wide execution standard or SDK.
- Adding a scheduler, queue, worker pool or marketplace.
- Provider attestation, cross-process ledger integrity, or UIA identity mapping.
- Authorizing DSH production integration.

## Exit criterion

The gate closes when the checklist is reviewed and the remaining risks are accepted for a
**bounded, credential-free DSH integration spike**. Closing the gate does not change RFC #46 or
DSH #35 statuses.