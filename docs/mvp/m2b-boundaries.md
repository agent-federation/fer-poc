# M2b boundaries — live disposable Sandcovery experiment

**Status:** boundary proposal for review. Docs only. It does not authorize implementation, a live
provider call, spend, deployment or DSH integration.

**Baseline:** `agent-federation/fer-poc` `main` after M2a (PR #27). The normative scope is
`docs/mvp-readiness-assessment.md` (revision 2) §5 M2b and §6 preconditions; M1/M2a semantics stay
frozen.

**What M2b is:** one live, bounded execution through the `fer.mvp/0` path with the Sandcovery
provider, producing a finite evidence pack.

**What M2b is not:** an isolation proof, an egress-enforcement proof, provider attestation, DSH
acceptance, M3/M4, production readiness, or the start of continuous Sandcovery operation.

## 1. Relationship to Level 3

`docs/mvp-readiness-assessment.md` already defines Level 3 as the **live disposable Sandcovery
experiment**, conditional on §6 preconditions. M2b is the milestone that runs that experiment and
closes the conditional readiness only if every precondition and acceptance row below is met.

M2b does not redefine Level 3 and does not include the independent DSH validator (M3). A green M2b
is Level 3 evidence for one provider and one configuration, not Level 4.

## 2. In scope

| Area | Boundary |
| --- | --- |
| **Provider wrapper** | A new `src/mvp/m2b/sandcovery-provider.ts` implementing the existing M1/M2a `ExecutionProvider`. It adapts real Sandcovery responses to M1/M2a types, keeps workload and termination outcomes separate, classifies `DELETE` by the actual result, limits each API call on the runner side, and returns partial evidence on failure. |
| **Live selection** | An explicit live mode (`FER_MVP_PROVIDER=sandcovery` plus a live flag); the fake provider is not registered in live mode; an unknown provider fails closed. |
| **Key custody** | One dedicated low-value key, injected as a `0400` file or an inherited FD. The value is never in argv or an environment variable; only a path may be. |
| **One execution** | One synthetic/public input, one command, one `deny_all` policy, one output, one sandbox. No retries, scheduler, pool or multi-provider routing. |
| **Evidence** | One reproducible pack: `summary.json`, receipt, report, workload/termination/usage, raw request/response logs with redaction, decoded artifact with independently recomputed digest, fingerprint, spend, cleanup result and TTL. |
| **Report** | `docs/mvp/m2b-report.md`, separating **live-observed** facts from **unit-tested** simulations and **provider claims**. |

M2b may add only `src/mvp/m2b/`, `tests/mvp/m2b*`, `scripts/mvp/m2b-*` and docs. It must not modify
`src/contract.ts`, the frozen v0.1 adapter semantics, G7, or M1/M2a behavior.

### 2.1 Mandatory preconditions

Two readiness-assessment preconditions are part of the M2b boundary, not implementation details:

1. **Ingress before persistence and provider calls.** Runtime schema validation, the MVP profile
   checks and input-data validation must complete before `lifecycle.begin()` and before any
   provider call. A rejected request leaves no lifecycle record and makes zero provider calls.
2. **Overall execution deadline.** The runner enforces one overall execution deadline in addition
   to independent per-provider-API deadlines. A provider call that ignores cancellation cannot
   block the runner past that overall bound; timeout evidence is classified, not claimed as success.

## 3. Out of scope

- M3 independent DSH validator, DSH runtime, architecture-gate closure;
- M4 reconciliation, known-ID recovery, startup sweep, crash recovery;
- scheduler, retries, worker pool, marketplace, multi-provider selection;
- proof of provider isolation, egress enforcement, host-mount emptiness or DSH acceptance;
- production deployment, rollout, operator token, DSH state or credentials;
- confidentiality of the key from same-UID processes (explicit limitation, not a guarantee);
- changing a frozen cap, schema or contract to make the live run fit.

## 4. Provider wrapper requirements

`SandcoveryProvider` must:

1. implement `ExecutionProvider` without mutating the v0.1 `SandcoveryAdapter`;
2. return a typed `TerminationResult`;
3. classify `provider-destroyed` as `confirmed` only when the provider gives a **documented
   confirmation that the resource was destroyed** — a successful HTTP status alone is not enough;
4. classify HTTP 404 as `unknown`/`ambiguous-404`; transport loss, timeout and inconclusive 5xx as
   `unknown`/`no-response`; explicit refusal or confirmed operation failure as `failed`; after an
   inconclusive DELETE, poll the provider's record within a fixed bounded window and confirm only on
   an observed `destroyed` with a documented end reason — a lost or slow response alone never
   becomes `confirmed`;
5. run each provider API call under a runner-side bounded deadline, independent of the overall
   execution budget;
6. preserve any available receipt/report/artifact evidence in an `MvpError`;
7. never string-match `endReason` to infer cleanup;
8. never log the key, and redact provider error text before persistence.

## 5. Host: disposable VM is mandatory

M2B-01 is satisfied only by a **dedicated disposable VM** with:

- no DSH instance, state directory, credentials, mounts, sockets or management API;
- no production data or credentials;
- a known, recorded image and network configuration;
- a defined lifecycle: provision, run, collect evidence, destroy.

A separate UID on a host that runs DSH is a **weaker variant**. It is not equivalent to a disposable
VM and does not satisfy M2B-01; an experiment run that way is not accepted under this boundary.

## 6. Key custody

- One dedicated low-value Sandcovery key, scoped to the experiment and revoked after it.
- Injection: `0400` file (preferred for the first run) or inherited FD. The key **value** never
  appears in argv or an environment variable; a path may.
- The sandbox process must not inherit the key or the file descriptor.
- The key is not written to receipt, report, lifecycle, ledger, logs, artifacts or diagnostics.
- A secret scan runs over the whole evidence pack before it is accepted.
- The key is **not confidential from same-UID processes on the VM**; this is an explicit limitation.
  The boundary claims no protection against a same-UID compromise.

## 7. Spend control

Three different things must be named separately:

1. **Provider-enforced quota/spend cap** — a hard provider-side limit, if Sandcovery offers one;
2. **Operator budget limit** — the amount the operator authorizes for the experiment;
3. **Post-run provider-reported spend** — evidence, not a control.

If Sandcovery has no hard provider-side cap, the document must say so and the experiment relies on
the operator limit only; FER must not claim it prevents overspend. If the initial limit cannot be
verified before the run, the live run is not authorized.

The evidence pack records the limit, its source, the pre-run state and the post-run observed spend.

## 8. Egress claims

- `deny_all` is sent explicitly to the provider — **implemented/tested** in the adapter.
- The in-sandbox task probe reporting `EGRESS_BLOCKED` is **producer-reported**; the task controls
  both the probe and its output.
- The provider's enforcement is **provider-reported**, not attested.
- DNS, metadata endpoints and real layer-3 enforcement are **not tested**.
- M2b carries these limitations into the report; it does not claim that egress was blocked merely
  because the probe said so.

## 9. One live run, unit-tested negatives

The live experiment consists of **one** sandbox and one happy path plus the controlled egress probe.
A second paid sandbox for a live negative is not authorized.

The following are covered by unit tests with fake HTTP responses, not by live calls:

- DELETE 404;
- DELETE/API timeout;
- inconclusive 5xx;
- explicit provider refusal;
- ambiguous create;
- timeout after a successful create;
- tampered or oversized artifact.

The report has a table with three columns: **live-observed**, **unit-tested**, **provider claim /
unknown**. A simulation must never be presented as a live provider failure.

## 10. Cleanup unknown protocol

If termination is `cleanup_unknown`:

1. stop all further execution/provider operations immediately;
2. do not create a second sandbox;
3. preserve the partial evidence;
4. record the provider resource ID if it is not a secret, the time of observation and the provider's
   declared TTL residual;
5. hand the situation to the operator and continue operator-side monitoring/handling until
   destruction is confirmed or the TTL expires — monitoring is not an execution operation;
6. do not claim a clean success.

M4 reconciliation is not implemented in M2b. The only reconciliation is a bounded teardown poll of
the one already-created resource: it never retries the execution, never creates a second sandbox and
never turns a closed window into a success. A potentially live sandbox must never be left without a
recorded residual.

## 11. Acceptance rows

| ID | Criterion |
| --- | --- |
| **M2B-01** | Dedicated disposable VM with no DSH instance/state/credentials/mounts/sockets; evidence dir `0700`, files `0600`; key value absent from argv and environment |
| **M2B-02** | `sandcovery` selected only from trusted configuration; fake and live modes are mutually exclusive; unknown provider fails closed |
| **M2B-03** | One live sandbox: create → exec → collect → typed terminate; receipt/workload/termination/usage schema-valid; exactly one execution |
| **M2B-04** | `deny_all` sent explicitly; task probe records `EGRESS_BLOCKED`; both classified as producer/provider-reported; DNS/metadata/layer-3 limitations recorded |
| **M2B-05** | Spend limit verified before the run; provider-enforced vs operator-only limit named; post-run spend recorded; no overspend claim beyond the actual control |
| **M2B-06** | Cleanup: documented provider destruction → `cleanup_confirmed`; an inconclusive DELETE is reconciled within a bounded window and confirms only on an observed destroyed record; otherwise `cleanup_unknown` with resource ID/TTL residual; 404 alone never becomes `confirmed` |
| **M2B-07** | Artifact bytes/digest/size recomputed, caps honored, path-safe; key absent from receipt/ledger/logs/artifacts |
| **M2B-08** | Unit-tested negative matrix (404/timeout/5xx/refusal/ambiguous create/post-create timeout/tampered artifact); no second paid sandbox |
| **M2B-09** | Evidence pack complete (see §12), reproducible command and fingerprint present; no claim of isolation, DSH acceptance or conformance |
| **M2B-10** | Ingress ordering: schema/profile/input validation completes before `lifecycle.begin()` and before any provider call; rejection leaves no lifecycle record and zero provider calls |
| **M2B-11** | Overall execution deadline enforced in addition to independent per-provider-API deadlines; a provider call that ignores cancellation cannot block the runner; timeout evidence is classified |

## 12. Evidence pack

- `summary.json` — verdict and links;
- FER receipt and report;
- workload, termination and usage records;
- raw request/response logs with redaction;
- decoded artifact and independently recomputed digest;
- provider resource ID only if non-secret;
- fingerprint: VM/host image, Bun, commit SHA, config/manifest digest;
- spend before/after, source and precision;
- cleanup result, observation time and declared TTL;
- exact reproduction command;
- live-observed / unit-tested / provider-claim / unknown classification.

The pack is evidence for one execution path under one configuration, not an isolation or DSH
acceptance proof.

## 13. Owner decisions before implementation

| Decision | Required choice |
| --- | --- |
| Host | Disposable VM (mandatory for acceptance) |
| Key | Dedicated low-value key, `0400` file or FD |
| Spend | Explicit limit and a verified way to control it |
| API semantics | Documented create/idempotency, DELETE, 404, TTL and cost |
| Input | One synthetic/public input |
| Acceptance | Owner-maintainer plus independent reviewer |

## 14. Authorization sequence

1. Merge this docs-only boundary.
2. Implementation GO for the wrapper/live mode strictly within this document.
3. Separate **live-run authorization** after the VM, key, spend limit and API semantics are verified.
4. Evidence review; no rollout, deployment, M3 or M4 is implied.

## 15. Stop conditions

Abort the experiment's execution/provider operations immediately on: spend cap reached; key found in
evidence; `cleanup_unknown` with a possibly live sandbox; VM has any DSH access; provider requires
weakening `deny_all` or a cap; or a change to a frozen contract is needed to continue.

For `cleanup_unknown`, aborting execution is **not** aborting monitoring or evidence handling: keep
the partial evidence and continue operator-side monitoring/handling until destruction is confirmed
or the TTL expires. Do not start a second sandbox and do not claim a clean success.

## 16. Frozen constraints

`src/contract.ts`, the v0.1 runtime semantics, G7 and M1/M2a behavior stay unchanged. M2b is one
experiment with a finite evidence pack, not continuous Sandcovery operation.
