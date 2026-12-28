# FER PoC — Federated Execution Runtime

A small, provider-neutral proof of concept for bounded remote execution with ephemeral workers.

**Status:** Stage 1 prototype. Not a federation standard, not production-ready, and not an authorization mechanism.

This repository is the standalone PoC proposed in
[Agent Federation RFC #46](https://github.com/agent-federation/.github/issues/46). It keeps the
FER contract independent of any one sandbox provider and treats provider metadata as claims, not
as attestation.

## What it does

- **Contract:** a versioned `ExecutionRequest` (task envelope) and `ExecutionReceipt`.
- **Adapter boundary:** `create`, `inspect`, `exec`, `collect`, `terminate`.
- **Sandcovery adapter:** the first replaceable backend. It always sends an explicit egress
  policy and never places the Sandcovery API key in the worker.
- **Verifier:** checks task binding, input digests, output digests (when bytes are supplied),
  egress policy, lifecycle, output bounds, and producer-claim consistency.
- **Ledger:** append-only JSONL records, idempotent by `executionId`.

The verifier deliberately does **not** claim semantic correctness, provider isolation, or
federation-level trust. Those remain separate concerns.

## Safety model

- The worker receives only task inputs. The Sandcovery API key stays in the adapter/control plane.
- `egress` is always explicit. Omitting it at the provider would default to `allow_all`, so the
  adapter always sends a policy; a provider that cannot enforce it fails the create.
- A create that fails after provisioning destroys the sandbox before throwing.
- Teardown uses an independent bounded signal, so an already-cancelled request cannot turn TTL
  into the only cleanup mechanism. A failed cleanup is surfaced.
- Outputs are untrusted data. The verifier recomputes every supplied output, requires the
  supplied set to match the receipt exactly, compares id/path/bytes/mediaType/digest, and
  reports `INCOMPLETE` when bytes are missing.
- Output downloads are streamed and cancelled at `maxOutputBytes`; `Content-Length` over the
  limit is rejected before the body is read.
- `env` is not a capability model. The Sandcovery adapter denies every variable by default and
  forwards only names in `allowedEnv`.
- The JSONL ledger serializes `record()` calls process-wide for the same normalized path. It is
  not a cross-process lock and not tamper-evident.
- Ambiguous creates and unconfirmed teardowns are persisted in a bounded lifecycle state machine;
  `cleanup_confirmed`, `cleanup_unknown` and `cleanup_failed` are distinct states. State is shared
  by all store instances for the same normalized path in one process; a reconciliation pass claims
  a bounded lease before calling the provider.
- Provider metadata (`provider`, `slug`, `attempts`, cost) is operational evidence, not proof.

## Quickstart

```bash
bun install
bun run check
```

The unit suite includes a mocked Sandcovery adapter and a fake execution adapter. Live tests are
opt-in:

```bash
SANDCOVERY_API_KEY="$(cat ~/.config/sandcovery.key)" bun run test:e2e
```

The live test creates an `e2b/2x4` sandbox with `egress: deny_all`, runs a bounded command,
collects two output files, verifies the receipt, and destroys the sandbox. It skips when
`SANDCOVERY_API_KEY` is not set.

## Contract sketch

```ts
const request: ExecutionRequest = {
  ferVersion: '0.1',
  executionId: 'exec-...',
  taskId: 'task-...',
  policyVersion: 'fer-poc-0',
  inputs: [{ id: 'input:repo', path: '/tmp/fer/input.txt', digest: 'sha256:...', bytes: 17, mediaType: 'text/plain' }],
  command: 'cat /tmp/fer/input.txt',
  cwd: '/tmp/fer',
  limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65536 },
  egress: { mode: 'deny_all' },
  placement: { slug: 'e2b/2x4' },
  expectedOutput: { paths: ['/tmp/fer/out.txt'] },
}
```

The receipt binds the execution to the request and records the provider's result, cost and
producer claims. FER artifact digests are plain SHA-256; PAP export re-hashes under PAP's
domain-separated identities.

## Verification boundaries

`verifyExecution(request, receipt, artifacts)` returns `PASS`, `FAIL` or `INCOMPLETE` with named
checks and limitations. It does not return a single `verified` boolean.

It checks:

- `fer.check.task-binding/1`
- `fer.check.input-digest/1`
- `fer.check.output-digest/1`
- `fer.check.egress-policy/1`
- `fer.check.lifecycle/1`
- `fer.check.output-bounds/1`
- `fer.check.producer-claims/1`

`fer.check.egress-policy/1` compares the requested policy with the policy the provider reports.
It is a consistency check, not proof of enforcement. Egress evidence has four distinct layers:

1. policy requested by FER;
2. policy reported by the provider;
3. policy independently probed in a test;
4. policy independently attested.

FER currently verifies layer 1 against layer 2 and can record a layer-3 probe; it does not provide
layer 4. Layer 3 is an application-level probe: a request sent with no reply is `denied`; a
completed handshake is evidence of nothing. See
[docs/mvp/m2b-layer3-probe-semantics.md](docs/mvp/m2b-layer3-probe-semantics.md) for what each
layer proves and does not prove. FER always reports limitations for provider claims, semantic
correctness, isolation and egress enforcement. A `PASS` means the packaged facts are internally
consistent, not that the execution was correct or safe.

## Network requirements

Some access networks freeze a long-lived connection to Cloudflare (where the provider API runs)
after about 16 KB. The client sends every request on its own connection, ends a download attempt
that stops receiving bytes, and resumes it with `Range` on a fresh connection, so a run is not
carried by one frozen connection. That makes the failure survivable, not absent: on such a network
a large artifact may need several resumptions, and an artifact whose close never arrives is only
accepted when every declared byte did arrive.

Publishing and collecting large artifacts from inside such a network is therefore not a supported
path. Run the FER executor on a host outside it, and treat the simulation in
`tests/mvp/m2b-provider.spec.ts` (a local server that freezes each connection after ~16 KB) as the
covered case rather than a promise about every network.

## Relationship to the federation

- [RFC #46](https://github.com/agent-federation/.github/issues/46) defines the FER direction.
- **PAP is an evidence envelope, not the FER runtime contract.** A real E2B Stage 0 receipt was
  packaged as PAP v0.1 and verified with `@agent-federation/pap-verifier@0.1.0`:
  digest integrity passed, tampering failed, and a custom `pap.check.fer-execution/1` was
  `UNSUPPORTED`. See [docs/pap-mapping.md](docs/pap-mapping.md).
- UIA identity is intentionally not a dependency. FER IDs are opaque strings; a UIA mapping can be
  added when UIA reaches a stable release.
- The boundary gate before any DSH integration is in
  [docs/architecture-gate.md](docs/architecture-gate.md): FER executes and verifies, DSH decides,
  and provider claims stay claims.
- Provider-lifecycle reconciliation is described in
  [docs/reconciliation.md](docs/reconciliation.md): bounded retries, explicit cleanup states, and
  provider-neutral fake-adapter tests.
- To join the federation, follow the [join path](https://github.com/agent-federation/.github/blob/main/docs/federation/join.md).

## Layout

```text
src/contract.ts          ExecutionRequest, ExecutionReceipt, schemas
src/adapter.ts           provider-neutral adapter boundary
src/providers/sandcovery.ts
src/run.ts               create → exec → collect → terminate → receipt
src/verifier.ts          FER checks and limitations
src/ledger.ts            JSONL ledger
src/lifecycle.ts         bounded provider-lifecycle reconciliation
src/testing/fake-adapter.ts  provider-neutral fake adapter
tests/                   unit, mock and opt-in E2B end-to-end tests
docs/pap-mapping.md      FER evidence → PAP v0.1 mapping and Spike A results
docs/reconciliation.md   lifecycle state machine and cleanup states
```

## Non-goals

- A federation-wide execution standard or a released SDK.
- A general-purpose job scheduler, persistent agent runtime, or worker marketplace.
- Provider attestation, semantic correctness, or authorization.
- Moving the DSH coordinator into a sandbox.
- Treating a PAP `PASS` as proof that an execution was correct.