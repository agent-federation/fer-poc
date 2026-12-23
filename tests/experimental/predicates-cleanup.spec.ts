import { describe, expect, test } from 'bun:test'
import type { ExecutionReceipt } from '../../src/experimental/index.ts'
import { baseReceipt, baseRequest, evaluate } from './predicates-fixtures.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'
import { REGISTRY_REF } from './predicates-fixtures.ts'

function receipt(mutate: (receipt: ExecutionReceipt) => void): ExecutionReceipt {
  const item = baseReceipt()
  mutate(item)
  return item
}

const observedAt = '2026-01-01T00:00:03Z'

describe('B1 cleanup independent predicates', () => {
  test('valid UnknownEvidence is non-confirmation: PASS with evidence unknown', () => {
    const cleanup = evaluate(baseRequest(), baseReceipt(), null).cleanup
    expect(cleanup.independent).toBe('PASS')
    expect(cleanup.evidence).toBe('unknown')
    expect(cleanup.receiptClaim).toBe('unknown')
    expect(cleanup.predicates.map(predicate => predicate.id)).toEqual(['CL-03'])
  })

  test('CL-02: valid teardown_failed dominates as FAIL', () => {
    const item = receipt(r => {
      r.cleanup = {
        cleanup: 'failed',
        evidence: { kind: 'teardown_failed', providerExecutionId: 'provider-exec-1', observedAt, detail: 'teardown failed' },
      }
    })
    const cleanup = evaluate(baseRequest(), item, null).cleanup
    expect(cleanup.independent).toBe('FAIL')
    expect(cleanup.evidence).toBe('failed')
  })

  test('CL-01: a confirmed execution_lookup subject in a receipt FAILs', () => {
    const item = receipt(r => {
      r.cleanup = {
        cleanup: 'confirmed',
        evidence: {
          kind: 'provider_confirmed_absent',
          subject: { kind: 'execution_lookup', executionId: 'exec-b1' },
          registryRef: REGISTRY_REF,
          policyRef: 'registry:fer-test@1.0.0#policy:absent',
          policyDigest: DIGEST_A,
          providerApiVersion: '2026-01-01',
          responseDigest: DIGEST_B,
          observedAt,
        },
      }
    })
    const cleanup = evaluate(baseRequest(), item, null).cleanup
    expect(cleanup.independent).toBe('FAIL')
  })

  test('confirmed destruction stays INCOMPLETE: digest and trusted resolution are deferred', () => {
    const item = receipt(r => {
      r.cleanup = {
        cleanup: 'confirmed',
        evidence: {
          kind: 'provider_confirmed_destruction',
          providerExecutionId: 'provider-exec-1',
          bindingDigest: DIGEST_A,
          providerApiVersion: '2026-01-01',
          destructionObservationId: 'observation-1',
          destructionObservationDigest: DIGEST_B,
          observedAt,
        },
      }
    })
    const cleanup = evaluate(baseRequest(), item, null).cleanup
    expect(cleanup.independent).toBe('INCOMPLETE')
    expect(cleanup.evidence).toBeUndefined()
    expect(cleanup.deferred).toContain('CL-05')
  })

  test('confirmed documented absence stays INCOMPLETE: provider-response and digest predicates are deferred', () => {
    const item = receipt(r => {
      r.cleanup = {
        cleanup: 'confirmed',
        evidence: {
          kind: 'documented_absent',
          subject: { kind: 'provider_resource', providerExecutionId: 'provider-exec-1' },
          registryRef: REGISTRY_REF,
          policyRef: 'registry:fer-test@1.0.0#policy:absent',
          policyDigest: DIGEST_A,
          providerApiVersion: '2026-01-01',
          responseDigest: DIGEST_B,
          observedAt,
        },
      }
    })
    const cleanup = evaluate(baseRequest(), item, null).cleanup
    expect(cleanup.independent).toBe('INCOMPLETE')
    expect(cleanup.deferred).toContain('CL-06')
    expect(cleanup.deferred).toContain('CL-08')
  })
})
