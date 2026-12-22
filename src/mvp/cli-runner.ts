/**
 * Shared bounded process transport for the M2a/M2b entry points.
 *
 * One execute frame in, at most one terminal frame out. The caller owns provider
 * selection; this module only reads the frame, opens the lifecycle store, runs
 * the bounded runner with signal-driven teardown, and classifies transport
 * failures.
 */
import { JsonLifecycleStore } from '../lifecycle.ts'
import { MvpValidationError } from './errors.ts'
import { resolveAdapterId } from './identity.ts'
import type { ConfiguredProviderRegistry } from './termination.ts'
import { MVP_INPUT_LIMITS } from './version.ts'
import { protocolError, runM2a } from './m2a/runner.ts'
import { BoundedStderr, encodeResponseFrame, M2A_EXIT_CODES, readExecuteFrame } from './m2a/transport.ts'

export interface MvpCliOptions {
  input: AsyncIterable<Uint8Array>
  env: Record<string, string | undefined>
  registry: ConfiguredProviderRegistry
}

export async function runMvpCli(options: MvpCliOptions): Promise<number> {
  const diagnostics = new BoundedStderr()
  let frame: Uint8Array
  try {
    frame = await readExecuteFrame(options.input, MVP_INPUT_LIMITS.maxRequestLineBytes)
  } catch (error) {
    if (options.input === process.stdin) process.stdin.destroy()
    const message = error instanceof Error ? error.message : String(error)
    const code = error instanceof MvpValidationError ? error.code : 'internal_error'
    const response = protocolError(code, message)
    const encoded = encodeResponseFrame(response, MVP_INPUT_LIMITS.maxRequestLineBytes)
    if (encoded) process.stdout.write(encoded.bytes)
    diagnostics.write(`input framing failed: ${message}\n`)
    return error instanceof MvpValidationError ? M2A_EXIT_CODES.PROTOCOL : M2A_EXIT_CODES.FATAL
  }

  const adapterId = resolveAdapterId({}, options.env)
  const lifecyclePath = options.env.FER_MVP_LIFECYCLE?.trim() || 'tmp/fer-mvp/lifecycle.json'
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
      registry: options.registry,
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
