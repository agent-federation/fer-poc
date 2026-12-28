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
   addresses and of `192.0.2.1` all "connected" and none answered). → Three different facts must not be confused:
   **transport success** (a request was sent), **transport health** (the connection is usable and progressing), and
   **application reachability** (the peer answered the protocol correctly). `connect()` proves none of them. A probe must
   validate the expected *response*, not merely that something replied; a TLS handshake, an HTTP error page or a captive
   portal is not reachability of our endpoint. This applies to the unit's own transfer health check as much as to the
   egress probe.

## 3. The decision

**D1. The portable unit is our archive, `P-UNIT`, and the vendor snapshot is a fast local restore.** The unit travels
through storage we control. A custodian's snapshot may accelerate a restore on that custodian; it is never the record of
the participant.

**D2. Sanitize a staging copy before snapshot, and never claim a scan proves the absence of secrets.** Since the custodian
cannot exclude paths, removal has to happen on our side before a snapshot is taken — but **on a staging copy, not the
participant's live home**: a publish step that deletes files from a running participant's home is destructive, and a
sanitize that fails halfway would leave the participant damaged.

A pattern scan is a **detector, not a proof**. Credentials appear in arbitrary JSON, logs, binaries, unusual filenames and
application-specific formats, and no scanner enumerates them. The guarantee is therefore stated as what it is:

- the manifest records, per path, `removed` (matched a pattern and was deleted) or **`uninspected`** (a format the scanner
  cannot read: binaries, archives, databases) with the reason;
- a unit with **any** `uninspected` path that is not attested is **refused** with `unit.unattested_content` — fail closed
  on ambiguity, rather than publish and hope;
- **an attestation is a named publisher's recorded claim, never a scanner's verdict, and never a proof.** Its shape is
  fixed here so that the refusal contract can depend on it:
  - **who**: a stable identity (a person or a service) recorded in the manifest, with the time;
  - **on what basis**: one of a closed set — `content-allowlisted` (the path is a known, regenerable artefact type on an
    explicit allowlist: a compiled binary, a package cache, a log — deleted or accepted by class, not by content),
    `removed-elsewhere` (the file is regenerated at restore and carries nothing), or `reviewed` (a person read it and states
    what they checked, in prose, in the manifest).
  - **no automatic "safe" verdict exists.** A scanner may only move a path to `removed` (it deleted it) or leave it
    `uninspected`. Automation cannot turn `uninspected` into "attested";
  - **`reviewed` is accountable**: the manifest carries the claim and the identity, and a restore surfaces it to the
    operator before any use, so the claim can be contradicted by the person who has to live with it.
- the record says plainly that a clean scan means "no pattern matched", never "no secret is present".

Secrets are restored at start from our own secret store, keyed by the participant reference.

**D3. The unit is self-describing and verifiable offline.** A `P-UNIT v0` is a package in two parts, and the split is
deliberate because of #F-03 (a seal that sits inside the ciphertext could not be checked before decrypting):

```
manifest.json        PLAINTEXT, outside the ciphertext. Canonical bytes are what the seal signs:
                     - participant: the opaque reference from D6 (never an id minted here)
                     - unitVersion, createdAt, sourceProvider
                     - payload: { alg, nonce, ciphertextSha256, ciphertextBytes }
                     - entries: [{ path, bytes, mode, sha256 }] — the manifest of the PLAINTEXT entries
                     - sanitize: [{ path, outcome: removed | uninspected, reason?, attestation? }]
                     - seal: { alg, keyId }
payload.bin          the ciphertext of the archive (tar.zst), AEAD-encrypted with the participant's key
seal.sig             signature over the canonical manifest bytes, made with the PACKAGE signing key named by
                     manifest.seal.keyId — the packager's integrity key, never the participant's identity or
                     authority key (D6)
```

`manifest.json` is the contract in two directions: an entry missing from it, or a file whose digest disagrees, fails the
unit; and a ciphertext whose `ciphertextSha256` disagrees with the manifest fails before any entry is read. Recomputing
every digest on restore is mandatory — the package arrives over a network the provider controls.

**D4. The unit is encrypted client-side, and the key never leaves us.** A copy that sits in vendor storage must be
unreadable to the vendor — that is the only answer to "no customer-managed keys" that does not require trusting a supplier
with the participant's home. The key is per participant, held in our secret store, and a unit without its key is
ciphertext, which is the intended failure.

**D5. The unit has a size budget, and publishing fails over it.** The custodian caps a file-copy snapshot at 1 GiB and the
organization at 50 GB, so the participant image is defined with a hard ceiling and an explicit exclusion list (execution
provider images, package caches, logs, build artefacts, anything regenerable). A unit over budget is refused, not truncated.

**D6. The unit carries an opaque participant reference and nothing that looks like identity.** P-UNIT must not become an
identity container, and FER must not define, issue or validate federation identity. The package therefore holds:

- an **opaque participant reference** — an identifier issued elsewhere (UIA/CORE), carried and compared byte-for-byte,
  never parsed for meaning and never minted here;
- **externally issued identity, lineage and authority artifacts, if any, as opaque blobs** — carried, never validated by
  this layer; whether they are current is the issuing system's decision, not the package's;
- the **package-integrity signing key**, which is the packager's key over the package's own bytes. It is **not** the
  participant's identity key and **not** an authority key, and a valid seal must never be presented as identity acceptance,
  trust or authorization.

A restore verifies that the package is internally consistent. Whether the participant is *entitled* to run is decided by
the systems that own identity and authority, before and after the transfer, not by this archive.

**D7. P-UNIT durability and the provider's snapshot cache are two different things.** P-UNIT storage is the **source of
truth** for a participant's existence, with its own versioning, integrity checks and retention policy; a participant exists
because its unit exists, not because a sandbox image does. The vendor snapshot is **best-effort cache maintenance**: it
makes a restore inside that supplier fast, and losing it costs a slow restore, never the participant.

That distinction removes the vendor's 100-day clock from the durability question entirely: a unit that is ours does not
expire because a supplier stopped counting it as used. A scheduled refresh of the vendor snapshot is therefore **optional**
— it exists only to keep the cache warm for a restore that is expected soon, and no participant's existence depends on it.
Separately, our own storage needs its own retention and recovery story (copies, verification schedule, deletion policy),
which this record names as required but does not decide.

## 4. Lifecycle

```
quiesce    ask the participant to stop writing (a cooperative lock; see the limitation below)
sanitize   delete credential-shaped files; record names + counts in the manifest      [refuses on a secret match]
archive    tar entries -> zstd; write manifest.json; seal
seal       digest the manifest; sign it; encrypt the archive with the participant key
publish    PUT to our storage under participant/unit/<version>; keep the previous N
-------------------------------------------------------------------------------------------
restore    fetch -> verify seal (plaintext manifest, no key needed) -> verify ciphertextSha256
           -> decrypt -> verify every entry digest -> unpack into a fresh home
hydrate    write secrets from our secret store; re-issue provider keys
handover   record {from: provider, to: provider, unit: vN} on the participant's ledger
```

**Quiescence is cooperative, not a consistency boundary.** The lock is honoured by the participant's own runtime; it does
not stop a compromised runtime, a process that does not cooperate, or another writer touching the same tree during
collection. The archive's *internal* consistency is what the manifest and the seal prove; the *snapshot-time* consistency of
the participant's files is not proven by them, and a restore must tolerate a unit collected while a file was mid-write
(the per-entry digest catches corruption, not semantic inconsistency). A provider-side snapshot or a stopped participant is
the only way to get closer, and this record does not claim one.

Every arrow is a named, logged step; a failure at `sanitize`, `seal` or `verify` stops the transfer rather than producing a
half-unit. `handover` is the record that makes the participant's history auditable across suppliers.

## 4a. Cryptographic decisions this record requires but does not make

The seal and the encryption are named above as requirements; their security depends on choices that must be made, written
down and tested **before** any implementation GO. None of them is decided here:

| Decision | What it fixes |
| --- | --- |
| **Canonicalisation** | the exact bytes a seal covers. JSON canonicalisation (key order, number form, unicode, duplicates) must be named and pinned by a test vector; two implementations that disagree make every seal unverifiable |
| **Signature algorithm and key size** | the packager's algorithm, chosen against a stated threat model, and recorded in the manifest so a verifier does not guess |
| **Encrypt, then seal (a detached seal), and the envelope layout** | the manifest is plaintext and the payload is ciphertext; the seal signs the canonical manifest, which includes `ciphertextSha256`. The seal therefore lives **outside** the ciphertext and is verifiable **before** decryption — the only arrangement in which a verifier with no key can still reject a rewritten package. The cost, stated: the seal is not confidential, and it reveals that a package exists, its participant reference and its key id. That is acceptable because none of those is a secret; the alternative (a seal inside the ciphertext) cannot be checked without the participant key, which would put the participant key in every verifier |
| **Key identification and rotation** | how a seal names the key it was made with, what rotation means for old units, and how a verifier selects a key from the participant's reference |
| **Verification-key provenance** | where the verifier's public keys come from and how that store is authenticated; a key store fetched over the same network as the unit is not a root of trust |
| **Revocation and historical verification** | whether a unit sealed by a since-revoked key still verifies, and what "verified as of when" means for a restore years later |
| **Binding** | that a seal binds the participant reference, the unit version, the entry manifest **and `ciphertextSha256`** as one canonical value, so a seal cannot be moved to another participant's unit, to a different version, or to a re-encrypted payload |
| **Encryption scheme and nonce discipline** | the AEAD (or envelope format), where nonces come from, and what a repeated nonce would cost |

A restore that cannot answer these from the package and a key store fails closed; "the seal says so" is not an answer.

## 5. Refusals

The unit's verifier returns named outcomes, never a boolean, in the same spirit as `verifyExecution`:

| Code | When |
| --- | --- |
| `unit.manifest_incomplete` | a file in the archive is absent from the manifest, or a manifest entry is absent from the archive |
| `unit.digest_mismatch` | any entry's recomputed sha256 disagrees with the manifest, or the decrypted payload's digest disagrees with `ciphertextSha256` before decryption |
| `unit.secret_detected` | the sanitize record is missing, or a published entry matches a credential pattern |
| `unit.over_budget` | the archive exceeds the size ceiling in force |
| `unit.unsupported_version` | the unit's version is not one this code can restore |
| `unit.seal_invalid` | the seal does not verify against the package verification key named by `manifest.seal.keyId` in the verifier's key store, or the canonical manifest bytes changed |
| `unit.unattested_content` | a path is `uninspected` and carries no attestation, or its attestation is not one of the closed bases above |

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
- **A package is not an identity document.** Anyone who can read a unit learns an opaque reference and whatever opaque
  artifacts were carried in it; nothing in it authorizes execution, and a valid seal is not a claim that the participant is
  trusted. That judgement stays with the systems that issue identity and authority.
- **A clean scan is not a clean archive.** The sanitize step can miss a credential in a format it cannot read, which is why
  an unverified `uninspected` path refuses the unit instead of being published quietly.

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
