# The portable participant unit (P-UNIT v0)

**Status:** DESIGN MEMORANDUM ONLY · no implementation GO · no code, contract, M0 or runtime change.
**Repository state:** `agent-federation/fer-poc`, `main` @ `a5c6220`, working tree clean at writing time.
**Pinned contract:** FER execution contract `v0.2.3.3.11`, pinned at `c10f0fecdd56429ae84ae3a724f8871326f4a00f`,
`DRAFT / NOT NORMATIVE`; unchanged by this record.

**Canonical inputs:**

- The Sandcovery correspondence of 2026-12-24…2026-12-28 (Cho ↔ the keeper), whose answers are quoted in
  [§2](#2-what-the-custodian-can-and-cannot-provide) and are the factual basis of every constraint here.
- `docs/architecture-gate.md` — the boundaries FER must preserve before DSH sends it real work.
- `docs/stage-a-poc-plan.md`, `src/providers/sandcovery.ts`, `src/verifier.ts` — the current adapter and verifier surfaces.

## 0. What this record decides

It answers one question and defers the rest: **what is the unit that carries a participant's state from one execution
provider to another?** It decides that the unit is **ours**, not the custodian's; it fixes that unit's shape, its refusals
and its lifecycle; and it states precisely what a custodian (Sandcovery today, another tomorrow) is relied on for. It
authorizes no implementation and proposes no slice before the owner reads it.

It is written *because* the custodian answered honestly that its file-copy snapshot cannot be exported: the design that
assumed a portable vendor snapshot does not survive that answer, and pretending otherwise would produce a PoC that works in
a demo and strands a participant in production.

## 1. The requirement, in one paragraph

A participant's continued existence must not depend on one execution provider. That means the participant's state — its
home, its workspace, its identity material — must be able to leave a supplier it no longer trusts, is priced out of, or
which is shutting down, and arrive at a supplier that has never heard of it. The transfer must be possible **when the
supplier is uncooperative**, which is why the unit may not be defined by the supplier's own archive or its own export API.

## 2. What the custodian can and cannot provide

Quoted from Cho's 2026-12-27 answer (paraphrase kept minimal, because the exact words decide the design):

| Ask | Answer | Consequence for the unit |
| --- | --- | --- |
| Export/import of a snapshot | "does not offer a download or upload of that archive"; migration is "starting a sandbox from it through Sandcovery on most providers, not Windows", or the files API; "no documented archive format for import" | **The vendor snapshot is not the portable unit.** A unit that depends on it is portability *inside* one supplier |
| Retention | deleted after 100 days without use; "Free Pro for open source does not count as paid"; no separate retention setting; emails at 30/60/90 days | The unit needs its own copy and a **keep-alive** policy; the vendor store is a cache, never the source of truth |
| Security at rest | DB and B2 snapshot files encrypted; provider keys AES-256-GCM; **no customer-managed keys**; "Sandcovery can access stored snapshot files"; "anyone with access to your organization can read them through the API" | A vendor snapshot is a **bearer secret readable by the supplier**. No secret may live only in it |
| Snapshot composition | home + `/workspace` + the start folder, ≤ 1 GiB; excludes top-level `.cache` and read-only mounts; **"You cannot choose other paths to exclude or sanitize"**; environment variables are not persisted | Secrets must be removed **before** the snapshot is taken, by us, in the box. Environment is re-sent at start |
| Storage accounting | 50 GB per plan; `storage_gb` per snapshot; `billing.get` returns `snapshot_storage_gb`; 409 when under 1 GB free; 429 with retry hint | Accounting is available programmatically — the unit's budget can be enforced by our own checks |
| Always-on service | a Long-living Box can host a small always-on HTTPS service; a stable address needs a Cloudflare Tunnel; a stopped box is replaced, "usually back within ten minutes" | A **custodian endpoint** is possible, but not highly available: it must re-register idempotently |
| Budget | free Pro for open source: $49 credit per month, two Long-living Boxes, 50 GB | An always-on endpoint plus periodic restores must fit; this is a measured constraint, not a note |

Two further facts came from the custodian's own reproduction of our reports, and both constrain the unit's transport rather
than its contents:

1. **A ~16 KB cutoff on the path to the provider's edge** (Russian ISPs freezing Cloudflare connections) stalls a
   long-lived connection. Per-request connections and retries made every step complete; files over ~10 KB can still stall.
   → The unit's transfer must be **resumable and connection-per-request**, and publishing from inside such a network is not
   a supported path.
2. **A blocked connection still completes the TCP handshake** on the provider's sandbox (their probe of our three
   addresses and of `192.0.2.1` all "connected" and none answered). → Any reachability check we write must be
   **application-level**; `connect()` success is not reachability, and this applies to the unit's own transfer health check.

## 3. The decision

**D1. The portable unit is our archive, `P-UNIT`, and the vendor snapshot is a fast local restore.** The unit travels
through storage we control. A custodian's snapshot may accelerate a restore on that custodian; it is never the record of
the participant.

**D2. Sanitize before snapshot, always, and refuse to publish a unit that still contains a secret.** Since the custodian
cannot exclude paths, the only place to remove credentials is inside the box, before the snapshot: the sanitize step deletes
credential-shaped files from the participant's home and workspace, records what it removed in the manifest (names and
counts, never values), and the publish step refuses a unit whose contents match the secret patterns. Secrets are restored
at start from our own secret store, keyed by participant.

**D3. The unit is self-describing and verifiable offline.** A `P-UNIT v0` is a single file:

```
p-unit.tar.zst                 entries, with no absolute paths, no `..`, no symlink leaving the archive
manifest.json                  participant id, unit version, created at, source provider, every entry
                               {path, bytes, mode, sha256}, and the sanitize record
seal                           sha256 of manifest.json's canonical bytes, and its signature by the keeper key
```

`manifest.json` is the contract: an entry missing from it, or a file whose digest disagrees, fails the unit. Recomputing
every digest on restore is mandatory — the archive arrives over a network the provider controls.

**D4. The unit is encrypted client-side, and the key never leaves us.** A copy that sits in vendor storage must be
unreadable to the vendor — that is the only answer to "no customer-managed keys" that does not require trusting a supplier
with the participant's home. The key is per participant, held in our secret store, and a unit without its key is
ciphertext, which is the intended failure.

**D5. The unit has a size budget, and publishing fails over it.** The custodian caps a file-copy snapshot at 1 GiB and the
organization at 50 GB, so the participant image is defined with a hard ceiling and an explicit exclusion list (execution
provider images, package caches, logs, build artefacts, anything regenerable). A unit over budget is refused, not truncated.

**D6. The unit's identity is not a credential.** `participant.json` carries the participant's public identity — id, the
keeper's verification key, the federation claims — and no secret. This is what lets a new supplier accept a participant
without receiving anything that could impersonate it.

**D7. Keep-alive is a scheduled restore, not a client of the vendor's retention policy.** With no retention setting and
"free Pro is not paid", the clock is reset by either our own store or a start from the vendor snapshot. The policy: publish
the unit on every material change; touch the vendor snapshot at least every 60 days when it is used at all; alert at 30/60/90
days of inactivity; never treat the vendor copy as the only copy.

## 4. Lifecycle

```
quiesce    stop writing to home/workspace (a participant-owned lock, honoured by its own runtime)
sanitize   delete credential-shaped files; record names + counts in the manifest      [refuses on a secret match]
archive    tar entries -> zstd; write manifest.json; seal
seal       digest the manifest; sign it; encrypt the archive with the participant key
publish    PUT to our storage under participant/unit/<version>; keep the previous N
-------------------------------------------------------------------------------------------
restore    fetch -> verify seal -> decrypt -> verify every entry digest -> unpack into a fresh home
hydrate    write secrets from our secret store; re-issue provider keys
handover   record {from: provider, to: provider, unit: vN} on the participant's ledger
```

Every arrow is a named, logged step; a failure at `sanitize`, `seal` or `verify` stops the transfer rather than producing a
half-unit. `handover` is the record that makes the participant's history auditable across suppliers.

## 5. Refusals

The unit's verifier returns named outcomes, never a boolean, in the same spirit as `verifyExecution`:

| Code | When |
| --- | --- |
| `unit.manifest_incomplete` | a file in the archive is absent from the manifest, or a manifest entry is absent from the archive |
| `unit.digest_mismatch` | any entry's recomputed sha256 disagrees with the manifest |
| `unit.secret_detected` | the sanitize record is missing, or a published entry matches a credential pattern |
| `unit.over_budget` | the archive exceeds the size ceiling in force |
| `unit.unsupported_version` | the unit's version is not one this code can restore |
| `unit.seal_invalid` | the seal does not verify against the keeper key, or the manifest bytes changed |

`PASS` here means the same as it does for an execution: the packaged facts are internally consistent. It says nothing about
whether the participant's software is correct or its workspace is safe.

## 6. What stays FER's, and what this adds

FER's execution contract is unchanged: `ExecutionRequest`/`ExecutionReceipt`, the adapter boundary
(`create`/`inspect`/`exec`/`collect`/`terminate`), and the verifier's seven checks. The unit is a **layer above** it:
FER executes one bounded task; the unit carries the habitat between executions.

The adapter gains nothing mandatory. A provider that can accept an image or a boot command can restore a unit; a provider
that cannot is simply not a restore target. This keeps the "no mandatory custodian dependency" boundary from
`docs/architecture-gate.md` intact: the unit is ours, so a provider's own snapshot format never becomes load-bearing.

## 7. Threats and limits, stated rather than designed around

- **The supplier can read what we give it.** Encryption (D4) is the only mitigation; without it, a vendor snapshot is a
  readable home directory. The custodian said plainly that anyone with organization access can read snapshots — our unit
  must be unreadable to them, and the vendor snapshot must contain nothing worth reading.
- **The supplier can lose what we give it.** 100 days, deletion on organization removal, database backups expiring in 30
  days. Our store is the source of truth; the vendor copy is a cache.
- **Restoring is not free.** 1 GiB units, 50 GB per organization, $49 credit — a participant image that grows silently will
  hit all three. D5's budget is the control.
- **The transfer path itself is hostile** on some networks (the ~16 KB cutoff). Resumable, connection-per-request transfers
  from an executor outside that network are the supported shape.
- **A custodian endpoint is best-effort**: a stopped Long-living Box is replaced "usually within ten minutes", so the
  endpoint must re-register and the participant must tolerate its absence.
- **No customer-managed keys today.** We encrypt around that; if the custodian later offers CMK or archive export, the
  design gets simpler, not different.

## 8. Open questions for the custodian

1. Is download/upload of a file-copy archive anywhere on the roadmap, even in a documented, versioned format? Our unit does
   not depend on it, but it would remove a whole transfer path.
2. Is customer-managed encryption (or "we cannot read your snapshot" in any form) planned?
3. May one participant hold several snapshots (a base plus a delta), given the 1 GiB per-snapshot cap?
4. How is "use" counted for a snapshot restored every 90 days — is starting a sandbox from it always a reset, including a
   failed start?
5. Does the files API stream a 1 GiB archive both ways, with resumable ranges, so a restore can run from a client that
   cannot keep a connection alive?

## 9. Next steps (nothing authorized here)

1. Owner reads this record and decides whether the unit is the right primitive before any slice is proposed.
2. If it is: the shape in §3 is small enough to prototype in `fer-poc` behind the existing adapter boundary, with the
   refusals in §5 as tests and no vendor involvement at all.
3. The two transport corrections the custodian found — connection-per-request downloads, and application-level egress
   probes — are independent, cheap, and should land regardless of this record's fate.
