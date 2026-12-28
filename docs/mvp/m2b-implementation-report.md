# M2b implementation report — Sandcovery provider wrapper

**Status:** implementation GO for the wrapper only. No live Sandcovery call, no key, no VM, no
spend, no deployment and no Worker run was performed or authorized by this change.

**Baseline:** `agent-federation/fer-poc` `main` @ `ac28e6f` (M2b decision record merged).

**Documents used:** `docs/mvp/m2b-boundaries.md`, `docs/mvp/m2b-experiment-run-sheet.md`,
`docs/mvp/m2b-api-compatibility.md` and `docs/mvp/m2b-decisions.md`. The implementation follows the
recorded decisions: O-3 (`destroyed`/`expired` confirm, `gone` unknown), O-4
(`recoverBy: unsupported`, idempotency header still sent) and O-5 (`destroying` stops immediately as
unknown, preserving the resource id and `expires_at`).

## 1. What was added

| File | Purpose |
| --- | --- |
| `src/mvp/m2b/errors.ts` | Config/secret/API/artifact/exec errors, create-error evidence types, bounded text |
| `src/mvp/m2b/types.ts` | Narrow untrusted wire schemas: `Sandbox`, `SandboxCost`, egress echo, `ExecResult`, file list |
| `src/mvp/m2b/paths.ts` | Sandbox-path validation: absolute, normalized, no `.`/`..`, NUL or trailing slash |
| `src/mvp/m2b/secrets.ts` | `SecretSource` for a `0400` file or inherited FD; mode/type validation; no key in messages |
| `src/mvp/m2b/client.ts` | Thin HTTP client: pinned base URL, bearer from `SecretSource`, one signal per call, typed errors, key redaction |
| `src/mvp/m2b/sandcovery-provider.ts` | `SandcoveryProvider implements ExecutionProvider` |
| `src/mvp/m2b/config.ts` | Explicit live flag, trusted slug/optional-image/key-source config, Sandcovery-only live registry |
| `src/mvp/m2b/index.ts` | M2b surface (not re-exported from `src/mvp/index.ts` or `src/index.ts`) |
| `src/mvp/m2b/cli.ts` | Live process entry point: config → registry → `runM2a`; no fake provider, fail-closed before any call |
| `tests/mvp/m2b-fixtures.ts` | Fake fetch/router, runtime-only secret sentinel, request/sandbox fixtures |
| `tests/mvp/m2b-secrets.spec.ts` | `0400`/`0600`/FD custody, exactly-one-source, header-injection rejection |
| `tests/mvp/m2b-client.spec.ts` | Pinned URL, auth, idempotency header, typed status/code, redaction, per-call signal, timeout, malformed JSON |
| `tests/mvp/m2b-config.spec.ts` | No defaults, fake/unknown provider fail closed, live flag, required fields, no `SANDCOVERY_API_KEY` |
| `tests/mvp/m2b-provider.spec.ts` | Create/exec/collect/terminate behaviour and the negative matrix |

No existing file was modified. `src/contract.ts`, `src/adapter.ts`, the v0.1 runtime, G7 and M1/M2a
behavior are untouched.

## 2. Design summary

**Key custody.** The key value enters only through `SecretSource.read()`. A file is opened first and
validated through the opened descriptor (regular file, mode exactly `0400`); an inherited FD is
validated with `fstat` (regular file must be `0400`; directory, TTY, FIFO and socket refused, so a
read cannot block forever). The value is never read
from an environment variable, never placed in argv, and never appears in `describe()`, an error, a
receipt or a request body. It is used only in the `Authorization` header.

**Client.** `SandcoveryClient` owns the pinned
`https://www.sandcovery.com/api/v1` base, builds a fresh `AbortController` per call (caller signal +
client deadline), and throws `SandcoveryApiError` with `status` and `providerCode`. Provider error
text is bounded and the key is replaced with `[redacted]` before it is stored. Redirects are
refused (`redirect: "error"`), keeping the pinned origin explicit, and JSON bodies are read with a
running cap instead of being buffered whole.

**Provider.** `SandcoveryProvider` declares
`{id: "sandcovery", termination: "provider-status", cost: "provider-reported", recoverBy: "unsupported"}`.
It sends `egress: {mode: "deny_all"}` explicitly, `ttl_seconds` from the request, and the slug from
trusted configuration. An image is sent only when configured; omitting it uses the provider default
(E2B rejects custom images). It refuses an `executionId` that is not a legal `Idempotency-Key`
(`[A-Za-z0-9_.:-]{1,255}`) before the call, and refuses an exec result whose stdout+stderr exceeds
the request's `maxOutputBytes` (there is no truncation flag in the frozen `ExecResult`). It verifies and uploads inputs, waits boundedly for `running`, checks
the egress echo, and always attempts an independent-deadline `DELETE` when a create fails after a
sandbox id is known. A failed create with unconfirmed cleanup is an `M2bAmbiguousCreateError`
(subclass of the frozen `AmbiguousCreateError`), so the runner records `cleanup_unknown` rather
than claiming nothing was created.

**Termination classification** (`terminateResource`):

| Provider observation | Result |
| --- | --- |
| `status: destroyed` + documented `end_reason: destroyed` or `expired` | `confirmed` / `provider-destroyed` |
| `status: destroyed` + `gone`, null or any other end reason | `unknown` / `no-response` |
| `status: destroying`, `running`, `paused`, `creating` or `failed` | `unknown` / `no-response` |
| HTTP 404 | `unknown` / `ambiguous-404` |
| HTTP 408/409, 5xx, transport loss, timeout | `unknown` / `no-response` |
| Explicit 4xx refusal (e.g. 400/401/403/422/429) | `failed` / `provider-refused` |
| Malformed 2xx body | `unknown` / `no-response` |

The `destroyed` check reads the provider's documented enum members exactly; it never infers
cleanup from a free-form `endReason`, an HTTP status alone, or an exception-free call. Unknown and
failed details carry the resource id and `expires_at` residual.

## 3. M2B-01 … M2B-11 mapping

| Row | Covered by this change | Remaining (PRE-FLIGHT / live only) |
| --- | --- | --- |
| **M2B-01** | Key custody code: `0400` file/FD validation, path/FD only in config, no key in argv/env/log/error. Tests: `m2b-secrets.spec.ts`, `m2b-config.spec.ts` ("never a key source"). | Disposable VM, DSH-free host, `0700`/`0600` evidence permissions, key issuance/revocation, secret scan: operator procedure. **PRE-FLIGHT.** |
| **M2B-02** | `loadSandcoveryLiveConfig`: explicit `FER_MVP_PROVIDER=sandcovery` + `FER_MVP_LIVE=1`; fake and unknown providers fail closed; live registry contains Sandcovery only. Tests: `m2b-config.spec.ts`. | Live environment confirmation on the VM. |
| **M2B-03** | Create → exec → collect → typed terminate implemented against documented shapes; one sandbox per `executionId`; no retry/recovery. Tests: `m2b-provider.spec.ts`. | Actual one-sandbox live execution and receipt/workload/termination/usage schema validation. **PRE-FLIGHT / live.** |
| **M2B-04** | `deny_all` is always sent explicitly and the echoed policy is checked before exec. Test: egress echo mismatch. | In-sandbox probe, `EGRESS_BLOCKED` classification, DNS/metadata/layer-3 limitations. **Live only.** |
| **M2B-05** | The operator spend cap is required trusted config (no default) and is recorded, never enforced by FER; FER makes no overspend claim. Tests: cap required, invalid cap refused. | Verify the key's pre-run limit and source (provider-enforced vs operator-only), record post-run provider estimate. **PRE-FLIGHT.** |
| **M2B-06** | Full termination matrix implemented and unit-tested: 404/timeout/5xx/refusal/`destroying`/`gone`/other; 404 never becomes confirmed; id and `expires_at` preserved. | A live destruction observation. **PRE-FLIGHT / live.** |
| **M2B-07** | Streaming `maxBytes` guard, `GET /files` size cross-check (exact or same-directory only), recomputed bytes/SHA-256, traversal rejection, tamper/truncation rejection, and an exec result bound before return. Tests: `m2b-provider.spec.ts` collect/exec cases. | Live artifact plus a full evidence-pack secret scan. **PRE-FLIGHT.** |
| **M2B-08** | Negative matrix unit-tested with fake HTTP responses; no network, no key, no second sandbox. | Nothing live is required or authorized. |
| **M2B-09** | Provider metadata (id, expiry, cost, attempts, termination) is preserved for the evidence assembler. | Evidence-pack assembly, fingerprint, exact reproduction command and live-observed classification. **PRE-FLIGHT / live.** |
| **M2B-10** | Wrapper validates egress mode, placement, image, `Idempotency-Key` charset and input bytes before any provider call. Tests: non-`deny_all`, placement mismatch and illegal execution id leave zero calls. | Ingress ordering itself remains the unchanged M2a runner; live rejection evidence. **PRE-FLIGHT.** |
| **M2B-11** | One `AbortSignal` per HTTP call with a client deadline; bounded create wait; independent cleanup deadline. Tests: client timeout, terminate timeout, create timeout. | The runner's overall execution deadline is unchanged M2a behavior; a non-cooperative live provider call. **PRE-FLIGHT / live.** |

## 4. Required negative matrix

| Required case | Test |
| --- | --- |
| DELETE 404 | `terminate > HTTP 404 is ambiguous and preserves the resource id and expiry` |
| Timeout | `terminate > a timeout is inconclusive`; `client > the per-call deadline aborts a hanging request` |
| Inconclusive 5xx | `terminate > HTTP 500 is inconclusive`; `HTTP 503 unavailable is inconclusive` |
| Explicit refusal | `terminate > an explicit 403 refusal is a failed cleanup`; `exec > a 422 means no execution` |
| Ambiguous create | `create > a 503 unavailable is an ambiguous create`; `a 409 conflict stays ambiguous` |
| Timeout after successful create | `create > a timeout after a successful create preserves id/expires and an ambiguous 404 cleanup`; `... with confirmed cleanup is a definite failure` |
| `destroying` → unknown | `terminate > a destroying record stays unknown` |
| `gone` → unknown | `terminate > a destroyed record with end_reason gone stays unknown` |
| Truncated download | `collect > rejects a body shorter than its declared content-length`; `... shorter than the size reported by GET /files` |
| Egress echo mismatch | `create > an egress echo mismatch fails the create and tears the sandbox down` |
| Idempotency header | `create > sends explicit deny_all, TTL, slug, image and the execution id as idempotency key` |
| Provider-default image | `create > omits image when the trusted configuration selects the provider default` |
| Live CLI fail-closed | `cli > a missing live configuration fails closed before reading a frame`; `cli > an unknown provider fails closed` |
| Key not leaked into error text | `client > provider error text is redacted ...`; `terminate > the key never appears in a termination detail` |

## 5. Test commands and results

```text
$ bun run check
274 pass, 2 skip, 0 fail  (850 expect() calls, 23 files)

$ bun test tests/mvp/m2b*
64 pass, 0 fail          (142 expect() calls, 4 files)
```

The two skips are the pre-existing opt-in live Sandcovery E2E tests, which require a key and were
not run. No M2b test opens a socket: every HTTP interaction goes through an injected fake fetch.

## 6. Explicit limitations

- **Download truncation** is detectable only from `Content-Length` or the optional `GET /files`
  `size_bytes`. A provider that silently caps a chunked body without either is undetectable here
  (documented U-5).
- **Exec output truncation upstream** is not detectable from `ExecResult`, which has no truncation
  flag (documented L-9/U-6). Locally, an over-bound stdout+stderr is refused rather than truncating.
- **`GET /files`** is a best-effort cross-check; an unavailable or unparsable listing means "size
  unknown", not "zero".
- **Network cutoff (~16 KB)** — some access networks freeze a long-lived connection to Cloudflare
  after about 16 KB: the socket stays open and nothing arrives, so no error ever surfaces. Every
  request now runs on its own connection (`keepalive: false`, `Connection: close`), a download
  attempt that receives nothing for `collectionAttemptTimeoutMs` is ended and retried, and the
  bytes it received are resumed with `Range` (fer-poc#66). This makes the failure survivable, not
  absent: an artifact may need several resumptions, and a body is accepted without a close only
  when every declared byte arrived. Publishing and collecting large artifacts from inside such a
  network is **not a supported path** — run the FER executor on a host outside it. The case is
  exercised only by the local simulation in `tests/mvp/m2b-provider.spec.ts`; no live run against
  such a network was performed.
- **Spend** is recorded, never enforced by FER; `estimated_micro_usd` is a provider estimate, not an
  invoice.
- **`inspect`** is a read view, not a teardown classification; `paused`/`destroying` are not mapped
  to `failed`.
- **The key is not confidential from same-UID processes on the VM** (M2b boundary §6). The
  open-then-fstat check on a key file narrows but does not eliminate a same-UID symlink/chmod race;
  that residual is inside the same-UID limitation, not a guarantee.

## 7. Non-goals

No live call, key, VM, spend or deployment. No O-1 preflight, M3/M4, reconciliation, scheduler,
retry or multi-provider routing. No change to `src/contract.ts`, `src/adapter.ts`, the v0.1 runtime,
G7, M1/M2a behavior or the M2a acceptance manifest.
