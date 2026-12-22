/**
 * Bounded NDJSON process transport (readiness assessment §4.6).
 *
 * One execute frame in, at most one terminal frame out. Frames are never
 * truncated: an oversize input is rejected before parsing, and an oversize
 * response is replaced by an error frame or reported as a fatal failure.
 */
import { utf8 } from '../digest.ts'
import { MvpValidationError } from '../errors.ts'
import { MvpResponseSchema, type MvpResponse } from '../response.ts'
import { MVP_INPUT_LIMITS } from '../version.ts'
import { M2A_LIMITS } from './limits.ts'

/** Process exit semantics from §4.6. The harness treats any non-zero as failed. */
export const M2A_EXIT_CODES = {
  /** A terminal frame was written (including an execution-level error). */
  TERMINAL: 0,
  /** Protocol/input error without a terminal frame, or an explicit protocol error frame. */
  PROTOCOL: 2,
  /** Fatal internal failure. */
  FATAL: 3,
} as const
export type M2aExitCode = typeof M2A_EXIT_CODES[keyof typeof M2A_EXIT_CODES]

/**
 * Read one bounded NDJSON frame from a stream.
 *
 * The cap applies to the request line excluding one terminating LF, so at most
 * `maxLineBytes + 1` bytes are read. Everything after that is rejected before
 * any parsing, provider selection or lifecycle persistence.
 */
export async function readExecuteFrame(
  stream: AsyncIterable<Uint8Array>,
  maxLineBytes: number = MVP_INPUT_LIMITS.maxRequestLineBytes,
): Promise<Uint8Array> {
  const maxRead = maxLineBytes + 1
  const chunks: Uint8Array[] = []
  let total = 0
  for await (const chunk of stream) {
    total += chunk.length
    if (total > maxRead) {
      throw new MvpValidationError(
        'protocol_error',
        `Input exceeds the ${maxLineBytes}-byte request-line cap (read more than ${maxRead} bytes)`,
      )
    }
    chunks.push(Uint8Array.from(chunk))
  }
  const frame = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    frame.set(chunk, offset)
    offset += chunk.length
  }
  return frame
}

export interface EncodedFrame {
  response: MvpResponse
  bytes: Uint8Array
  text: string
}

/**
 * Validate and encode one terminal frame, including its terminating LF.
 *
 * Returns `undefined` when the frame would exceed `maxBytes`. The caller must
 * then emit a smaller error frame or fail; it must not slice the frame.
 */
export function encodeResponseFrame(response: MvpResponse, maxBytes: number): EncodedFrame | undefined {
  const parsed = MvpResponseSchema.parse(response)
  const text = `${JSON.stringify(parsed)}\n`
  const bytes = utf8(text)
  return bytes.length > maxBytes ? undefined : { response: parsed, bytes, text }
}

/**
 * Diagnostic stderr with a hard byte cap and an explicit truncation marker.
 *
 * stdout stays protocol-only; this is the only place unbounded diagnostics go.
 */
export class BoundedStderr {
  private writtenBytes = 0
  private markerWritten = false

  constructor(
    private readonly sink: (text: string) => void = text => { process.stderr.write(text) },
    readonly maxBytes: number = M2A_LIMITS.maxStderrBytes,
  ) {}

  get bytesWritten(): number {
    return this.writtenBytes
  }

  get truncated(): boolean {
    return this.markerWritten
  }

  write(text: string): void {
    if (this.writtenBytes >= this.maxBytes) {
      this.writeMarker()
      return
    }
    const bytes = Buffer.from(text, 'utf8')
    const remaining = this.maxBytes - this.writtenBytes
    if (bytes.length <= remaining) {
      this.writtenBytes += bytes.length
      this.sink(text)
      return
    }
    this.sink(bytes.subarray(0, remaining).toString('utf8'))
    this.writtenBytes = this.maxBytes
    this.writeMarker()
  }

  private writeMarker(): void {
    if (this.markerWritten) return
    this.markerWritten = true
    this.sink(`\n[stderr truncated at ${this.maxBytes} bytes]\n`)
  }
}
