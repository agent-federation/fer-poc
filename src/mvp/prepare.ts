/**
 * Ingress preparation: parse one execute line, check the provider assertion,
 * then validate inline input bytes.
 *
 * Ordering is deliberate. The provider assertion fails closed before input
 * decoding, before lifecycle persistence and before any provider call.
 */
import { assertRequestProvider, resolveAdapterId, type TrustedAdapterConfig } from './identity.ts'
import { validateInputData, type ValidatedInputData } from './input-data.ts'
import { parseExecuteLine, type ParsedExecuteLine } from './request.ts'

export interface PrepareMvpOptions extends TrustedAdapterConfig {
  /** Trusted environment source. Defaults to `process.env`. */
  env?: Record<string, string | undefined>
}

export interface PreparedMvpRequest extends ParsedExecuteLine {
  /** Selected solely from trusted configuration. */
  adapterId: string
  inputData: ValidatedInputData
}

export function prepareMvpRequest(frame: Uint8Array, options: PrepareMvpOptions = {}): PreparedMvpRequest {
  const parsed = parseExecuteLine(frame)
  const adapterId = resolveAdapterId({ adapterId: options.adapterId }, options.env)
  assertRequestProvider(parsed.request, adapterId)
  const inputData = validateInputData(parsed.request)
  return { ...parsed, adapterId, inputData }
}
