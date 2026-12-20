import { describe, expect, test } from 'bun:test'
import {
  ExecutionRequestSchema,
  ExecutionReceiptSchema,
} from '../src/contract.ts'
import { sampleReceipt, sampleRequest, sha256 } from './fixtures.ts'

describe('FER contract', () => {
  test('accepts a bounded request with an explicit egress policy', () => {
    expect(ExecutionRequestSchema.parse(sampleRequest())).toMatchObject({ egress: { mode: 'deny_all' } })
  })

  test('rejects a request without an egress policy', () => {
    const { egress: _egress, ...request } = sampleRequest()
    expect(ExecutionRequestSchema.safeParse(request).success).toBe(false)
  })

  test('rejects a malformed digest and duplicate input ids', () => {
    expect(ExecutionRequestSchema.safeParse(sampleRequest({ inputs: [
      { id: 'input:a', path: '/tmp/a', digest: 'sha256:bad', bytes: 1, mediaType: 'text/plain' },
    ] })).success).toBe(false)
    expect(ExecutionRequestSchema.safeParse(sampleRequest({ inputs: [
      { id: 'input:a', path: '/tmp/a', digest: sha256('a'), bytes: 1, mediaType: 'text/plain' },
      { id: 'input:a', path: '/tmp/b', digest: sha256('b'), bytes: 1, mediaType: 'text/plain' },
    ] })).success).toBe(false)
  })

  test('accepts a receipt with producer claims and terminal status', () => {
    expect(ExecutionReceiptSchema.parse(sampleReceipt())).toMatchObject({ status: 'completed', exitCode: 0 })
  })
})