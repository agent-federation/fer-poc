# M2b decision record — operator selections

**Status:** operator decision record for the M2b experiment. Docs only. It does not authorize
implementation, VM provisioning, key issuance, spend or a live run.

**Scope:** `docs/mvp/m2b-boundaries.md`, `docs/mvp/m2b-experiment-run-sheet.md` and
`docs/mvp/m2b-api-compatibility.md` (reconnaissance).

**Rule:** every value below is fixed before implementation. Values marked **PRE-FLIGHT** are computed
once with the real key on the disposable VM; they must be recorded here before the live-run GO. No
value is changed after seeing a live failure.

## 1. Decisions

| ID | Decision | Value | Rationale |
| --- | --- | --- | --- |
| **O-1** | Spend-limit verification | Dashboard attestation for the dedicated M2b key: **$1.00/week**, **$0.00 spent**, providers E2B/Modal, max lifetime 1 h, concurrency unlimited, no expiry. `GET /usable-keys` with the API key returns **403 forbidden** ("An API key always creates under itself"), so it cannot supply the key's own limits; a management key is not used. | Minimal credential scope; the dedicated key's $1/week cap is the provider-enforced limit. |
| **O-2** | Provider/slug | **`e2b/2x4`**, `capacity: own`, `deny_all`, max TTL 3600 s, file download. E2B rejects custom images, so the run uses the provider default image; no other provider is used. | The key has only E2B and Modal; Modal is under review and has no provider credential. E2B is available, supports `deny_all`, and the 300 s estimate is 13,800 µUSD. |
| **O-3** | Termination classification | `destroyed` **and** `expired` → `confirmed`; `gone` → `unknown`/`no-response`; 404 → `unknown`/`ambiguous-404`; 5xx/transport/timeout → `unknown`/`no-response`. | `destroyed`/`expired` are documented terminal states; `gone` means the provider lost the resource, not that it was destroyed. |
| **O-4** | Recovery capability | `recoverBy: "unsupported"`; still send `Idempotency-Key = executionId` on create. | M2b has no M4 recovery path; declaring a capability without implementing it is false. |
| **O-5** | `destroying` DELETE response | Stop immediately; classify `unknown`/`no-response`; preserve resource id and `expires_at`; no GET poll. | Matches the boundaries §10 “stop all further provider operations”. |
| **O-6** | Sandbox image | Use the E2B default base **`e2bdev/base`** (Debian-based; documented Python 3, Node.js, Yarn, git, curl, build-essential). No `image` field is sent, because E2B rejects custom images with 422. `sh` and `sha256sum` come from the Debian base (`coreutils`); the run sheet keeps the fixed command. No digest is available for a provider default. | The run-sheet command requires `sh`, `sha256sum`, `curl`; E2B's documented base supplies them. A custom image is not possible on the only available provider. |

## 2. Fixed experiment values

| Value | Setting |
| --- | --- |
| Experiment ID | `m2b-live-001` |
| Sandboxes | exactly one |
| Retries / second sandbox | none |
| Input | `m2b-synthetic-001\n` — 18 bytes, SHA-256 `ed96f4572714125b7765e1357da578b4e7ce3c33de8f75620ad2061cac92fddf` |
| Command | run sheet §2 (sha256sum + one egress probe), unchanged after the run starts |
| TTL | `ttl_seconds: 300` |
| Command timeout | `commandTimeoutSeconds: 60` |
| Output cap | `maxOutputBytes: 65536` |
| Egress | `deny_all` sent explicitly |
| Expected result | 85-byte `sha256sum` line in `/tmp/fer/out.txt`; egress marker in `/tmp/fer/egress.txt` |
| Spend cap | **27,600 µUSD** = 2 × the 13,800 µUSD E2B estimate for 300 s; the key's own cap is 1,000,000 µUSD per week. FER records, but does not enforce, this value; the provider enforces the key cap. |
| Evidence dirs | `0700`; evidence files `0600`; secret scan over the whole pack |
| Cleanup residual | resource id (if non-secret) + `expires_at` from the last successful response |

## 2a. Pre-flight record (2026-12-22, Europe/Moscow)

| Check | Observed |
| --- | --- |
| Dedicated key | API Key, live, **$1.00/week**, **$0.00 spent**, providers E2B/Modal, max lifetime 1 h, concurrency unlimited, no expiry |
| `GET /usable-keys` | **403 forbidden** — an API key creates under itself and cannot list keys; dashboard attestation used instead |
| `POST /estimates` (`e2b/2x4`, 300 s, `deny_all`, no image) | **13,800 µUSD**, `hourly_micro_usd` 165,600, rate card `2026-11-08`, `capacity: ["own"]` |
| E2B custom image | **422 unsupported** — "E2B cannot run a custom image" |
| E2B default base | `e2bdev/base`, Debian-based; documented Python 3, Node.js, Yarn, git, curl, build-essential ([E2B base image](https://docs.e2b.dev/template/base-image)); coreutils supplies `sh`/`sha256sum` |
| Spend cap | **27,600 µUSD**; key cap 1,000,000 µUSD/week |

## 3. Roles

| Role | Owner |
| --- | --- |
| VM provision/destroy | operator |
| Key issue / `0400` file / revoke | operator |
| Spend approval and pre-run limit verification | operator |
| Cleanup watcher until destruction or TTL | operator |
| Independent evidence reviewer | AI colleague |
| Final evidence acceptance | owner + independent reviewer |

## 4. Key handling (no chat, no transcript)

The key is **never** sent through chat, a prompt, a ticket or a commit. It is placed by the operator
on the disposable VM as a `0400` file, for example:

```text
/run/secrets/sandcovery.key   mode 0400, owned by the FER run user
```

FER receives only the **path** (or an inherited FD), never the value in argv or an environment
variable. The sandbox process does not inherit the file or FD. The key is revoked after the
experiment; revocation is not cleanup evidence.

If the key is pasted into a chat or a log, stop, rotate it and record the incident; do not run.

## 5. Pre-flight (on the VM, before live-run GO)

1. Dashboard attestation for the dedicated key: $1.00/week, $0.00 spent, providers E2B/Modal,
   max lifetime 1 h. `GET /usable-keys` is recorded as **403 forbidden**; no management key.
   If neither the API nor a dashboard attestation yields a limit, **no live run**.
2. `POST /estimates` for `e2b/2x4`, `ttl_seconds: 300`, `deny_all`, no image → 13,800 µUSD;
   spend cap 27,600 µUSD.
3. Confirm the E2B provider page: `deny_all`, file download, max TTL 3600 s, no custom image.
4. Confirm the documented E2B default base provides `sh`, coreutils (`sha256sum`) and `curl`.
   No custom image is built or pushed; no image digest exists.
5. Write the pre-flight record into `summary.json`; only then request the separate live-run GO.

## 6. Authorization sequence

1. Merge this decision record.
2. Implementation GO for the wrapper/live mode within M2b boundaries.
3. Pre-flight on the disposable VM; fill every **PRE-FLIGHT** value.
4. Separate **live-run GO**.
5. One run via `bun run src/mvp/m2b/cli.ts` with `FER_MVP_PROVIDER=sandcovery`,
   `FER_MVP_LIVE=1`, `FER_MVP_SANDCOVERY_SLUG=e2b/2x4`, no image, the `0400` key file
   and `FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD=27600`; evidence pack, review; no retry, no M3/M4,
   no rollout.

## 7. Stop conditions

As in `m2b-boundaries.md` §15: spend cap, key exposure, `cleanup_unknown`, any DSH access, provider
requiring weakened `deny_all`/caps, or a frozen-contract change. `cleanup_unknown` stops execution,
not evidence handling or operator-side monitoring until destruction or TTL.
