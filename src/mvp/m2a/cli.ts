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
import { JsonLifecycleStore } from '../../lifecycle.ts'
import { MvpValidationError } from '../errors.ts'
import { resolveAdapterId } from '../identity.ts'
import { ConfiguredProviderRegistry } from '../termination.ts'
import { MVP_INPUT_LIMITS } from '../version.ts'
import { FakeExecutionProvider } from './fake-provider.ts'
import { protocolError, runM2a } from './runner.ts'
import { BoundedStderr, encodeResponseFrame, M2A_EXIT_CODES, readExecuteFrame } from './transport.ts'

export async function main(input: AsyncIterable<Uint8Array> = process.stdin): Promise<number> {
  const diagnostics = new BoundedStderr()
  let frame: Uint8Array
  try {
    frame = await readExecuteFrame(input, MVP_INPUT_LIMITS.maxRequestLineBytes)
  } catch (error) {
    if (input === process.stdin) process.stdin.destroy()
    const message = error instanceof Error ? error.message : String(error)
    const code = error instanceof MvpValidationError ? error.code : 'internal_error'
    const response = protocolError(code, message)
    const encoded = encodeResponseFrame(response, MVP_INPUT_LIMITS.maxRequestLineBytes)
    if (encoded) process.stdout.write(encoded.bytes)
    diagnostics.write(`input framing failed: ${message}\n`)
    return error instanceof MvpValidationError ? M2A_EXIT_CODES.PROTOCOL : M2A_EXIT_CODES.FATAL
  }

  const adapterId = resolveAdapterId({}, process.env)
  const registry = new ConfiguredProviderRegistry([new FakeExecutionProvider()])
  const lifecyclePath = process.env.FER_MVP_LIFECYCLE?.trim() || 'tmp/fer-mvp/lifecycle.json'
  const lifecycle = new JsonLifecycleStore(lifecyclePath)

  const controller = new AbortController()
  const onSignal = (signal: NodeJS.Signals): void => {
    diagnostics.write(`received ${signal}; requesting bounded teardown\n`)
    controller.abort(new Error(`received ${signal}`))
  }
  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  try {
    const outcome = await runM2a({
      frame,
      registry,
      adapterId,
      lifecycle,
      signal: controller.signal,
      diagnostics,
    })
    if (outcome.frame) process.stdout.write(outcome.frame)
    return outcome.exitCode
  } catch (error) {
    // runM2a classifies its own failures; this is the last-resort §4.6 guard.
    const message = `Unclassified runner failure: ${error instanceof Error ? error.message : String(error)}`
    const encoded = encodeResponseFrame(protocolError('internal_error', message), MVP_INPUT_LIMITS.maxRequestLineBytes)
    if (encoded) process.stdout.write(encoded.bytes)
    diagnostics.write(`${message}\n`)
    return M2A_EXIT_CODES.FATAL
  } finally {
    process.off('SIGINT', onSignal)
    process.off('SIGTERM', onSignal)
  }
}

if (import.meta.main) {
  process.exitCode = await main()
}
