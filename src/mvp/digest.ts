/**
 * Exact-byte `requestDigest` (readiness assessment §4.3).
 *
 * `requestDigest = "sha256:" + lowercase_hex(SHA-256(exact UTF-8 bytes of the
 * execute line excluding the terminating LF))`.
 *
 * There is deliberately no JSON canonicalization: key order, whitespace, escape
 * spelling and number spelling are part of the input. The digest covers the
 * bytes that were sent, not a parsed or default-applied object.
 */
import { createHash } from 'node:crypto'
import type { Digest } from '../contract.ts'

const LF = 0x0a

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

/**
 * The exact digest input for one NDJSON line: the bytes without one terminating
 * LF. Any other byte, including a CR before the LF, stays in the digest input.
 */
export function requestLineBytes(line: Uint8Array): Uint8Array {
  return line.length > 0 && line[line.length - 1] === LF ? line.subarray(0, line.length - 1) : line
}

/** Lowercase `sha256:<hex>` over the given bytes. */
export function sha256Digest(bytes: Uint8Array): Digest {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}

/**
 * Compute the request digest over the exact request-line bytes.
 *
 * A string argument is UTF-8 encoded once; the digest is never computed over a
 * re-serialization of the parsed request.
 */
export function requestDigest(line: Uint8Array | string): Digest {
  const bytes = typeof line === 'string' ? utf8(line) : line
  return sha256Digest(requestLineBytes(bytes))
}
