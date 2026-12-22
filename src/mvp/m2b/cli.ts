/**
 * M2b live process entry point: one bounded execute frame in, one terminal frame out.
 *
 *   FER_MVP_PROVIDER=sandcovery FER_MVP_LIVE=1 \
 *   FER_MVP_SANDCOVERY_SLUG=e2b/2x4 \
 *   FER_MVP_SANDCOVERY_KEY_FILE=/run/secrets/sandcovery.key \
 *   FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD=27600 \
 *     bun run src/mvp/m2b/cli.ts < request.ndjson
 *
 * The image is optional: omitting it uses the provider default (E2B rejects
 * custom images). The fake provider is never registered here, and a missing or
 * unknown live configuration is a fatal, fail-closed error before any call.
 */
import { BoundedStderr } from '../m2a/transport.ts'
import { runMvpCli } from '../cli-runner.ts'
import { createLiveProviderRegistry, describeLiveConfig, loadSandcoveryLiveConfig } from './config.ts'
import { M2A_EXIT_CODES } from '../m2a/transport.ts'

export async function main(
  input: AsyncIterable<Uint8Array> = process.stdin,
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const diagnostics = new BoundedStderr()
  let config
  try {
    config = loadSandcoveryLiveConfig(env)
  } catch (error) {
    if (input === process.stdin) process.stdin.destroy()
    const message = error instanceof Error ? error.message : String(error)
    diagnostics.write(`live configuration failed: ${message}\n`)
    return M2A_EXIT_CODES.FATAL
  }

  diagnostics.write(`live configuration: ${JSON.stringify(describeLiveConfig(config))}\n`)
  return runMvpCli({
    input,
    env,
    registry: createLiveProviderRegistry(config),
  })
}

if (import.meta.main) {
  process.exitCode = await main()
}
