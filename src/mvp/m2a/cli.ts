/**
 * M2a process entry point: one bounded execute frame in, one terminal frame out.
 *
 *   FER_MVP_PROVIDER=fake FER_MVP_LIFECYCLE=tmp/fer-mvp/lifecycle.json \
 *     bun run src/mvp/m2a/cli.ts < request.ndjson
 *
 * Trusted configuration (`FER_MVP_PROVIDER`) selects the adapter; the request's
 * `experiment.provider` is only an assertion. The fake provider is the only
 * registered M2a provider, so no live service or credential is reachable here.
 */
import { runMvpCli } from '../cli-runner.ts'
import { ConfiguredProviderRegistry } from '../termination.ts'
import { FakeExecutionProvider } from './fake-provider.ts'

export async function main(
  input: AsyncIterable<Uint8Array> = process.stdin,
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  return runMvpCli({
    input,
    env,
    registry: new ConfiguredProviderRegistry([new FakeExecutionProvider()]),
  })
}

if (import.meta.main) {
  process.exitCode = await main()
}
