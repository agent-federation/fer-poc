# Repository conventions

- Use Bun 1.4.x. Run `bun run check` before proposing a change.
- The live E2B test is opt-in: `SANDCOVERY_API_KEY=... bun run test:e2e`. Never commit a key.
- Keep the FER contract provider-neutral. Provider-specific behavior belongs in `src/providers/`.
- Always send an explicit egress policy. Never rely on a provider default.
- A create that fails after provisioning must clean up the sandbox.
- Treat provider metadata and producer claims as untrusted. The verifier recomputes what it can
  and reports limitations for what it cannot.
- Lifecycle reconciliation tests use the provider-neutral fake adapter first. Sandcovery is one
  backend, not the definition of the contract.
- Keep `cleanup_confirmed`, `cleanup_unknown` and `cleanup_failed` distinct. Never report a
  resource as destroyed without adapter confirmation; a non-`completed` terminate status is a
  failure.
- Lifecycle store instances for the same normalized path share state and a write queue in-process;
  reconciliation claims a bounded lease before calling the provider, and cross-process locking is
  still explicitly out of scope.
- Never infer a successful teardown from an exception-free call. Only `state: 'completed'` confirms
  cleanup.
- Reconciliation is bounded: no background loop, no task re-execution, no scheduler.
- Do not build protocol semantics on provider idempotency claims without an experiment or explicit
  documentation; record the result in `docs/reconciliation.md`.
- PAP is an optional evidence export, not a runtime dependency. Do not turn a PAP `PASS` into an
  execution-correctness claim.
- Conventional Commits; issues and pull requests in English.