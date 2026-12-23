import { describe, expect, test } from 'bun:test'
import type { ExecutionReceipt, ValidatedExecutionRequest } from '../../src/experimental/index.ts'
import { baseReceipt, baseRequest, checkOf, codesOf, evaluate } from './predicates-fixtures.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'

function withReceipt(mutate: (receipt: ExecutionReceipt) => void): ExecutionReceipt {
  const receipt = baseReceipt()
  mutate(receipt)
  return receipt
}

function withRequest(mutate: (request: ValidatedExecutionRequest) => void): ValidatedExecutionRequest {
  const request = baseRequest()
  mutate(request)
  return request
}

describe('B1 envelope predicates', () => {
  test('base fixture outcomes', () => {
    const result = evaluate()
    expect(checkOf(result, 'fer.check.contract/1').independent).toBe('INCOMPLETE')
    expect(checkOf(result, 'fer.check.request-binding/1').independent).toBe('INCOMPLETE')
    expect(checkOf(result, 'fer.check.task-binding/1').independent).toBe('PASS')
    expect(checkOf(result, 'fer.check.placement/1').independent).toBe('PASS')
    expect(codesOf(checkOf(result, 'fer.check.placement/1').independentLimitations)).toEqual(['fer.integrity.configuration-unbound'])
    expect(checkOf(result, 'fer.check.input-digest/1').independent).toBe('PASS')
    expect(checkOf(result, 'fer.check.egress-policy/1').independent).toBe('PASS')
    expect(checkOf(result, 'fer.check.lifecycle/1').independent).toBe('PASS')
    expect(checkOf(result, 'fer.check.producer-claims/1').independent).toBe('PASS')
    expect(codesOf(checkOf(result, 'fer.check.producer-claims/1').independentLimitations)).toEqual(['fer.trust.producer-claims-consistency-only'])
    expect(checkOf(result, 'fer.check.capabilities/1').independent).toBe('INCOMPLETE')
    expect(codesOf(checkOf(result, 'fer.check.capabilities/1').independentLimitations)).toEqual(['fer.integrity.capability-descriptor-unbound'])
  })

  test('CT-02: a well-formed non-0.2 receipt contractVersion reaches contract/1 and FAILs', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.contractVersion = '0.3' }))
    expect(checkOf(result, 'fer.check.contract/1').independent).toBe('FAIL')
  })

  test('CT-03: ferVersion must be semver', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.ferVersion = '0.2' }))
    expect(checkOf(result, 'fer.check.contract/1').independent).toBe('FAIL')
  })

  test('CT-04: receipt identity fields must be non-empty', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.taskId = '' }))
    expect(checkOf(result, 'fer.check.contract/1').independent).toBe('FAIL')
  })

  test('RB-02: policyVersion equality', () => {
    const result = evaluate(withRequest(request => { request.policyVersion = 'other' }), baseReceipt())
    expect(checkOf(result, 'fer.check.request-binding/1').independent).toBe('FAIL')
  })

  test('TB-01/TB-02/TB-03: exact identity equality', () => {
    for (const field of ['executionId', 'taskId', 'policyVersion'] as const) {
      const receipt = withReceipt(item => { item[field] = 'different' })
      const result = evaluate(baseRequest(), receipt)
      expect(checkOf(result, 'fer.check.task-binding/1').independent).toBe('FAIL')
    }
  })

  test('TB-05/TB-06: actual placement provider and slug must be non-empty (B-1)', () => {
    const provider = evaluate(baseRequest(), withReceipt(receipt => { receipt.actualPlacement.provider = '' }))
    expect(checkOf(provider, 'fer.check.task-binding/1').independent).toBe('FAIL')
    const slug = evaluate(baseRequest(), withReceipt(receipt => { receipt.actualPlacement.slug = '' }))
    expect(checkOf(slug, 'fer.check.task-binding/1').independent).toBe('FAIL')
  })

  test('PL-01: provider membership; an empty providers array is no constraint', () => {
    const failing = evaluate(withRequest(request => { request.placement = { providers: ['e2b'] } }), baseReceipt())
    expect(checkOf(failing, 'fer.check.placement/1').independent).toBe('FAIL')
    const unconstrained = evaluate(withRequest(request => { request.placement = { providers: [] } }), baseReceipt())
    expect(checkOf(unconstrained, 'fer.check.placement/1').independent).toBe('PASS')
  })

  test('PL-02: slug equality', () => {
    const result = evaluate(withRequest(request => { request.placement = { slug: 'other/slug' } }), baseReceipt())
    expect(checkOf(result, 'fer.check.placement/1').independent).toBe('FAIL')
  })

  test('PL-03: configurationDigest equality and presence', () => {
    const missing = evaluate(withRequest(request => { request.placement = { configurationDigest: DIGEST_A } }), baseReceipt())
    expect(checkOf(missing, 'fer.check.placement/1').independent).toBe('FAIL')
    const different = evaluate(
      withRequest(request => { request.placement = { configurationDigest: DIGEST_A } }),
      withReceipt(receipt => { receipt.actualPlacement.configurationDigest = DIGEST_B }),
    )
    expect(checkOf(different, 'fer.check.placement/1').independent).toBe('FAIL')
  })

  test('PL-04: absent actual configuration digest adds configuration-unbound', () => {
    const result = evaluate()
    expect(codesOf(checkOf(result, 'fer.check.placement/1').independentLimitations)).toContain('fer.integrity.configuration-unbound')
  })

  test('ID-01/ID-02: input digest key set and values', () => {
    const extra = evaluate(baseRequest(), withReceipt(receipt => { receipt.inputDigests['input:b'] = DIGEST_A }))
    expect(checkOf(extra, 'fer.check.input-digest/1').independent).toBe('FAIL')
    const changed = evaluate(baseRequest(), withReceipt(receipt => { receipt.inputDigests['input:a'] = DIGEST_B }))
    expect(checkOf(changed, 'fer.check.input-digest/1').independent).toBe('FAIL')
  })

  test('EP-01: egress mode equality', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.egress = { mode: 'allow_all' } }))
    expect(checkOf(result, 'fer.check.egress-policy/1').independent).toBe('FAIL')
  })

  test('EP-02: allowlist set equality is order-insensitive', () => {
    const request = withRequest(item => { item.egress = { mode: 'allowlist', destinations: ['b.example', 'a.example'] } })
    const same = withReceipt(receipt => { receipt.egress = { mode: 'allowlist', destinations: ['a.example', 'b.example'] } })
    expect(checkOf(evaluate(request, same), 'fer.check.egress-policy/1').independent).toBe('PASS')
    const different = withReceipt(receipt => { receipt.egress = { mode: 'allowlist', destinations: ['a.example', 'c.example'] } })
    expect(checkOf(evaluate(request, different), 'fer.check.egress-policy/1').independent).toBe('FAIL')
  })

  test('LC-01: terminal status requires endedAt', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { delete receipt.endedAt }))
    expect(checkOf(result, 'fer.check.lifecycle/1').independent).toBe('FAIL')
  })

  test('LC-02: timestamps must be ordered', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.startedAt = '2026-01-01T00:00:03Z' }))
    expect(checkOf(result, 'fer.check.lifecycle/1').independent).toBe('FAIL')
  })

  test('LC-03: completed requires exitCode', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { delete receipt.exitCode }))
    expect(checkOf(result, 'fer.check.lifecycle/1').independent).toBe('FAIL')
  })

  test('LC-04: startedAt/endedAt must be ISO-8601 with an offset', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.startedAt = '2026-01-01' }))
    expect(checkOf(result, 'fer.check.lifecycle/1').independent).toBe('FAIL')
  })

  test('PC-01: exactly one exit and one egress claim', () => {
    const receipt = baseReceipt()
    receipt.producerClaims.claims = [
      { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
      { checkId: 'fer.claim.exit-code', outcome: 'PASS' },
    ] as unknown as ExecutionReceipt['producerClaims']['claims']
    const result = evaluate(baseRequest(), receipt)
    expect(checkOf(result, 'fer.check.producer-claims/1').independent).toBe('FAIL')
  })

  test('PC-02: exit claim must agree with exitCode', () => {
    const claim = evaluate(baseRequest(), withReceipt(receipt => { receipt.producerClaims.claims[0].outcome = 'FAIL' }))
    expect(checkOf(claim, 'fer.check.producer-claims/1').independent).toBe('FAIL')
    const unsupported = evaluate(baseRequest(), withReceipt(receipt => { receipt.producerClaims.claims[0].outcome = 'UNSUPPORTED' }))
    expect(checkOf(unsupported, 'fer.check.producer-claims/1').independent).toBe('FAIL')
    const missing = evaluate(baseRequest(), withReceipt(receipt => { delete receipt.exitCode; receipt.producerClaims.claims[0].outcome = 'PASS' }))
    expect(checkOf(missing, 'fer.check.producer-claims/1').independent).toBe('FAIL')
    const nonzero = evaluate(baseRequest(), withReceipt(receipt => { receipt.exitCode = 7; receipt.producerClaims.claims[0].outcome = 'FAIL' }))
    expect(checkOf(nonzero, 'fer.check.producer-claims/1').independent).toBe('PASS')
  })

  test('PC-03: egress claim compares against the request policy, not the receipt echo', () => {
    const result = evaluate(baseRequest(), withReceipt(receipt => { receipt.egress = { mode: 'allow_all' } }))
    // Receipt claim says PASS, but the request is deny_all and the receipt is allow_all.
    expect(checkOf(result, 'fer.check.producer-claims/1').independent).toBe('FAIL')
  })
})
