/**
 * Inline input artifact transport and validation (readiness assessment §4.4).
 *
 * `inputData` carries bytes for every `request.inputs[].id` and nothing else. It
 * is decoded into an in-memory store; the MVP never maps an input id to an
 * arbitrary host path and never uses `FileArtifactStore`.
 */
import type { Digest } from '../contract.ts'
import { InMemoryArtifactStore } from '../store.ts'
import { sha256Digest } from './digest.ts'
import { MvpValidationError } from './errors.ts'
import type { MvpRequest } from './request.ts'
import { MVP_INPUT_LIMITS } from './version.ts'

/** Standard base64 alphabet with mandatory padding. */
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

/**
 * Decode standard base64 strictly.
 *
 * Rejects the URL-safe alphabet, whitespace, missing padding and non-canonical
 * trailing bits (a string that decodes but does not re-encode to itself).
 */
export function decodeStrictBase64(text: string): Uint8Array {
  if (!BASE64_PATTERN.test(text)) {
    throw new MvpValidationError('input_data_invalid_base64', 'Expected standard base64 with padding')
  }
  const decoded = Buffer.from(text, 'base64')
  if (decoded.toString('base64') !== text) {
    throw new MvpValidationError('input_data_invalid_base64', 'Base64 is not canonical')
  }
  return Uint8Array.from(decoded)
}

export interface InputDataMatch {
  missing: string[]
  extra: string[]
  duplicates: string[]
}

/** Exact 1:1 correspondence between request input ids and inputData ids. */
export function matchInputData(
  inputs: ReadonlyArray<{ id: string }>,
  inputData: ReadonlyArray<{ id: string }>,
): InputDataMatch {
  const expected = new Set(inputs.map(input => input.id))
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const entry of inputData) {
    if (seen.has(entry.id)) duplicates.add(entry.id)
    seen.add(entry.id)
  }
  return {
    missing: [...expected].filter(id => !seen.has(id)),
    extra: [...seen].filter(id => !expected.has(id)),
    duplicates: [...duplicates],
  }
}

export interface ValidatedInput {
  id: string
  bytes: Uint8Array
  digest: Digest
}

export interface ValidatedInputData {
  entries: ValidatedInput[]
  store: InMemoryArtifactStore
  totalBytes: number
}

/**
 * Validate `inputData` against `request.inputs` and build the in-memory store.
 *
 * Enforces the 1:1 id correspondence, strict base64, the per-input and total
 * decoded caps, the declared byte length and the declared SHA-256 digest. Every
 * failure is raised before lifecycle persistence or any provider call.
 */
export function validateInputData(request: MvpRequest): ValidatedInputData {
  const inputs = request.request.inputs
  const inputData = request.inputData
  if (inputData.length !== inputs.length) {
    throw new MvpValidationError('input_data_count_mismatch',
      `inputData has ${inputData.length} entries but the request declares ${inputs.length} inputs`)
  }
  const match = matchInputData(inputs, inputData)
  if (match.duplicates.length) {
    throw new MvpValidationError('input_data_duplicate', `Duplicate inputData ids: ${match.duplicates.join(', ')}`)
  }
  if (match.missing.length) {
    throw new MvpValidationError('input_data_missing', `Missing inputData for: ${match.missing.join(', ')}`)
  }
  if (match.extra.length) {
    throw new MvpValidationError('input_data_extra', `Unexpected inputData ids: ${match.extra.join(', ')}`)
  }

  const byId = new Map(inputData.map((entry, index) => [entry.id, { entry, index }]))
  const store = new InMemoryArtifactStore()
  const entries: ValidatedInput[] = []
  let totalBytes = 0

  for (const input of inputs) {
    const found = byId.get(input.id)
    if (!found) throw new MvpValidationError('input_data_missing', `Missing inputData for: ${input.id}`)
    const path = `inputData.${found.index}.data`
    const bytes = decodeStrictBase64(found.entry.data)
    if (bytes.length > MVP_INPUT_LIMITS.maxInputBytes) {
      throw new MvpValidationError('input_data_too_large',
        `Input ${input.id} is ${bytes.length} bytes, exceeding the ${MVP_INPUT_LIMITS.maxInputBytes}-byte per-input cap`, path)
    }
    totalBytes += bytes.length
    if (totalBytes > MVP_INPUT_LIMITS.maxTotalInputBytes) {
      throw new MvpValidationError('input_data_total_too_large',
        `Decoded inputs total ${totalBytes} bytes, exceeding the ${MVP_INPUT_LIMITS.maxTotalInputBytes}-byte cap`, path)
    }
    if (bytes.length !== input.bytes) {
      throw new MvpValidationError('input_data_byte_length_mismatch',
        `Input ${input.id} declares ${input.bytes} bytes but decoded to ${bytes.length}`, path)
    }
    const digest = sha256Digest(bytes)
    if (digest !== input.digest) {
      throw new MvpValidationError('input_data_digest_mismatch',
        `Input ${input.id} declares ${input.digest} but decoded bytes hash to ${digest}`, path)
    }
    store.set(input.id, bytes)
    entries.push({ id: input.id, bytes, digest })
  }

  return { entries, store, totalBytes }
}
