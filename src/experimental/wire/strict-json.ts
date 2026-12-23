/**
 * EXPERIMENTAL / NON-NORMATIVE: strict JSON ingress for the FER v0.2 evaluator.
 *
 * The pinned contract states its strict parsing rules for supplied artifacts in
 * §11.4 (strict UTF-8, no lossy decoding, duplicate object keys rejected,
 * non-finite numbers rejected). The E1a issue applies the same fail-closed
 * boundary to ExecutionRequest bytes. This module implements only that parser;
 * it does not validate a request shape or compute any digest.
 */

/** Default ingress cap for one ExecutionRequest document (4 MiB). */
export const DEFAULT_MAX_JSON_BYTES = 4 * 1024 * 1024

/** Absolute byte ceiling: call-site configuration cannot raise the cap above this. */
export const MAX_JSON_BYTES_HARD_CEILING = 64 * 1024 * 1024

/** Default maximum container nesting depth. */
export const DEFAULT_MAX_JSON_DEPTH = 128

/** Absolute depth ceiling: call-site configuration cannot raise the cap above this. */
export const MAX_JSON_DEPTH_HARD_CEILING = 256

export type JsonObject = { [key: string]: JsonValue }
export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject

export type StrictJsonProblemCode =
  | 'input-too-large'
  | 'invalid-utf8'
  | 'invalid-json'
  | 'duplicate-key'
  | 'invalid-unicode-scalar'
  | 'non-finite-number'
  | 'depth-exceeded'
  | 'invalid-option'

export type StrictJsonProblem = {
  code: StrictJsonProblemCode
  detail: string
  /** Offset in the decoded text (UTF-16 code units), when the failure has one. */
  offset?: number
}

export type StrictJsonParseResult =
  | { ok: true; value: JsonValue }
  | { ok: false; problem: StrictJsonProblem }

export type StrictJsonOptions = {
  maxBytes?: number
  maxDepth?: number
}

class JsonParseFailure extends Error {
  readonly problem: StrictJsonProblem

  constructor(problem: StrictJsonProblem) {
    super(problem.detail)
    this.name = 'JsonParseFailure'
    this.problem = problem
  }
}

function resolvePositiveIntegerOption(
  value: number | undefined,
  fallback: number,
  ceiling: number,
  name: string,
): { ok: true; value: number } | { ok: false; problem: StrictJsonProblem } {
  if (value === undefined) return { ok: true, value: fallback }
  if (!Number.isFinite(value) || !Number.isInteger(value) || value <= 0) {
    return {
      ok: false,
      problem: { code: 'invalid-option', detail: `${name} must be a finite positive integer, got ${String(value)}` },
    }
  }
  if (value > ceiling) {
    return {
      ok: false,
      problem: { code: 'invalid-option', detail: `${name} ${value} exceeds the hard ceiling ${ceiling}` },
    }
  }
  return { ok: true, value }
}

const isHexDigit = (code: number): boolean =>
  (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66)

const hexValue = (code: number): number =>
  code <= 0x39 ? code - 0x30 : code <= 0x46 ? code - 0x41 + 10 : code - 0x61 + 10

class StrictJsonParser {
  private index = 0

  constructor(
    private readonly text: string,
    private readonly maxDepth: number,
  ) {}

  parse(): JsonValue {
    this.skipWhitespace()
    const value = this.parseValue(0)
    this.skipWhitespace()
    if (this.index !== this.text.length) {
      this.fail('invalid-json', 'trailing data after the JSON value')
    }
    return value
  }

  private fail(code: StrictJsonProblemCode, detail: string): never {
    throw new JsonParseFailure({ code, detail, offset: this.index })
  }

  private skipWhitespace(): void {
    while (this.index < this.text.length) {
      const code = this.text.charCodeAt(this.index)
      if (code !== 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return
      this.index++
    }
  }

  private parseValue(depth: number): JsonValue {
    if (this.index >= this.text.length) this.fail('invalid-json', 'unexpected end of input')
    const char = this.text[this.index]!
    if (char === '{') return this.parseObject(depth)
    if (char === '[') return this.parseArray(depth)
    if (char === '"') return this.parseString()
    if (char === '-' || (char >= '0' && char <= '9')) return this.parseNumber()
    if (this.text.startsWith('true', this.index)) {
      this.index += 4
      return true
    }
    if (this.text.startsWith('false', this.index)) {
      this.index += 5
      return false
    }
    if (this.text.startsWith('null', this.index)) {
      this.index += 4
      return null
    }
    this.fail('invalid-json', `unexpected character ${JSON.stringify(char)}`)
  }

  private parseObject(depth: number): JsonObject {
    if (depth >= this.maxDepth) {
      this.fail('depth-exceeded', `JSON nesting exceeds the maximum depth of ${this.maxDepth}`)
    }
    this.index++ // {
    const object: JsonObject = {}
    this.skipWhitespace()
    if (this.text[this.index] === '}') {
      this.index++
      return object
    }
    for (;;) {
      this.skipWhitespace()
      if (this.text[this.index] !== '"') this.fail('invalid-json', 'object key must be a string')
      const key = this.parseString()
      if (Object.hasOwn(object, key)) {
        this.fail('duplicate-key', `duplicate object key ${JSON.stringify(key)}`)
      }
      this.skipWhitespace()
      if (this.text[this.index] !== ':') this.fail('invalid-json', "expected ':' after object key")
      this.index++
      this.skipWhitespace()
      const value = this.parseValue(depth + 1)
      // defineProperty, not assignment: a key named "__proto__" is ordinary data
      // and must never mutate the object prototype.
      Object.defineProperty(object, key, { value, enumerable: true, configurable: true, writable: true })
      this.skipWhitespace()
      const separator = this.text[this.index]
      if (separator === ',') {
        this.index++
        continue
      }
      if (separator === '}') {
        this.index++
        return object
      }
      this.fail('invalid-json', "expected ',' or '}' in object")
    }
  }

  private parseArray(depth: number): JsonValue[] {
    if (depth >= this.maxDepth) {
      this.fail('depth-exceeded', `JSON nesting exceeds the maximum depth of ${this.maxDepth}`)
    }
    this.index++ // [
    const array: JsonValue[] = []
    this.skipWhitespace()
    if (this.text[this.index] === ']') {
      this.index++
      return array
    }
    for (;;) {
      this.skipWhitespace()
      array.push(this.parseValue(depth + 1))
      this.skipWhitespace()
      const separator = this.text[this.index]
      if (separator === ',') {
        this.index++
        continue
      }
      if (separator === ']') {
        this.index++
        return array
      }
      this.fail('invalid-json', "expected ',' or ']' in array")
    }
  }

  private parseString(): string {
    if (this.text[this.index] !== '"') this.fail('invalid-json', 'expected a string')
    this.index++
    let result = ''
    let chunkStart = this.index
    while (this.index < this.text.length) {
      const code = this.text.charCodeAt(this.index)
      if (code === 0x22) {
        result += this.text.slice(chunkStart, this.index)
        this.index++
        return result
      }
      if (code === 0x5c) {
        result += this.text.slice(chunkStart, this.index)
        this.index++
        result += this.parseEscape()
        chunkStart = this.index
        continue
      }
      if (code < 0x20) this.fail('invalid-json', 'unescaped control character in string')
      this.index++
    }
    this.fail('invalid-json', 'unterminated string')
  }

  private parseEscape(): string {
    if (this.index >= this.text.length) this.fail('invalid-json', 'unterminated escape sequence')
    const char = this.text[this.index]!
    this.index++
    switch (char) {
      case '"': return '"'
      case '\\': return '\\'
      case '/': return '/'
      case 'b': return '\b'
      case 'f': return '\f'
      case 'n': return '\n'
      case 'r': return '\r'
      case 't': return '\t'
      case 'u': return this.parseUnicodeEscape()
      default:
        this.fail('invalid-json', `invalid escape sequence \\${char}`)
    }
  }

  private readHex4(at: number): number {
    if (at + 4 > this.text.length) this.fail('invalid-json', 'truncated \\u escape')
    let value = 0
    for (let offset = 0; offset < 4; offset++) {
      const code = this.text.charCodeAt(at + offset)
      if (!isHexDigit(code)) this.fail('invalid-json', 'invalid \\u escape')
      value = value * 16 + hexValue(code)
    }
    return value
  }

  private parseUnicodeEscape(): string {
    const unit = this.readHex4(this.index)
    this.index += 4
    if (unit >= 0xdc00 && unit <= 0xdfff) {
      this.fail('invalid-unicode-scalar', 'lone low surrogate in \\u escape')
    }
    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (this.text[this.index] !== '\\' || this.text[this.index + 1] !== 'u') {
        this.fail('invalid-unicode-scalar', 'high surrogate must be followed by a low surrogate escape')
      }
      const low = this.readHex4(this.index + 2)
      if (low < 0xdc00 || low > 0xdfff) {
        this.fail('invalid-unicode-scalar', 'high surrogate must be followed by a low surrogate escape')
      }
      this.index += 6
      return String.fromCodePoint(0x10000 + ((unit - 0xd800) << 10) + (low - 0xdc00))
    }
    return String.fromCharCode(unit)
  }

  private parseNumber(): number {
    const start = this.index
    if (this.text[this.index] === '-') this.index++
    const first = this.text[this.index]
    if (first === '0') {
      this.index++
    } else if (first !== undefined && first >= '1' && first <= '9') {
      while (this.isDigit(this.text[this.index])) this.index++
    } else {
      this.fail('invalid-json', 'invalid number')
    }
    if (this.text[this.index] === '.') {
      this.index++
      if (!this.isDigit(this.text[this.index])) this.fail('invalid-json', 'fraction requires at least one digit')
      while (this.isDigit(this.text[this.index])) this.index++
    }
    if (this.text[this.index] === 'e' || this.text[this.index] === 'E') {
      this.index++
      if (this.text[this.index] === '+' || this.text[this.index] === '-') this.index++
      if (!this.isDigit(this.text[this.index])) this.fail('invalid-json', 'exponent requires at least one digit')
      while (this.isDigit(this.text[this.index])) this.index++
    }
    const raw = this.text.slice(start, this.index)
    const value = Number(raw)
    if (!Number.isFinite(value)) {
      this.fail('non-finite-number', `number ${raw} is not finite in IEEE-754 double precision`)
    }
    return value
  }

  private isDigit(char: string | undefined): boolean {
    return char !== undefined && char >= '0' && char <= '9'
  }
}

/**
 * Decode and parse one JSON document with no repair:
 *
 * - strict UTF-8 (no replacement-character fallback);
 * - standard JSON grammar only;
 * - duplicate object keys rejected at every level (never last-wins);
 * - unpaired surrogate escapes rejected (strings are Unicode scalar sequences);
 * - numbers that overflow to Infinity rejected;
 * - explicit byte and nesting caps.
 */
export function parseStrictJson(bytes: Uint8Array, options: StrictJsonOptions = {}): StrictJsonParseResult {
  const maxBytesOption = resolvePositiveIntegerOption(options.maxBytes, DEFAULT_MAX_JSON_BYTES, MAX_JSON_BYTES_HARD_CEILING, 'maxBytes')
  if (!maxBytesOption.ok) return maxBytesOption
  const maxDepthOption = resolvePositiveIntegerOption(options.maxDepth, DEFAULT_MAX_JSON_DEPTH, MAX_JSON_DEPTH_HARD_CEILING, 'maxDepth')
  if (!maxDepthOption.ok) return maxDepthOption
  const maxBytes = maxBytesOption.value
  const maxDepth = maxDepthOption.value

  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      problem: {
        code: 'input-too-large',
        detail: `input is ${bytes.byteLength} bytes; the maximum is ${maxBytes}`,
      },
    }
  }

  let text: string
  try {
    // ignoreBOM keeps a leading U+FEFF in the text instead of silently stripping
    // it; the JSON grammar then rejects it. Nothing is normalized.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return { ok: false, problem: { code: 'invalid-utf8', detail: 'input is not valid UTF-8' } }
  }

  if (text.charCodeAt(0) === 0xfeff) {
    return { ok: false, problem: { code: 'invalid-json', detail: 'a byte-order mark is not accepted', offset: 0 } }
  }

  try {
    return { ok: true, value: new StrictJsonParser(text, maxDepth).parse() }
  } catch (error) {
    if (error instanceof JsonParseFailure) return { ok: false, problem: error.problem }
    throw error
  }
}

/** True when a JS string contains no unpaired surrogate. */
export function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false
      index++
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false
    }
  }
  return true
}
