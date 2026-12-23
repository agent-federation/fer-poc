# B2 owner decisions (D1–D9)

**Status:** OWNER DECISION RECORD · D1–D9 accepted · **no B2 Implementation GO** · no contract, schema, M0 or runtime change.
**Repository:** `agent-federation/fer-poc`, `main` @ `8ca781a` (B2 design audit merged, PR #48).
**Source:** owner comment on PR #48, <https://github.com/agent-federation/fer-poc/pull/48#issuecomment-8009488164>, comment id `8009488164`, author `it-start`, created `2026-12-23T21:27:51Z`.
**Pinned contract:** FER execution contract `v0.2.3.3.11`, `c10f0fecdd56429ae84ae3a724f8871326f4a00f`, `DRAFT / NOT NORMATIVE` (unchanged).
**Reproduction rule:** the decision text below is reproduced verbatim from the source comment. Nothing is paraphrased or reinterpreted, and this record grants no GO.

Option letters are decision alternatives, not the FER A/B/C validation levels.

| ID | Topic | Accepted option |
| --- | --- | --- |
| D1 | capability input and normalization | A |
| D2 | B2 ingress subset | A |
| D3 | structural versus semantic validation | D |
| D4 | `CA-09` TTL versus deadline enforcement | A |
| D5 | `CL-04` duplicate observation scope | A |
| D6 | `CL-06` providerResponses-only determination | C |
| D7 | M0 projection boundary | A |
| D8 | M0-G1 / M0-G3 gaps | A |
| D9 | B2 completion boundary | A |

## Verbatim decision record

```markdown
## B2 owner decisions — D1–D9

Owner decisions confirmed by the project owner in this discussion. This comment records the decisions against the B2 design audit; it does **not** grant B2 Implementation GO.

### D1 — capability input and normalization: A
B2 receives raw, structurally validated `ProviderCapabilities`. B2 does not perform attestation validation or time-dependent normalization. It reads only raw values required by context-independent B2 predicates; caller-supplied “normalized” claims are not trusted. Context-dependent normalization remains in C.

### D2 — B2 ingress subset: A
The B2-specific ingress subset is `{capabilities, providerResponses, destructionObservations}`, with strict A-level schemas in the §10.1 step-1 domain. Existing request/receipt/artifacts remain in their existing ingress/interface and are not duplicated in the new B2 subset. A-level validation is authoritative; no substitute B2-local shape guard.

### D3 — structural versus semantic validation: D
Split validation by responsibility: envelope/shape/types/required fields/unknown fields/allowed schema values belong to A structural validation; cross-object and semantic constraints belong to B predicates where already defined. Specify the exact field boundary and avoid competing schema validators. Reconcile CT-05/CA-01 references with contract/1 without inventing or duplicating predicates.

### D4 — CA-09 TTL versus deadline enforcement: A
`ttl.value === 'unsupported'` → FAIL. Other TTL values do not prove deadline enforcement; deadline enforcement remains deferred to C. Do not invent evidence.

### D5 — CL-04 duplicate observation scope: A
Any duplicate `destructionObservations[].observationId` causes `cleanup/1` FAIL with `fer.integrity.destruction-observation-invalid`. Apply uniqueness to the full observations array; do not narrow it to selected observation kinds.

### D6 — CL-06 providerResponses-only determination: C
`providerResponses` alone cannot establish provenance. If no independently authenticated evidence source is available, absence-kind confirmation remains unknown/INCOMPLETE, with the required trust/integrity limitations. Digest matching establishes internal consistency, not authenticity or provenance. Do not add source-binding fields or change the contract. This decision does not assume every absence-kind observation is necessarily response-only when independent authenticated evidence exists.

### D7 — M0 projection boundary: A
Preserve the existing `capability-context-applicability-undetermined` projection rejection. B2 predicates may be implemented/tested independently, but must not silently convert undetermined applicability into `required-unavailable`. Q9-B remains design-only; no M0 projection change is authorized.

### D8 — M0-G1 / M0-G3 gaps: A
Accept these as known limitations outside B2 scope. Do not introduce M0 corrective changes as part of B2. Do not claim that current M0 fully preserves all §11.0 limitations/diagnostics; account for possible loss under `ADMISSION_INCOMPLETE` / `ADMISSION_FAIL`.

### D9 — B2 completion boundary: A
Treat B2 as a standalone predicate-level slice; do not require B3/C completion to finish B2. Individual context-independent B2 predicates may PASS, while checks remain INCOMPLETE where B3/C predicates are deferred. `capabilities/1` must not PASS with unresolved capability predicates; `cleanup/1` must not report confirmed cleanup without the required confirmations. FAIL retains precedence over INCOMPLETE.

### Scope and authorization
- Decisions D1–D9 are owner decisions for the B2 design.
- No contract, schema, M0, or runtime changes are authorized by this record.
- **B2 Implementation GO has not been granted.** It requires a separate explicit owner authorization.
- B3 and C remain separate stages and are not implicitly authorized.
```

## Record effect

The nine-predicate B2 inventory is unchanged: `CA-02`–`CA-05`, `CA-07`–`CA-09`, `CL-04`, `CL-06`. The decisions close the owner-question set of `docs/experimental/b2-design-audit.md` §5 (`B2-D1`–`B2-D9`); they do not authorize implementation, and `R10` (owner GO) remains open. The derived design detail required to close readiness criteria R3 and R5 is recorded separately in `docs/experimental/b2-readiness-package.md` and is not attributed to the owner.
