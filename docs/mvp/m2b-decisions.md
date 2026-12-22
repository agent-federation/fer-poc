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
| **O-1** | Spend-limit verification | At run start call `GET /usable-keys` with the M2b key (read-only), record `limit_micro_usd`, window and current spend. If it does not return the key's own record, use a dashboard attestation with timestamp. No management key in the first run. If neither yields a limit, **no live run**. | Minimal credential scope; management key would expand M2b. |
| **O-2** | Provider/slug | **PRE-FLIGHT**: pin one slug whose published page lists `deny_all`, file download and an exec-output cap. Candidate must accept the O-6 image or provide the tools. Do **not** use a provider with a documented residual egress endpoint (for example AWS AgentCore/S3). Record slug and provider page. | Avoid a 422 or a capped artifact on the only run. |
| **O-3** | Termination classification | `destroyed` **and** `expired` → `confirmed`; `gone` → `unknown`/`no-response`; 404 → `unknown`/`ambiguous-404`; 5xx/transport/timeout → `unknown`/`no-response`. | `destroyed`/`expired` are documented terminal states; `gone` means the provider lost the resource, not that it was destroyed. |
| **O-4** | Recovery capability | `recoverBy: "unsupported"`; still send `Idempotency-Key = executionId` on create. | M2b has no M4 recovery path; declaring a capability without implementing it is false. |
| **O-5** | `destroying` DELETE response | Stop immediately; classify `unknown`/`no-response`; preserve resource id and `expires_at`; no GET poll. | Matches the boundaries §10 “stop all further provider operations”. |
| **O-6** | Sandbox image | Build/pin `m2b-toolbox`: `debian:bookworm-slim` + `coreutils`, `curl`, `ca-certificates`, `sh`; push to a registry the pinned provider can pull; record image name + digest. If the provider cannot use a custom image, pin a provider whose documented base image provides the tools; otherwise **no live run**. | The run-sheet command requires `sh`, `sha256sum`, `curl`; a trivial image failure must not be mistaken for an API failure. |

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
| Spend cap | **PRE-FLIGHT**: `cap = max(2 × POST /estimates(slug, ttl=300), provider/key minimum)`. Record exact micro-USD before create. If `/estimates` or a verifiable limit is unavailable, no live run. |
| Evidence dirs | `0700`; evidence files `0600`; secret scan over the whole pack |
| Cleanup residual | resource id (if non-secret) + `expires_at` from the last successful response |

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

1. `GET /usable-keys` with the M2b key → record limit/window/spend, or obtain dashboard attestation.
2. `POST /estimates` for the chosen slug and `ttl_seconds: 300` → record planned micro-USD; set the
   spend cap per §2.
3. Confirm provider page: `deny_all`, file download, exec-output cap; record slug/page.
4. Build/push `m2b-toolbox`, pull it on the provider, record image digest.
5. Confirm `sh`, `sha256sum`, `curl` in the image (local container check and provider smoke, no
   Sandcovery sandbox needed if the image is public).
6. Write the pre-flight record into `summary.json`; only then request the separate live-run GO.

## 6. Authorization sequence

1. Merge this decision record.
2. Implementation GO for the wrapper/live mode within M2b boundaries.
3. Pre-flight on the disposable VM; fill every **PRE-FLIGHT** value.
4. Separate **live-run GO**.
5. One run, evidence pack, review; no retry, no M3/M4, no rollout.

## 7. Stop conditions

As in `m2b-boundaries.md` §15: spend cap, key exposure, `cleanup_unknown`, any DSH access, provider
requiring weakened `deny_all`/caps, or a frozen-contract change. `cleanup_unknown` stops execution,
not evidence handling or operator-side monitoring until destruction or TTL.
