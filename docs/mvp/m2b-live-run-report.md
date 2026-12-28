# M2b live-run report — one E2B sandbox

**Status:** live-observed report for one authorized experiment. It records a single run and does not
authorize a retry, a second sandbox, M3/M4, DSH integration or deployment. The normative boundary is
`docs/mvp/m2b-boundaries.md`; the decisions are in `docs/mvp/m2b-decisions.md`.

**Verdict:** the run completed with a terminal result and confirmed provider destruction. It does
**not** prove isolation, egress enforcement, provider cost accuracy, or semantic correctness.

## 1. Environment

| Item | Value |
| --- | --- |
| VM | `m2b-fer`, Debian 13 genericcloud, QEMU/KVM on the live host; no DSH state/credentials/mounts/sockets |
| VM resources | 4 vCPU, 4 GiB RAM, 8 GiB qcow2 overlay; user-mode network, SSH host-forward only |
| FER revision | `d207b16` (`feat(mvp): add live M2b entry point (#34)`) |
| Provider / slug | Sandcovery `e2b/2x4` |
| Image | E2B provider default `e2bdev/base`; no image field was sent (E2B rejects custom images) |
| Key | dedicated API key; dashboard attestation **$1.00/week**, **$0.00 spent**, E2B/Modal, max lifetime 1 h |
| Key custody | `/run/secrets/sandcovery.key`, mode `0400`, owner `fer`; value never in argv/env |
| Egress | `{"mode":"deny_all"}` sent explicitly; echoed `deny_all` |
| Authority | explicit live-run GO; one sandbox; no retry |

Pre-flight: `GET /usable-keys` with the API key answered **403 forbidden** (an API key creates under
itself and cannot list keys), so the dashboard attestation above is the recorded limit.
`POST /estimates` for `e2b/2x4`, 300 s, `deny_all`, no image: **13,800 µUSD**; spend cap
**27,600 µUSD**.

## 2. Run

- Request: `fer.mvp/0`, one input `m2b-synthetic-001\n` (18 bytes,
  `sha256:ed96f457…c92fddf`), command from the run sheet (`sha256sum` + one `curl` egress probe),
  `cwd=/tmp/fer`, TTL 300 s, command timeout 60 s, `maxOutputBytes=65536`.
- Entry point: `bun run src/mvp/m2b/cli.ts` with `FER_MVP_PROVIDER=sandcovery`, `FER_MVP_LIVE=1`,
  `FER_MVP_SANDCOVERY_SLUG=e2b/2x4`, no image, the `0400` key file, spend cap 27,600.
- One sandbox: `sbx_01a29e8b-45af-7044-a0e4-dee5a7cef1b0`; created `2026-12-22T16:17:37.497Z`.
- Terminal result frame written; process exit `0`.

## 3. Observed result

| Field | Observed |
| --- | --- |
| Workload | `completed`, exit code `0` |
| Command duration | `6,587 ms` |
| Wall time (create → confirmed teardown) | `47,259 ms` |
| Egress echo | `deny_all` |
| Egress probe marker | `EGRESS_BLOCKED` (15 bytes; digest matches exactly) |
| Output `/tmp/fer/out.txt` | 85 bytes, `sha256:f8e34e91…b27f0bdb` — matches the expected `sha256sum` line |
| Termination | `cleanup: confirmed`, basis `provider-destroyed`, `end_reason: destroyed` |
| Provider cost estimate | execution `46 µUSD`, termination record `2,024 µUSD`, rate card `2026-11-08` |
| Declared spend cap | 27,600 µUSD; no overspend claim beyond the provider's own cap |
| Retries / second sandbox | none |

The `EGRESS_BLOCKED` marker is a probe result from an application-level request that received no
answer inside the probe's time limit. It is **not** independent proof of egress enforcement,
DNS/metadata blocking, or provider isolation, and it does not claim that isolation was verified.

**Correction (2026-12-28, fer-poc#67).** This run sheet's probe completed a request and required a
reply, so this record's `EGRESS_BLOCKED` marker stands as a probe result — but a marker produced by
a *connect-only* check would not mean what this table reads into it: on E2B a blocked connection
still completes the TCP handshake and then stays silent. See
[issue #67](https://github.com/agent-federation/fer-poc/issues/67) and
[m2b-layer3-probe-semantics.md](m2b-layer3-probe-semantics.md).

## 4. Evidence pack

Location: VM `/home/fer/evidence/m2b-live-001` (directory `0700`, files `0600`); archived locally at
`/home/mint/m2b-vm/evidence/m2b-live-001`. A secret scan over the pack found no `ak_` token.

| File | SHA-256 |
| --- | --- |
| `request.ndjson` | `sha256:b588bf5f…412fe8e5` |
| `lifecycle.json` | `sha256:680e9fbd…b7e393227` |
| `response.ndjson` | `sha256:d58858b6…72fe808f` |
| `run.log` | `sha256:f1e5e38c…e06f1ba` |
| `exit.code` | `sha256:9a271f2a…e3ab86aa` |
| `run.sh` | `sha256:55e8e717…7f16e9b0` |
| `summary.json` | `sha256:8c335a4d…90d28d64` |

Request digest: `sha256:fd4bc068…34bb5482`. Full hashes are in `summary.json`; paths are omitted
from evidence names because the value is not needed.

## 5. M2B mapping

| Row | Evidence class | Result |
| --- | --- | --- |
| **M2B-01** | live-observed | Disposable VM, no DSH; evidence dirs `0700`/files `0600`; key not in argv/env |
| **M2B-02** | live-observed + unit | `sandcovery` selected by trusted config; fake never registered; unknown fails closed |
| **M2B-03** | live-observed | One create → exec → collect → typed terminate; terminal receipt/report emitted; no retry |
| **M2B-04** | live-observed probe + provider claim | `deny_all` sent and echoed; marker `EGRESS_BLOCKED`; enforcement not independently verified |
| **M2B-05** | operator attestation + provider report | $1/week key cap attested before the run; provider cost estimate recorded; not an invoice |
| **M2B-06** | live-observed (positive path) + unit | Destroyed record → `cleanup_confirmed`; 404/timeout/`destroying` remain unit-tested only |
| **M2B-07** | live-observed | 85-byte artifact and 15-byte marker recomputed; caps/path safety enforced; key absent |
| **M2B-08** | unit-tested | 64 M2b tests cover the negative matrix; no live negative control was run |
| **M2B-09** | live-observed evidence pack | Pack, digest and reproducible request recorded; no isolation/DSH/conformance claim |
| **M2B-10** | unit-tested | Ingress rejects before lifecycle/provider calls; live rejection not exercised |
| **M2B-11** | live-observed (positive) + unit | Wall time 47 s under the runner deadline; a provider ignoring cancellation was not exercised |

## 6. Limits of this evidence

- One run, one provider, one size; no repeat and no second sandbox. This is not a statistical claim.
- The provider's isolation and egress enforcement are **provider claims**, not attestation.
- The cost fields are list-price estimates, not an invoice; provider billing is authoritative.
- The artifact accepts only content whose digest matches the expected value; semantic correctness of
  a future workload is not evaluated.
- The negative cleanup matrix (404/timeout/`destroying`) remains unit-tested; the live run exercised
  the `destroyed` positive path only.
- E2B's default image has no digest; the toolchain (`sh`, coreutils, `curl`) is provider-documented,
  not pinned by FER.
- The API key cannot read its own limits; the spend attestation is an operator dashboard record.

## 7. Next steps

1. Independent review of this pack against M2B-01…M2B-11.
2. Revoke the dedicated key and destroy the disposable VM after the review; evidence is archived.
3. Decide whether P1 in `docs/design/worker-runtime-adr.md` (remote one-shot execution in DSH) is
   worth building. It is a separate decision, not implied by this run.
4. Any cloud Worker-session work (streaming, workspace, credential broker, LLM egress allowlist)
   remains P2 and requires a new design and authorization.
