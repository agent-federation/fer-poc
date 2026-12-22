import { describe, expect, test } from 'bun:test'
import { requestDigest, sha256Digest, utf8 } from '../../src/mvp/digest.ts'
import { referenceRequestDigest, referenceSha256 } from './reference-digest.ts'

/** The §4.3 vector table. Inputs are exact UTF-8 bytes, no trailing newline. */
const VECTORS = [
  { id: 'D1', input: '{"a":1}', hex: '015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862' },
  { id: 'D2', input: '{"a":1.0}', hex: 'c29a44abc114a1d75486434c013102c9e736f526b4fd19658d9492b7b224de6d' },
  { id: 'D3', input: '{"a":"é"}', hex: 'b3a092a6af48807fa9482b2ee140105575daa26d5b24b3c0e60a7e2dee6683b1' },
  { id: 'D4', input: '{"a":"\\u00e9"}', hex: '57e512a1ff02f75e939e93d2196b8d29ad3721b70ce25a601402d26410f453a2' },
  { id: 'D5', input: '{"a":null}', hex: 'd091f9c83c091f79652fe8786375b3fe4ce0861a56f5bfbafedbe431877ff0e8' },
  { id: 'D6', input: '{}', hex: '44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a' },
  { id: 'D7', input: '{"a":1,"b":2}', hex: '43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777' },
  { id: 'D8', input: '{"b":2,"a":1}', hex: '3fb75453225c732a76b7899ea2096dda1455189c89817239732182f73fe5a09f' },
] as const

const hex = (bytes: Uint8Array): string =>
  Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')

describe('requestDigest vectors', () => {
  for (const vector of VECTORS) {
    test(`${vector.id} matches in the production implementation`, () => {
      expect(requestDigest(vector.input)).toBe(`sha256:${vector.hex}`)
    })

    test(`${vector.id} matches in the independent reference implementation`, () => {
      expect(referenceRequestDigest(vector.input)).toBe(`sha256:${vector.hex}`)
    })

    test(`${vector.id} agrees across both implementations`, () => {
      expect(referenceRequestDigest(vector.input)).toBe(requestDigest(vector.input))
    })

    test(`${vector.id} excludes exactly one terminating LF`, () => {
      expect(requestDigest(`${vector.input}\n`)).toBe(requestDigest(vector.input))
      expect(referenceRequestDigest(`${vector.input}\n`)).toBe(referenceRequestDigest(vector.input))
    })
  }

  test('both implementations agree on padding boundaries and long input', () => {
    for (const length of [0, 1, 55, 56, 63, 64, 65, 1000]) {
      const bytes = utf8('a'.repeat(length))
      expect(referenceRequestDigest(bytes)).toBe(requestDigest(bytes))
      expect(`sha256:${hex(referenceSha256(bytes))}`).toBe(sha256Digest(bytes))
    }
  })

  test('no canonicalization: number spelling, key order and escape spelling change the digest', () => {
    expect(requestDigest('{"a":1}')).not.toBe(requestDigest('{"a":1.0}'))
    expect(requestDigest('{"a":1,"b":2}')).not.toBe(requestDigest('{"b":2,"a":1}'))
    expect(requestDigest('{"a":"é"}')).not.toBe(requestDigest('{"a":"\\u00e9"}'))
    expect(requestDigest('{"a":1}')).not.toBe(requestDigest('{ "a": 1 }'))
  })
})
