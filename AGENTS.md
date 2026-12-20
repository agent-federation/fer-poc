# Repository conventions

- Use Bun 1.4.x. Run `bun run check` before proposing a change.
- The live E2B test is opt-in: `SANDCOVERY_API_KEY=... bun run test:e2e`. Never commit a key.
- Keep the FER contract provider-neutral. Provider-specific behavior belongs in `src/providers/`.
- Always send an explicit egress policy. Never rely on a provider default.
- A create that fails after provisioning must clean up the sandbox.
- Treat provider metadata and producer claims as untrusted. The verifier recomputes what it can
  and reports limitations for what it cannot.
- PAP is an optional evidence export, not a runtime dependency. Do not turn a PAP `PASS` into an
  execution-correctness claim.
- Conventional Commits; issues and pull requests in English.