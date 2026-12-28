# Layer-3 egress probe semantics (fer-poc#67)

**Status:** documentation for the egress probe's semantics. It defines no new verifier check and
does not change the execution contract.

**Context:** [fer-poc#67](https://github.com/agent-federation/fer-poc/issues/67) records that a
blocked connection on E2B still completes the TCP handshake and then stays silent. The custodian
reproduced this on 2026-12-28 against the three addresses this project had tested and against
`192.0.2.1`, which is reserved for documentation: all four connected and none answered.

**Correction of record:** issue #92 was retracted in favour of this issue. Its claim was a
measurement error on our side, not a provider-isolation defect, and the custodian's reproduction is
the record of it.

## The four egress evidence layers

Egress evidence has four distinct layers. A lower layer never stands in for a higher one.

| Layer | What it is | What it proves | What it does not prove |
| --- | --- | --- | --- |
| 1. Policy requested | FER sends an explicit egress policy in the request | What FER asked for | That the provider applied it |
| 2. Policy reported | The provider echoes or reports a policy | That the request was understood as sent | That enforcement is real |
| 3. Policy probed | A test sends an application-level request from inside the sandbox | What one request from one process observed at one moment | Provider-side enforcement, the sandbox boundary, earlier or later traffic |
| 4. Policy attested | An independent attestation of enforcement | Would be a provider-side verified claim | Nothing FER computes today |

FER verifies layer 1 against layer 2 and can record a layer-3 probe. It does not provide layer 4.
`README.md` ("Verification boundaries") and `docs/architecture-gate.md` (invariant 4) carry the
short form of this rule and point here.

## Layer-3 semantics

A layer-3 probe is application-level: it sends a request and classifies the answer.

- **`denied`** — a request was sent and no reply arrived inside a bounded time.
- **`allowed`** — the peer answered: a reply arrived, or the connection was refused outright (the
  network answered; it is not blocking).
- **`unreachable`** — no request could be delivered: the name did not resolve, the connection
  attempt timed out before a handshake, a transport error occurred, or the probe was cancelled.
  This is not evidence either way and must not be recorded as `denied`.

A completed TCP handshake is evidence of nothing: not of reachability and not of denial. A probe
that classifies "the socket opened" as reachable produces only false positives on a backend like
E2B.

The run as a whole is `denied` only when every target is `denied`; any answer makes it `allowed`;
anything else is `unreachable`. The probe has exactly one time bound, the ceiling for a silent peer,
so a backend that swallows a connection attempt cannot stall it.

## Implementation and the fake peer

- `src/mvp/m2a/egress-probe.ts` implements the probe with the three classifications above.
- `src/mvp/m2a/fake-egress-peer.ts` is the provider-neutral fake: a loopback peer that completes
  the handshake and never replies, one that answers the request, one that refuses it, and one whose
  name does not resolve.
- `tests/mvp/m2a-egress-probe.spec.ts` pins each classification. The handshake-only peer is
  classified `denied`, and the same test first shows that the old handshake-based probe calls that
  peer `allowed` — so the test fails against the old probe instead of passing by accident.

## What a probe result does not claim

Layer 3 does not verify isolation, and no document or check in this repository claims that
isolation was verified. A `denied` result must not be read as one. The result applies to one
request from one process at one moment; it says nothing about provider-side policy, the sandbox
boundary, or data transferred before the probe ran.

## The M2b run-sheet probe

`docs/mvp/m2b-experiment-run-sheet.md` §2 uses `curl -sS --max-time 5` on `https://example.com`,
which requires a reply: a connection that completes the handshake and then stays silent exits
non-zero and records `EGRESS_BLOCKED`. Do not replace it with a connect-only check (`nc -z`, a bare
`connect()`, `curl` without a completed request): such a check would record `EGRESS_OPEN` inside a
`deny_all` sandbox.
