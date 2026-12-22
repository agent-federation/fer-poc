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
import { JsonLifecycleStore } from '../../lifecycle.ts'
import { MvpValidationError } from '../errors.ts'
import { resolveAdapterId } from '../identity.ts'
import { MVP_INPUT_LIMITS } from '../version.ts'
import { protocolError, runM2a } from '../m2a/runner.ts'
import { BoundedStderr, encodeResponseFrame, M2A_EXIT_CODES, readExecuteFrame } from '../m2a/transport.ts'
import { createLiveProviderRegistry, describeLiveConfig, loadSandcoveryLiveConfig } from './config.ts'

export async function main(
  input: AsyncIterable<Uint8Array> = process.stdin,
  env: Record<string, string | undefined> = process.env,
): Promise<number> {
  const diagnostics = new BoundedStderr()
  let config
  try {
    config = loadSandcoveryLiveConfig(env)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    diagnostics.write(`live configuration failed: ${message}\n`)
    return M2A_EXIT_CODES.FATAL
  }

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

  const adapterId = resolveAdapterId({}, env)
  const registry = createLiveProviderRegistry(config)
  const lifecyclePath = env.FER_MVP_LIFECYCLE?.trim() || 'tmp/fer-mvp/lifecycle.json'
  const lifecycle = new JsonLifecycleStore(lifecyclePath)
  diagnostics.write(`live configuration: ${JSON.stringify(describeLiveConfig(config))}\n`)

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
