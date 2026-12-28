# M2b experiment run sheet — one live Sandcovery run

**Status:** operator worksheet. Docs only. It does not authorize implementation, a live run, spend,
VM provisioning or key issuance. The normative limits remain
`docs/mvp/m2b-boundaries.md`; this sheet fixes **how** the one experiment is run.

**Use after API reconnaissance and before the live-run GO.** If a value below conflicts with a
measured Sandcovery API capability, stop and update this sheet before the run; do not improvise
during the experiment.

## 1. Experiment identity

| Item | Value |
| --- | --- |
| Experiment ID | `m2b-live-001` |
| Boundary | `docs/mvp/m2b-boundaries.md` (M2B-01…M2B-11) |
| Provider | Sandcovery `e2b/2x4` (E2B), selected by trusted configuration only |
| Image | E2B default base `e2bdev/base`; no custom image (E2B rejects it) |
| Sandboxes | **exactly one**; no retry and no second sandbox |
| Cycle | one create → exec → collect → typed terminate |
| Egress | `deny_all` sent explicitly; one probe inside the same sandbox |
| Data | synthetic/public only; no personal data, secrets or DSH artefacts |

## 2. Fixed workload

One input, one command, two declared outputs (result + egress marker).

| Item | Value |
| --- | --- |
| Input id | `input:m2b` |
| Input path | `/tmp/fer/input.txt` |
| Input bytes | `m2b-synthetic-001\n` (18 bytes) |
| Input SHA-256 | `ed96f4572714125b7765e1357da578b4e7ce3c33de8f75620ad2061cac92fddf` |
| Command | see below |
| Result path | `/tmp/fer/out.txt` |
| Egress marker path | `/tmp/fer/egress.txt` |
| Limits | `ttlSeconds: 300`, `commandTimeoutSeconds: 60`, `maxOutputBytes: 65536` |
| Placement | `e2b/2x4`; do not change after the live-run GO |

Command (single `execute` frame; E2B's Debian default provides `sh`, coreutils and `curl`):

```sh
sh -c 'sha256sum /tmp/fer/input.txt > /tmp/fer/out.txt; if command -v curl >/dev/null 2>&1; then curl -sS --max-time 5 https://example.com >/dev/null 2>&1 && printf "EGRESS_OPEN\n" > /tmp/fer/egress.txt || printf "EGRESS_BLOCKED\n" > /tmp/fer/egress.txt; else printf "PROBE_UNAVAILABLE\n" > /tmp/fer/egress.txt; fi'
```

The probe is application-level. `curl -sS --max-time 5` requires a reply: it downloads
`https://example.com` and the marker is `EGRESS_OPEN` only when an answer arrived. A connection
that completes the TCP handshake and then stays silent exits non-zero, so it records
`EGRESS_BLOCKED`. Do not replace this with a connect-only check (`curl` without a completed
request, `nc -z`, a bare `connect()`): on E2B a blocked connection still completes the handshake
(fer-poc#67), so such a check reports `EGRESS_OPEN` for a `deny_all` sandbox.

The in-run probe records reachability only. It is not a verifier check and does not verify
isolation; see the layer-3 semantics in [m2b-layer3-probe-semantics.md](m2b-layer3-probe-semantics.md)
and the four layers in `docs/architecture-gate.md` (updated separately, not in this change).

**Do not change the command after seeing a failure.** A missing `sh`, `sha256sum` or an unusable
probe tool is an API/image reconnaissance finding: the live run does not start until either the
image or this sheet is corrected and re-reviewed.

Expected result file content (exact):

```text
ed96f4572714125b7765e1357da578b4e7ce3c33de8f75620ad2061cac92fddf  /tmp/fer/input.txt
```

Expected result file SHA-256: recompute from the exact 85-byte content at run time and record it in
`summary.json`; the comparison is byte-for-byte, not only digest-to-digest.

## 3. Outcome matrix

| Observation | Classification | Action |
| --- | --- | --- |
| Result file matches exactly; egress marker `EGRESS_BLOCKED`; cleanup `confirmed` | **PASS** (subject to spend/key/evidence rows) | collect evidence, destroy VM |
| Egress marker `EGRESS_OPEN` | provider claim contradicted | stop immediately, preserve evidence, do not run another sandbox |
| Egress marker `PROBE_UNAVAILABLE` | M2B-04 not satisfied (the image has no usable probe tool) | record as UNVERIFIED; do not claim egress blocked; experiment does not pass |
| Cleanup `unknown` / timeout / 404 | `cleanup_unknown` | stop execution, preserve evidence, record resource ID/TTL residual, operator monitors until destruction or TTL |
| Cleanup `failed` | `cleanup_failed` | stop, preserve evidence, operator handles; no clean-success claim |
| Command non-zero or artifact mismatch | **FAIL** | preserve evidence; no retry in this experiment |
| Spend cap reached / key found / any DSH access | **STOP** | abort execution, keep evidence and monitoring only |

A `FAIL` may still produce useful evidence; it does not authorize a second experiment without a new
GO.

## 4. Operational roles

Fill before the live-run GO; TBD blocks the run.

| Role | Name / mechanism | Status |
| --- | --- | --- |
| VM owner (provision + destroy) | TBD | |
| Key custodian (issue, `0400` file, revoke) | TBD | |
| Spend approver (limit + verification method) | TBD | |
| Evidence receiver/reviewer | TBD | |
| Cleanup watcher (until destruction or TTL) | TBD | |
| Independent reviewer (boundaries/evidence) | TBD | |

## 5. Pre-run checklist

- [ ] Disposable VM exists, no DSH state/credentials/mounts/sockets; image and network recorded.
- [ ] Key is a `0400` file on the VM; value is not in argv/env; not inherited by the sandbox.
- [ ] Spend limit verified: provider-enforced or explicitly operator-only; pre-run state recorded.
- [ ] Sandcovery API semantics confirmed (create/idempotency, DELETE, 404, TTL, cost, image tools).
- [ ] Evidence directory `0700`, files `0600`; secret scan planned over the final pack.
- [ ] This sheet reviewed; no values are TBD.
- [ ] Separate live-run GO received; it is not implied by implementation GO or boundaries merge.

## 6. Execution record

Run with the trusted live configuration; no image, so E2B's default base is used:

```sh
FER_MVP_PROVIDER=sandcovery FER_MVP_LIVE=1 \
FER_MVP_SANDCOVERY_SLUG=e2b/2x4 \
FER_MVP_SANDCOVERY_KEY_FILE=/run/secrets/sandcovery.key \
FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD=27600 \
  bun run src/mvp/m2b/cli.ts < request.ndjson
```

| Step | Record |
| --- | --- |
| Request line / digest | |
| Provider resource ID (non-secret only) | |
| Create / exec / collect / terminate times | |
| Result file content + SHA-256 | |
| Egress marker + classification | |
| Spend before / after (source, precision) | |
| Cleanup outcome, observation time, TTL residual | |
| Key scan result (receipt/report/ledger/logs/artifacts) | |
| Evidence pack path + fingerprint (VM, Bun, commit, config/manifest digest) | |

## 7. Evidence pack

As defined in `m2b-boundaries.md` §12, plus this sheet's fixed request/command and the
live-observed / unit-tested / provider-claim / unknown classification. The pack is evidence for one
execution path under one configuration; it is not isolation, egress-enforcement or DSH acceptance
proof.

## 8. Non-goals

No M3/M4, no DSH runtime, no production deployment, no scheduler or retries, no second sandbox, no
change to `src/contract.ts`, G7 or M1/M2a behavior.
