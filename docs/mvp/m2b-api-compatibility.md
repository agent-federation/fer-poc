# M2b Sandcovery API contract reconnaissance

**Status:** documentation and research only. This report makes no live Sandcovery call, reads or
requests no credential, creates no sandbox and changes no code. It does not reinterpret or weaken
[`docs/mvp/m2b-boundaries.md`](m2b-boundaries.md); where it recommends a reading, it says so.

**Baseline:** `agent-federation/fer-poc` `main` @ `f4c4681` (M2b run sheet merged; the boundaries are `docs/mvp/m2b-boundaries.md` at `186fd73`).

**Sources checked:** 2026-12-22, retrieved 13:38–13:43 UTC. Sandcovery's documentation is
unversioned and changes in place, so the fingerprints below identify exactly what was read: the
SHA-256 of the UTF-8 response body as served, with no normalization. They are fetch-time only and
must be re-checked before the live run. A different hash means the living document changed
upstream, not that this snapshot was wrong.

| Snapshot | Fingerprint |
| --- | --- |
| `https://www.sandcovery.com/openapi.json` (OpenAPI 3.1, `info.version: "1"`) | sha256 `0cec94de890a9c1d3233e371c210c96b3a21db3b1971d342fa380c09496805a3` |
| `https://www.sandcovery.com/llms-full.txt` (all docs pages in one file) | sha256 `6aef40dd6cbdcae315f2f52f8bc7af54d10092299230f9d634b0893468a428ea` |

---

## 1. Method and source classification

I inspected the official API definition (`openapi.json`), the official documentation pages
(`/docs/sandboxes`, `/docs/errors`, `/docs/keys`, `/docs/billing`, `/docs/api`, `/docs/quickstart`),
the published SDK readmes, and the existing FER adapter
(`src/providers/sandcovery.ts`). No Sandcovery endpoint was called and no key was used.

Source register used throughout:

| Tag | Source |
| --- | --- |
| `[OAS]` | `https://www.sandcovery.com/openapi.json`, addressed by path, operation and schema |
| `[SBX]` | `https://www.sandcovery.com/docs/sandboxes`, by section |
| `[ERR]` | `https://www.sandcovery.com/docs/errors`, by section |
| `[KEYS]` | `https://www.sandcovery.com/docs/keys`, by section |
| `[BILL]` | `https://www.sandcovery.com/docs/billing`, by section |
| `[API]` | `https://www.sandcovery.com/docs/api`, by section |
| `[QS]` | `https://www.sandcovery.com/docs/quickstart`, by section |
| `[NPM]` | `https://www.npmjs.com/package/@sandcovery/sdk` (readme) |
| `[REPO]` | This repository, `path:line` |

Every finding carries one class:

- **GUARANTEE** — an explicit promise the provider documentation makes.
- **DOCUMENTED** — described API behaviour, but not stated as a promise.
- **OBSERVED** — how the existing adapter or the recorded E2E experiment behaves.
- **UNKNOWN** — not documented; an unresolved assumption. Never filled in by inference.

---

## 2. Verdict

The M2b provider wrapper is implementable against documented Sandcovery behaviour without guessing
about the core lifecycle. Create, exec, file upload/download and DELETE all have documented request
and response shapes, and the termination outcomes M2b needs to distinguish are representable from
the documented response:

- a `DELETE` 200 whose sandbox record has `status: "destroyed"` is the documented confirmation of
  destruction (`end_reason: destroyed` or `expired`; `gone` needs an owner ruling);
- `DELETE` 404 is documented as "doesn't exist or isn't yours", which supports the mandatory
  `ambiguous-404` classification;
- 502/503 and transport loss are documented as inconclusive ("check whether it took effect").

Three live-run items are **not fully settled by documentation alone** and need owner decisions
(§6): pre-run verification of the key's spend limit, provider-specific artifact/output caps and
`deny_all` support for whichever provider the run is routed to, and the image/toolchain that
provides `sh`, `sha256sum` and `curl` (O-6). None blocks writing the wrapper; all three block
live-run authorization under M2B-05, M2B-04/M2B-07 and O-6.

Nothing in the documented contract requires weakening `deny_all`, a frozen cap, or a frozen schema.

---

## 3. Compatibility matrix

### 3.1 Sandbox creation, execution, artifact collection, termination

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| L-1 | Create is `POST /api/v1/sandboxes` with a JSON `CreateSandboxRequest` (`slug`, `slugs`, `ttl_seconds`, `egress`, `image`, `env`, `provider`, ...), answering 201 with a `Sandbox`. | `[OAS]` `paths./api/v1/sandboxes.post`; `[SBX]` §One Spec for Every Provider | DOCUMENTED | Send `slug`/`ttl_seconds`/`egress`; upload inputs through the files API. | Yes |
| L-2 | A fresh sandbox may be `creating`: `provider`, `provider_sandbox_id`, `slug` and `started_at` are null until a provider starts it. The status set is `creating`, `running`, `paused`, `destroying`, `destroyed`, `failed`. | `[OAS]` `POST /sandboxes` 201 description; `components.schemas.Sandbox`; `SandboxStatus` | DOCUMENTED | Bounded wait for `running` before exec; preserve the sandbox id from the first response. | Yes |
| L-3 | Exec is `POST /api/v1/sandboxes/{id}/exec` with `ExecRequest` (`command` required; `cwd`, `env`, `timeout_seconds` optional) answering `ExecResult` `{exit_code, stdout, stderr, duration_ms}`. A non-zero exit code is still a successful answer. | `[OAS]` `paths./api/v1/sandboxes/{sandbox_id}/exec.post`, `components.schemas.ExecRequest`, `ExecResult`; `[SBX]` §Commands | DOCUMENTED | Direct mapping to FER `ExecResult`; never treat a non-zero exit as an adapter failure. | Yes |
| L-4 | `timeout_seconds` kills the command, "usually with exit code 137 and its output so far". A timeout past the provider's limit answers 422 `unsupported` and does not run. | `[SBX]` §Commands; `[OAS]` `ExecRequest.timeout_seconds` | DOCUMENTED | A provider-side kill is indistinguishable from a command that exited 137; do not infer `timed_out` from the exit code. A 422 means no execution. Record the limitation. | Yes, with limitation |
| L-5 | Input upload is `PUT /files/content?path=...` with an octet-stream body: at most 32 MiB without `Content-Length` and 100 MiB with it, else 413; a provider file limit answers 422. | `[OAS]` `paths./api/v1/sandboxes/{sandbox_id}/files/content.put`; `[SBX]` §Operations | DOCUMENTED | FER inputs are capped at 64 KiB total (`[REPO]` `src/mvp/version.ts:22-30`), far below the cap. | Yes |
| L-6 | Artifact download is `GET /files/content?path=...`; many providers cap a download and either answer 422 with the limit or cut the body short. There is no provider digest. `GET /files` lists `FileEntry.size_bytes` (nullable). | `[OAS]` `paths./api/v1/sandboxes/{sandbox_id}/files/content.get`, `components.schemas.FileEntry`; `[SBX]` §Operations | DOCUMENTED | Recompute size and SHA-256 in FER; optionally list the directory first and compare `size_bytes`; record that a short body is a provider cap, not a FER limit. | Yes, with limitation |
| L-7 | Termination is `DELETE /api/v1/sandboxes/{id}`, answering 200 with a `Sandbox`; "Destroys the sandbox and returns it. Repeating it changes nothing." Other documented answers are 400, 401, 403, 404, 413, 502 and 503. | `[OAS]` `paths./api/v1/sandboxes/{sandbox_id}.delete` | DOCUMENTED | Classify the returned record, not the HTTP status alone (§3.2). | Yes |
| L-8 | File calls need a running sandbox; a non-running one answers 409 `conflict`. | `[OAS]` files operations 409 description; `[ERR]` error table | DOCUMENTED | Collect artifacts before terminating; partial evidence otherwise. | Yes |
| L-9 | Exec output can be capped by the provider with no truncation flag in `ExecResult`; published caps differ by provider (e.g. 1 MiB per stream on some). | `[OAS]` `ExecResult` has only four fields; `[SBX]` provider pages | UNKNOWN for the routed provider | Keep live output small; the wrapper cannot detect truncation. Record as a limitation. | Yes, with limitation |
| L-10 | Create accepts an OCI `image`, but the docs do not guarantee `sh`, coreutils `sha256sum` or `curl` in a provider's default image. The run sheet's command assumes all three. | `[OAS]` `CreateSandboxRequest.image`; `docs/mvp/m2b-experiment-run-sheet.md` §2 | UNKNOWN | Pin an image/provider whose base provides the tools, or revise the probe; record the image name/digest in the evidence pack (§6 O-6). | Yes, subject to O-6 |

### 3.2 DELETE response semantics (404, asynchronous deletion, ambiguous outcomes)

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| D-1 | A 200 DELETE response is a `Sandbox` union member. Only the `destroyed` branch confirms destruction; `failed` is terminal but not destroyed. The `destroyed` branch has `end_reason` one of `destroyed` (by a call), `expired` (at TTL) or `gone` (from the provider). | `[OAS]` `components.schemas.Sandbox` (`status: destroyed`) | DOCUMENTED | `status === "destroyed"` is the documented destruction confirmation. `expired` is also a documented end at TTL. | Yes |
| D-2 | DELETE can return the `destroying` branch (`end_reason: null`, `ended_at: null`). Whether DELETE ever returns before destruction completes is not stated. | `[OAS]` `Sandbox` (`status: destroying`), `DELETE` 200 description | UNKNOWN (shape documented, timing not) | A 200 with `destroying` must be `unknown`/`no-response`, never `confirmed`. | Yes |
| D-3 | DELETE 404 means "The resource doesn't exist or isn't yours" — it does not say "already destroyed". | `[OAS]` DELETE 404; `components.schemas.NotFoundError`; `[ERR]` `404 not_found` | DOCUMENTED | Must be `unknown`/`ambiguous-404`, exactly as M2B-06 requires. | Yes |
| D-4 | DELETE 502 is "The sandbox's provider failed the call"; 503 is "The call was cut off. Check whether it took effect"; a transport error or client timeout has the same ambiguity. | `[OAS]` DELETE 502/503; `[ERR]` `502 provider_error`, `503 unavailable` | DOCUMENTED | All are `unknown`/`no-response`, not `failed` and never `confirmed`. | Yes |
| D-5 | A 200 with `failed` (`end_reason: create_failed`), or with `running`/`paused`/`destroying`, is not a destruction confirmation. | `[OAS]` `Sandbox` (`status: failed`, `destroying`, `running`, `paused`) | DOCUMENTED | `unknown` until a `destroyed` record or TTL expiry is evidenced. | Yes |
| D-6 | Whether a destroyed record can still be read by `GET /sandboxes/{id}` afterwards, and for how long, is not documented. Only the create idempotency retry is documented to answer a sandbox "even failed or destroyed". One framework guide says "the record stays", but that is not the API reference. | `[OAS]` create `idempotency-key` parameter; `[SBX]` §Idempotent Creates | UNKNOWN | Do not rely on a post-404 GET. Preserve `expires_at` and the id from the last successful response for the M2b boundaries §10 protocol. | Yes |
| D-7 | 400, 401, 403, 409, 413, 422 and 429 are documented refusals or conflicts (not all of them on the DELETE operation itself); none confirms destruction. | `[OAS]` DELETE responses; `[ERR]` error table | DOCUMENTED | Explicit refusal → `failed`/`provider-refused` (M2b §4.4); 409 stays inconclusive. | Yes |
| D-8 | The existing adapter maps any DELETE 404 to `{state: "completed", endReason: "already_destroyed"}`. | `[REPO]` `src/providers/sandcovery.ts:386`; also `docs/audit-01.md` A-04 | OBSERVED | Contradicts M2b §4.4 and M2B-06. The M2b wrapper must not reuse this mapping. | Must not reuse |
| D-9 | The existing adapter maps a 200 with any non-`destroyed` status to `failed`. | `[REPO]` `src/providers/sandcovery.ts:378` | OBSERVED | `destroying` is inconclusive, not failed; classify it `unknown`. | Must not reuse |

### 3.3 Provider-reported cost fields, units, precision, availability

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| C-1 | Every `Sandbox` branch requires `cost: SandboxCost` with `estimated_micro_usd`, `hourly_micro_usd` and `rate_card_version`. Money is integer micro-dollars (1,000,000 = 1 USD). | `[OAS]` `components.schemas.SandboxCost`; `info.description` | DOCUMENTED | Map all three fields. The existing local type under-declares them (`[REPO]` `src/providers/sandcovery.ts:47`). | Yes |
| C-2 | `estimated_micro_usd` is "Estimated list-price cost so far", at list price, with a monthly plan spread over 730 hours. The provider's own bill is authoritative. | `[OAS]` `SandboxCost`; `[SBX]` §Estimated Cost; `[BILL]` §What You Pay | DOCUMENTED | Label it a provider-reported estimate, never an invoice or a hard spend measure. | Yes |
| C-3 | Per-key spend limit is "A cap on the list-price cost of the key's sandboxes, on your own provider accounts too", with a day/week/month/total window. A create whose full TTL would pass it answers 402 `spend_limit_reached` with `limit_micro_usd`, `spent_micro_usd`, `resets_at`. | `[OAS]` `components.schemas.SpendLimit`, `Key.spend_limit`; `[KEYS]` §API Keys; `[ERR]` 402 | DOCUMENTED | This is the provider-enforced cap M2B-05 asks to name. It bounds the list-price estimate, not necessarily the provider's invoice. | Yes, subject to §6 O-1 |
| C-4 | `GET /usage` (estimated list-price usage per day) and `GET /usage/live` (live sandboxes, hourly and accrued cost) require a **management key or session**, not an API key. | `[OAS]` `paths./api/v1/usage.get` and `/api/v1/usage/live.get`, `security` | DOCUMENTED | The M2b dedicated API key cannot read them; post-run spend evidence from the sandbox record is the only in-scope source unless the owner authorizes a management key. | Decision needed |
| C-5 | `POST /estimates` prices a spec per candidate without creating, charging or holding anything. | `[OAS]` `paths./api/v1/estimates.post` | DOCUMENTED | Can record a pre-run planned cost, but does not reveal the key's spend limit. | Yes |
| C-6 | Rounding of the estimate against the final invoice, and the lag before `estimated_micro_usd` reflects the destroyed sandbox, are not documented. | `[OAS]` `SandboxCost` | UNKNOWN | Record the estimate with its timestamp and unit; make no reconciliation claim. | Yes |

### 3.4 Sandbox TTL and automatic expiration

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| T-1 | `ttl_seconds` is 60 to 86400, default 3600, possibly lowered by the API key or the named provider. This exactly matches FER's frozen range. | `[SBX]` §One Spec for Every Provider; `[OAS]` `CreateSandboxRequest.ttl_seconds`; `[REPO]` `src/contract.ts:35` | DOCUMENTED | Pass the request TTL; a lower key/provider cap is an operator configuration check. | Yes |
| T-2 | Every `Sandbox` branch carries `expires_at`; pausing does not move it. | `[OAS]` `components.schemas.Sandbox`; DELETE 200 description; `[SBX]` §Guaranteed Teardown | DOCUMENTED | The TTL residual for the M2b boundaries §10 cleanup-unknown protocol is available from the last successful response. | Yes |
| T-3 | "Sandcovery destroys each sandbox when its TTL ends, even if your client crashed." | `[SBX]` §Guaranteed Teardown; `[OAS]` `POST /sandboxes` 201 and `GET /sandboxes/{id}` 200 descriptions | GUARANTEE | TTL is the backstop for `cleanup_unknown`; it is a provider report, not attestation of the underlying resource. | Yes |
| T-4 | A sandbox that reaches its TTL records `end_reason: expired`. | `[OAS]` `Sandbox` (`status: destroyed`) | DOCUMENTED | Treat `expired` as a documented end, alongside `destroyed`. | Yes |
| T-5 | The exact lag between `expires_at` and actual provider destruction is not documented. | `[OAS]` `Sandbox`; `[SBX]` §Guaranteed Teardown | UNKNOWN | Record `expires_at` as the declared bound, not as an observed destruction time. | Yes |
| T-6 | Extend moves the TTL later (`POST /sandboxes/{id}/extend`), bounded by the key and provider. M2b does not need it. | `[SBX]` §Extending the TTL | DOCUMENTED | Out of M2b scope. | n/a |

### 3.5 Idempotency and ambiguous create outcomes

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| I-1 | Create accepts an optional `Idempotency-Key` header (1 to 255 chars). Repeating it with the same body and caller "answers the first sandbox as it is now, even failed or destroyed, and creates no second one. With another body, it answers 409." | `[OAS]` `POST /sandboxes` parameter `idempotency-key`; `[SBX]` §Idempotent Creates | DOCUMENTED | Send `executionId` as the key. This is the documented recovery primitive, but M2b itself implements no recovery. | Yes |
| I-2 | How long an idempotency record is retained is not documented. | `[OAS]` `POST /sandboxes` parameter `idempotency-key`; `[SBX]` §Idempotent Creates (no retention stated) | UNKNOWN | Do not promise recovery after an arbitrary delay; M2b covers ambiguous create by unit test only. | Yes, as a limitation |
| I-3 | The OpenAPI documents only 201 for create. A replay's HTTP status is not promised; the recorded E2E experiment observed 201 both times. | `[OAS]` `POST /sandboxes` responses; `[REPO]` `tests/sandcovery.idempotency.e2e.test.ts`; `docs/reconciliation.md` §Sandcovery idempotency experiment | OBSERVED | Accept any 2xx carrying a sandbox id; do not require 201. | Yes |
| I-4 | 500 `internal` and 503 `unavailable` explicitly say to check whether the call took effect; 502 `provider_error` and a client-side timeout carry the same ambiguity. 500 appears in `[ERR]` but not in the create operation's OpenAPI response list, so the list is not exhaustive. | `[ERR]` error table; `[OAS]` `POST /sandboxes` responses | DOCUMENTED | Classify these as ambiguous create: never claim nothing was created, never start a second sandbox. | Yes |
| I-5 | The same 503 status can be `no_provider_available` (no sandbox) or `unavailable` (unknown); the JSON `error` code distinguishes them. | `[OAS]` `POST /sandboxes` 503 `anyOf`; `[ERR]` | DOCUMENTED | Classify by `error` code as well as status, and stay conservative when the body is lost. | Yes |
| I-6 | 409 `conflict` can mean the idempotency key was reused with another body (a first sandbox may exist) or `no_provider_credential`. | `[OAS]` `ConflictError`; `[SBX]` §Idempotent Creates | DOCUMENTED | Not proof that nothing exists; treat as ambiguous for resource existence if the key may have been used before. | Yes |
| I-7 | No server-side create timeout is documented. | `[OAS]` `paths./api/v1/sandboxes.post` (no timeout parameter or response described) | UNKNOWN | The runner-side deadline is the only bound; a create timeout is ambiguous. | Yes (M2B-11) |
| I-8 | The capability descriptor can declare `recoverBy: 'idempotency-key'`, but M2b has no M4 recovery path. | `[REPO]` `src/mvp/termination.ts:67-84` | Decision | Recommend declaring `unsupported` while still sending the header; ratify in §6. | Decision |

### 3.6 Authentication compatible with the M2b secret-handling boundary

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| A-1 | Auth is `Authorization: Bearer <api key>` (keys start with `ak_`). The SDKs and CLI read `SANDCOVERY_API_KEY` from the environment. | `[KEYS]` §API Keys; `[OAS]` `components.securitySchemes.apiKey` | DOCUMENTED | The wrapper must accept the key from a `0400` file or inherited FD and set the header itself; it must not use the SDK's environment default. | Yes |
| A-2 | Other documented auth is the dashboard session cookie and management keys; management keys cannot reach a sandbox. | `[OAS]` `securitySchemes.session`, `managementKey`; `[KEYS]` §Management Keys | DOCUMENTED | Not used in M2b. | n/a |
| A-3 | An API key can carry `spend_limit`, `allowed_providers`, `max_concurrent_sandboxes`, `max_ttl_seconds` and `expires_at`. A create or extend past a limit is refused. | `[KEYS]` §API Keys; `[OAS]` `components.schemas.Key` | DOCUMENTED | The live key's limits are part of the pre-run configuration record. | Yes, subject to §6 O-1 |
| A-4 | Revoking a key takes effect within a minute; its sandboxes keep running until destroyed or their TTL ends. | `[OAS]` `paths./api/v1/keys/{key_id}.delete` | DOCUMENTED | Key revocation after the run is not cleanup evidence; terminate first. | Yes |
| A-5 | The key secret is shown once at creation and never returned again. | `[KEYS]` §API Keys; `[OAS]` `CreatedKey` | DOCUMENTED | Custody stays an operator procedure; FER records only a path or FD number. | Yes |
| A-6 | `GET /keys` and `GET /keys/{id}` require a management key or session. `GET /usable-keys` does accept an API key and returns key limits (`spend_limit`, `max_ttl_seconds`, `max_concurrent_sandboxes`, `allowed_providers`), but its description is written for a signed-in session, so what an API key receives is not stated. | `[OAS]` `paths./api/v1/keys.get`, `/api/v1/keys/{key_id}.get`, `/api/v1/usable-keys.get`, `components.schemas.UsableKey` | DOCUMENTED (limits) / UNKNOWN (API-key visibility) | Pre-run limit verification should first try `GET /usable-keys` with the M2b key (read-only, no sandbox) and fall back to operator attestation if it does not return the key's own record (§6 O-1). | Decision needed |

### 3.7 API timeout behaviour, artifact limits, and network policy (`deny_all`)

| ID | Finding | Source | Class | Wrapper impact | M2b? |
| --- | --- | --- | --- | --- | --- |
| X-1 | No HTTP request or response timeout value is documented anywhere in the API definition. The documented failure mode is 503 `unavailable`: "The call was cut off. Check whether it took effect." | `[OAS]` `components.schemas.UnavailableError` (no timeout field in the document); `[ERR]` | UNKNOWN | Per-provider-API deadlines and the overall deadline must be runner-side FER bounds. This is exactly M2b §2.1 and M2B-11; it is not a provider guarantee. | Yes, as designed |
| X-2 | Rate limits exist: 429 `rate_limited` and 429 `concurrency_limit_reached` (with `concurrency_cap`). No `Retry-After` header is documented. | `[ERR]` error table; `[OAS]` `POST /sandboxes` 429 | DOCUMENTED code / UNKNOWN headers | M2b does not retry; surface the refusal. | Yes |
| X-3 | Exec timeout is documented (`timeout_seconds`, killed with output so far), but the provider may have a shorter limit and answer 422. | `[SBX]` §Commands; `[OAS]` `ExecRequest` | DOCUMENTED | Set the FER command timeout; treat 422 as no-execution refusal. | Yes |
| X-4 | JSON request bodies are capped at 1 MiB. Uploads are capped at 32/100 MiB. Download caps are provider-specific and may truncate the body. | `[OAS]` `info.description`, files PUT/GET; `[ERR]` 413 | DOCUMENTED | FER's execute line is capped at 256 KiB (`[REPO]` `src/mvp/version.ts:30`) and inputs at 64 KiB; artifacts are the real risk. | Yes, with limitation |
| X-5 | `egress` is explicit request data (`allow_all`, `deny_all`, `allowlist`), defaults to `allow_all`, and is echoed on the sandbox. A provider that cannot serve the requested mode makes the create fail 422 `unsupported`. | `[OAS]` `CreateSandboxRequest.egress`, `EgressPolicy`, `Sandbox.egress`; `[SBX]` §One Spec for Every Provider | DOCUMENTED | Always send `deny_all` explicitly (M2b already requires it); treat 422 as a refusal; verify the echoed policy equals the request before running. | Yes |
| X-6 | `deny_all` is only available on providers that list it. Enforcement is provider-reported, not attested, and at least one provider documents that its `deny_all` still reaches a specific endpoint (Amazon S3). | `https://www.sandcovery.com/docs/providers/aws-agentcore` (Egress row, in `llms-full.txt`); provider pages summarised in `[SBX]` | DOCUMENTED provider limitation | Consistent with M2b §8: no egress-enforcement claim. Pin a provider that lists `deny_all` for the live run. | Yes, subject to §6 O-2 |
| X-7 | Files and exec output limits are per provider; no generic cap or truncation flag exists. | `[OAS]` `FileEntry`, `ExecResult`; provider pages | UNKNOWN for the routed provider | Record the routed provider's documented caps in the evidence pack; keep the live output small. | Yes, with limitation |

---

## 4. Existing adapter versus the documented contract

These are observations about `src/providers/sandcovery.ts`, not changes to it (M1/M2a stay frozen).
The M2b wrapper is a new `ExecutionProvider`; it must not inherit these behaviours.

| Behaviour | Evidence | Documented contract |
| --- | --- | --- |
| DELETE 404 becomes `completed`/`already_destroyed` | `[REPO]` `src/providers/sandcovery.ts:386` | 404 means "doesn't exist or isn't yours"; must stay ambiguous |
| Non-`destroyed` DELETE 200 becomes `failed` | `[REPO]` `src/providers/sandcovery.ts:378` | `destroying` is inconclusive; `failed` is not a cleanup outcome |
| `inspect()` maps `paused`/`destroying` to `failed` | `[REPO]` `src/providers/sandcovery.ts:335-338` | Both are documented non-failure states |
| Cost type makes `hourly_micro_usd` and `rate_card_version` optional | `[REPO]` `src/providers/sandcovery.ts:47` | `SandboxCost` requires all three |
| Create treats a POST-returned `failed`/`destroyed` sandbox as `create_failed` without preserving it for termination | `[REPO]` `src/providers/sandcovery.ts:230-233`; `docs/audit-01.md` A-03 | The id is known and must be preserved |
| `waitTimeoutMs` defaults to 180 s | `[REPO]` `src/providers/sandcovery.ts:127` | No provider-documented create timeout; this is a local choice |
| DELETE is sent with `Content-Type: application/json` and no body | `[REPO]` `src/providers/sandcovery.ts:244-246` | `[OAS]` marks the DELETE body required, allowing `null` or `{}`; no body is equivalent to `null` in HTTP, so this is minor, not a blocker |

The recorded idempotency experiment (same id and `created_at` on an identical retry) is an observed
provider behaviour, consistent with the now-documented guarantee, not a substitute for it.

---

## 5. UNKNOWN register

Everything below is undecided by documentation. M2b must not fill these gaps with assumptions.

| # | UNKNOWN | Consequence |
| --- | --- | --- |
| U-1 | Whether `DELETE` blocks until destruction, and how often it returns `destroying` | Only a `destroyed` record may be confirmed; `destroying` → unknown |
| U-2 | Retention of destroyed sandbox records and `GET` behaviour after destruction | No post-404 lookup; preserve id/`expires_at` from the last response |
| U-3 | Idempotency-key retention window | Recovery is not guaranteed after an arbitrary delay |
| U-4 | HTTP request/response timeout and server cut-off behaviour | Runner-side deadlines only; a cut-off call is ambiguous |
| U-5 | Download cap for the routed provider and whether a short body is detectable | Cross-check `GET /files` `size_bytes`; record the limitation |
| U-6 | Exec output cap and truncation for the routed provider | Keep output small; no truncation claim |
| U-7 | Lag between `expires_at` and actual destruction | `expires_at` is a declared bound, not an observation |
| U-8 | Rounding and freshness of `estimated_micro_usd` versus the provider invoice | Evidence is an estimate, never a reconciliation |
| U-9 | Whether the routed provider supports `deny_all` at run time | Create can fail 422; pin a provider that lists it |
| U-10 | Whether `end_reason: gone` means the resource is destroyed | Conservative default: unknown |
| U-11 | Whether the routed/pinned image provides `sh`, coreutils `sha256sum` and `curl` | The run-sheet command cannot be assumed to run; O-6 resolves it before the live run |

---

## 6. Owner decisions

### 6.1 Blocking for live-run authorization

| ID | Decision | Why it blocks | Options | Recommendation |
| --- | --- | --- | --- | --- |
| O-1 | How the spend limit is verified before the run, and what post-run spend evidence is accepted | M2B-05 requires verification before the run. `GET /keys` needs a management key or session; `GET /usable-keys` accepts an API key and returns limits, but it is not documented what an API key sees. Post-run `/usage` also needs a management key. | (a) At run start, call `GET /usable-keys` with the M2b key (read-only, creates nothing) and record the returned limits; if absent, operator attestation from the dashboard; (b) authorize a management key for pre/post reads (expands M2b credential scope); (c) accept a 402 at run time as the only proof (does not satisfy "verified before the run"). | (a), with the exact `limit_micro_usd`, period and current spend recorded; (b) only if repeatability matters. Post-run spend is `Sandbox.cost.estimated_micro_usd`, labelled an estimate. |
| O-2 | Which provider/slug the live run is pinned to | `deny_all` support, download caps and exec output caps are provider-specific; an unpinned `sandcovery/2x4` route can land on a provider that cannot serve `deny_all` or caps files at 1 MiB. | (a) Pin `placement.slug` to a provider whose page lists `deny_all`, file download and a documented output cap; (b) leave routing open and accept that a 422 or a capped artifact is a possible live outcome. | (a). Record the provider page and its caps in the evidence pack. This is a request-level choice within the existing M2b scope, not a boundary change. |
| O-6 | Which image/provider the run uses, and whether it provides `sh`, coreutils `sha256sum` and `curl` | The run-sheet command depends on them; the API accepts an `image` but the docs do not guarantee the tools in a default image. A trivial image failure could be mistaken for an API failure. | (a) Pin an OCI image (or provider) whose base provides the tools and record its name/digest; (b) revise the run-sheet probe to use only tools the image documents. | (a): pin the image and record name/digest in the evidence pack. Do not change the command after seeing a failure (run sheet §2). |

### 6.2 Ratification before implementation

| ID | Decision | Options | Recommendation |
| --- | --- | --- | --- |
| O-3 | Termination classification for the `destroyed` branch | Confirm only `end_reason: destroyed`; confirm `destroyed` and `expired`; confirm any `destroyed` record | Confirm `destroyed` and `expired`; classify `gone` as `unknown`/`no-response` (it says the provider lost it, not that it was destroyed) |
| O-4 | Recovery capability declared by the live wrapper | `unsupported` or `idempotency-key` | `unsupported` for M2b (no M4 recovery path), while still sending `Idempotency-Key` on create |
| O-5 | Whether a bounded `GET` poll is allowed after a `destroying` DELETE response | Poll within the termination deadline; or stop immediately | Stop immediately and classify `unknown`, preserving `expires_at`; this follows M2b §10 ("stop all further provider operations") |

---

## 7. Proposed implementation sequence (M2b scope only)

1. **Configuration and pre-run record.** Decide O-1, O-2 and O-6. Record the key's limit/period,
   the pinned slug and image digest, the TTL, and the evidence directory permissions (`0700`/`0600`).
2. **Thin Sandcovery client** in `src/mvp/m2b/`: base URL, bearer header built from an injected
   secret source (`0400` file or FD), no SDK environment lookup, one `AbortSignal` per call, typed
   errors that carry the HTTP status and provider error code.
3. **Create path.** `POST /sandboxes` with `Idempotency-Key = executionId`, explicit
   `egress: {mode: "deny_all"}`, `ttl_seconds` and optional `slug`; bounded wait for `running`;
   preserve `id`, `expires_at`, `cost` and `attempts` on every success and failure. No retry and no
   second sandbox. Classify ambiguous creates by documented error code (§3.5), not status alone.
4. **Exec path.** `POST /exec` with `command`, `cwd` and `timeout_seconds`; map
   `{exit_code, stdout, stderr, duration_ms}`. Do not infer a timeout from exit 137.
5. **Collect path.** Optionally `GET /files` for `size_bytes`, then `GET /files/content` with a
   streaming `maxBytes` guard; recompute size and SHA-256; record any truncation evidence. Collect
   before termination (409 once the sandbox is not running).
6. **Terminate path.** `DELETE /sandboxes/{id}`; classify exactly as §3.2 (subject to O-3): `destroyed` →
   `confirmed`, `expired` → `confirmed`, `gone`/`destroying`/other → `unknown`, 404 →
   `ambiguous-404`, 5xx/transport/timeout → `no-response`, explicit 4xx refusal → `failed`.
   Preserve the resource id and `expires_at` residual.
7. **Capabilities.** `{id: "sandcovery", termination: "provider-status", cost:
   "provider-reported", recoverBy: "unsupported"}` according to O-4.
8. **Live-mode wiring.** `FER_MVP_PROVIDER=sandcovery` plus an explicit live flag; the fake provider
   is not registered in live mode; an unknown provider fails closed; the key never enters argv or
   the environment.
9. **Unit tests with fake HTTP responses** covering the M2b boundaries §9 matrix (DELETE 404, timeout,
   inconclusive 5xx, refusal, ambiguous create, timeout after a successful create, tampered or
   oversized artifact) plus: `destroying` → unknown, `gone` → unknown, truncated download,
   and `deny_all` echo mismatch.
10. **Evidence pack and report.** Assemble §12, run the secret scan, and write the
    live-observed / unit-tested / provider-claim / unknown table. The live run itself stays behind
    the separate authorization in M2b §14.

No step requires modifying `src/contract.ts`, the v0.1 adapter semantics, G7, or M1/M2a.

---

## 8. Acceptance-row mapping

| Row | Documentation verdict |
| --- | --- |
| M2B-01 | Provider-side auth is compatible (bearer header); host/key custody is operator procedure, not verifiable from docs. |
| M2B-02 | No provider constraint; trusted-config selection is FER-side. |
| M2B-03 | All four operations are documented (§3.1). |
| M2B-04 | `deny_all` is requestable and echoed, but provider support varies (X-5, X-6, O-2); enforcement stays provider-reported. |
| M2B-05 | Provider-enforced spend limit is documented (C-3); pre-run verification is possible only if `GET /usable-keys` exposes the key's own limits, otherwise operator attestation (A-6, O-1). |
| M2B-06 | `destroyed` confirms; 404 and 5xx are documented as ambiguous (D-1 to D-5). O-3 settles `gone`. |
| M2B-07 | FER can recompute digest and enforce caps; the provider gives no digest and can truncate downloads (L-6, U-5). |
| M2B-08 | All negative cases are modellable with fake HTTP responses; no provider call is needed. |
| M2B-09 | Evidence fields exist, except actual usage/spend, which is an estimate unless O-1(b) is chosen. |
| M2B-10 | FER-side ordering, already implemented in the M2a runner (`[REPO]` `src/mvp/m2a/runner.ts` ingress section). |
| M2B-11 | No documented API timeout (X-1); runner-side per-call and overall deadlines are required and sufficient as FER bounds. |

---

## 9. Run-sheet cross-reference

`docs/mvp/m2b-experiment-run-sheet.md` (`f4c4681`) fixes the workload and command. Its API
assumptions map onto this reconnaissance as follows; the run sheet's pre-run item "Sandcovery API
semantics confirmed (create/idempotency, DELETE, 404, TTL, cost, image tools)" is answered except
for the image tools.

| Run-sheet assumption | Status here |
| --- | --- |
| Create, idempotency, DELETE, 404, TTL, cost | Covered in §3.1–§3.5: 404 stays ambiguous, only `destroyed` confirms. |
| `deny_all` sent explicitly | Covered (X-5); provider support is O-2. |
| Placement slug | Not fixed: O-2. |
| `ttlSeconds: 300` | Within the documented 60–86400 range (T-1); a lower key/provider cap is possible (A-3). |
| `commandTimeoutSeconds: 60` | Within `timeout_seconds`; a shorter provider limit answers 422 (X-3). |
| `maxOutputBytes: 65536` | FER-side cap; a provider download cap can be lower (L-6, X-7). |
| `sh`, `sha256sum`, `curl` in the sandbox | UNKNOWN: O-6, U-11. |
| Spend limit verified before the run | O-1. |
| Cleanup residual (resource id, TTL) | Covered: T-2, D-6. |

---

## 10. What a live run would add

Documentation can settle the wrapper's classification logic and the negative matrix. It cannot
settle: the routed provider's actual caps, whether `DELETE` returns `destroyed` or `destroying` in
practice, the TTL destruction lag, or the actual spend. Those are exactly the "live-observed"
column of the M2b report, and they must not be assumed before the authorized run.
