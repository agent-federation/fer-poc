/**
 * Bounds for the M2a experimental process transport.
 *
 * The request-line cap is frozen by M0 (`MVP_INPUT_LIMITS`). These are the
 * additional process-level bounds: diagnostic stderr and the response frame.
 * They never loosen a request limit; they only bound what the runner emits.
 */
export const M2A_LIMITS = {
  /** Diagnostic stderr is capped; the marker itself is allowed past the cap. */
  maxStderrBytes: 64 * 1024,
  /** Independent teardown bound. The caller's execution signal never shortens it. */
  defaultTeardownTimeoutMs: 30_000,
  /** Envelope/metadata room above the base64 expansion of the output bytes. */
  responseOverheadBytes: 128 * 1024,
} as const

/**
 * The response frame cap for one request.
 *
 * Artifacts are already capped at `request.limits.maxOutputBytes` decoded, so
 * base64 expansion (4/3) plus a fixed envelope allowance bounds the largest
 * honest response. A response that cannot fit is reported as an error frame,
 * never silently truncated.
 */
export function responseFrameCap(maxOutputBytes: number): number {
  return Math.ceil((maxOutputBytes * 4) / 3) + M2A_LIMITS.responseOverheadBytes
}
