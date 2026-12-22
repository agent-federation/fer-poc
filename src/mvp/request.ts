/**
 * The experimental request envelope and its strict single-line parser
 * (readiness assessment §4.2, §4.3, §4.4 and §4.6).
 *
 * The v0.1 `ExecutionRequest` remains the inner envelope; this module only wraps
 * it. It does not modify `src/contract.ts`.
 */
import { z } from 'zod'
import { ExecutionRequestSchema, type Digest } from '../contract.ts'
import { requestDigest, requestLineBytes } from './digest.ts'
import { MvpValidationError } from './errors.ts'
import { MVP_INPUT_LIMITS, MVP_PROFILE, MVP_VERSION } from './version.ts'

/** Inline bytes for one request input. `id` must match exactly one `request.inputs[].id`. */
export const MvpInputDataSchema = z.object({
  id: z.string().trim().min(1).max(256),
  encoding: z.literal('base64'),
  data: z.string(),
}).strict()
export type MvpInputData = z.infer<typeof MvpInputDataSchema>

export const MvpExperimentSchema = z.object({
  profile: z.literal(MVP_PROFILE),
  /** An assertion checked against the adapter id from trusted configuration. */
  provider: z.string().trim().min(1).max(64),
}).strict()
export type MvpExperiment = z.infer<typeof MvpExperimentSchema>

/**
 * The MVP envelope.
 *
 * The profile is a schema refinement, not prose: `egress.mode` is `deny_all`,
 * `env` is absent, `placement.providers` is absent, and `inputData` ids are
 * unique. Caps that need decoded bytes, the 1:1 input correspondence and the
 * provider assertion are checked by `validateInputData` / `prepareMvpRequest`.
 */
export const MvpRequestSchema = z.object({
  mvpVersion: z.literal(MVP_VERSION),
  kind: z.literal('execute'),
  request: ExecutionRequestSchema,
  experiment: MvpExperimentSchema,
  inputData: z.array(MvpInputDataSchema).min(1).max(MVP_INPUT_LIMITS.maxInputs),
}).strict().superRefine((value, ctx) => {
  if (value.request.egress.mode !== 'deny_all') {
    ctx.addIssue({ code: 'custom', path: ['request', 'egress', 'mode'], message: 'MVP profile requires egress.mode = deny_all' })
  }
  if (value.request.env !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['request', 'env'], message: 'MVP profile forbids request.env' })
  }
  if (value.request.placement?.providers !== undefined) {
    ctx.addIssue({ code: 'custom', path: ['request', 'placement', 'providers'], message: 'MVP profile rejects placement.providers' })
  }
  const ids = new Set<string>()
  value.inputData.forEach((entry, index) => {
    if (ids.has(entry.id)) {
      ctx.addIssue({ code: 'custom', path: ['inputData', index, 'id'], message: `Duplicate inputData id: ${entry.id}` })
    }
    ids.add(entry.id)
  })
})
export type MvpRequest = z.infer<typeof MvpRequestSchema>

export interface ParsedExecuteLine {
  request: MvpRequest
  /** SHA-256 over the exact request-line bytes, excluding the terminating LF. */
  requestDigest: Digest
  /** The exact digest input bytes. */
  requestLine: Uint8Array
}

const decodeUtf8 = (bytes: Uint8Array): string => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch (error) {
    throw new MvpValidationError('protocol_error', 'Request line is not valid UTF-8', undefined, { cause: error })
  }
}

const isWhitespace = (char: string | undefined): boolean =>
  char === ' ' || char === '\t' || char === '\n' || char === '\r'

function skipWhitespace(text: string, index: number): number {
  let i = index
  while (i < text.length && isWhitespace(text[i])) i += 1
  return i
}

function skipString(text: string, index: number): number {
  let i = index + 1
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '"') return i + 1
    i += 1
  }
  return i
}

function scanValue(text: string, index: number, path: string): number {
  const start = skipWhitespace(text, index)
  const char = text[start]
  if (char === '"') return skipString(text, start)
  if (char === '{') return scanObject(text, start, path)
  if (char === '[') return scanArray(text, start, path)
  let i = start
  while (i < text.length && !isWhitespace(text[i]) && text[i] !== ',' && text[i] !== ']' && text[i] !== '}') i += 1
  return i
}

function scanObject(text: string, index: number, path: string): number {
  const seen = new Set<string>()
  let i = skipWhitespace(text, index + 1)
  if (text[i] === '}') return i + 1
  while (i < text.length) {
    if (text[i] !== '"') throw new MvpValidationError('protocol_error', `Malformed object at ${path || '<root>'}`)
    const keyEnd = skipString(text, i)
    // The text already parsed as JSON, so the key token is a valid JSON string.
    const key = JSON.parse(text.slice(i, keyEnd)) as string
    if (seen.has(key)) {
      throw new MvpValidationError('protocol_error', `Duplicate object key "${key}" at ${path || '<root>'}`)
    }
    seen.add(key)
    i = skipWhitespace(text, keyEnd)
    if (text[i] !== ':') throw new MvpValidationError('protocol_error', `Malformed object at ${path || '<root>'}`)
    i = scanValue(text, i + 1, path ? `${path}.${key}` : key)
    i = skipWhitespace(text, i)
    if (text[i] === ',') {
      i = skipWhitespace(text, i + 1)
      continue
    }
    if (text[i] === '}') return i + 1
    throw new MvpValidationError('protocol_error', `Malformed object at ${path || '<root>'}`)
  }
  return i
}

function scanArray(text: string, index: number, path: string): number {
  let i = skipWhitespace(text, index + 1)
  if (text[i] === ']') return i + 1
  let item = 0
  while (i < text.length) {
    i = scanValue(text, i, `${path}[${item}]`)
    item += 1
    i = skipWhitespace(text, i)
    if (text[i] === ',') {
      i = skipWhitespace(text, i + 1)
      continue
    }
    if (text[i] === ']') return i + 1
    throw new MvpValidationError('protocol_error', `Malformed array at ${path || '<root>'}`)
  }
  return i
}

/**
 * Reject duplicate object keys, which `JSON.parse` silently collapses to the
 * last value. The line has already parsed as JSON, so this only needs to walk
 * valid JSON structure.
 */
export function assertNoDuplicateKeys(text: string): void {
  scanValue(text, 0, '')
}

/**
 * Parse exactly one `execute` line.
 *
 * Enforces, in order: the 256 KiB line cap (over the digest input bytes), one
 * line only, strict UTF-8, valid JSON, no duplicate object keys, then the MVP
 * runtime schema. The digest is computed over the bytes that were received,
 * never over a re-serialization of the parsed object.
 */
export function parseExecuteLine(frame: Uint8Array): ParsedExecuteLine {
  const line = requestLineBytes(frame)
  if (line.length === 0) throw new MvpValidationError('protocol_error', 'Empty request line')
  if (line.length > MVP_INPUT_LIMITS.maxRequestLineBytes) {
    throw new MvpValidationError('protocol_error',
      `Request line is ${line.length} bytes, exceeding the ${MVP_INPUT_LIMITS.maxRequestLineBytes}-byte cap`)
  }
  if (line.includes(0x0a)) {
    throw new MvpValidationError('protocol_error', 'Request frame contains more than one line')
  }
  const text = decodeUtf8(line)
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    throw new MvpValidationError('protocol_error', 'Request line is not valid JSON', undefined, { cause: error })
  }
  assertNoDuplicateKeys(text)
  const parsed = MvpRequestSchema.safeParse(value)
  if (!parsed.success) {
    const issues = parsed.error.issues.map(issue => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
    throw new MvpValidationError('request_invalid', issues.join('; '), parsed.error.issues[0]?.path.join('.'))
  }
  return { request: parsed.data, requestDigest: requestDigest(line), requestLine: line }
}
