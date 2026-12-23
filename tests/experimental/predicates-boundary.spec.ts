import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  EXECUTION_CHECK_IDS,
  validateExecutionReceipt,
  type ExecutionReceipt,
} from '../../src/experimental/index.ts'
import { baseReceipt, baseReceiptDoc, baseRequest, checkOf, evaluate, matchingArtifacts } from './predicates-fixtures.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'
import { REGISTRY_REF } from './predicates-fixtures.ts'

function receipt(mutate: (receipt: ExecutionReceipt) => void): ExecutionReceipt {
  const item = baseReceipt()
  mutate(item)
  return item
}

function expectReceiptRejected(document: Record<string, unknown>, code: string): void {
  const result = validateExecutionReceipt(document)
  expect(result.ok).toBe(false)
  if (result.ok || result.disposition === 'legacy') throw new Error('expected a structural rejection')
  expect(result.rejection.problems.map(problem => problem.code as string)).toContain(code)
}

describe('A/B boundary locks', () => {
  test('empty providerExecutionId is A (B-1), never an E1c FAIL', () => {
    const document = baseReceiptDoc()
    document.providerExecutionId = ''
    expectReceiptRejected(document, 'provider-execution-id-empty')
  })

  test('negative stream byte counts are A (B-3), never an E1c local-domain predicate', () => {
    const document = baseReceiptDoc()
    const limits = document.outputLimits as Record<string, unknown>
    const stdout = limits.stdout as Record<string, unknown>
    stdout.retainedBytes = -1
    expectReceiptRejected(document, 'numeric-domain')
  })

  test('a well-formed non-0.2 contractVersion is accepted by A and FAILed by contract/1', () => {
    const item = receipt(r => { r.contractVersion = '0.3' })
    expect(checkOf(evaluate(baseRequest(), item, null), 'fer.check.contract/1').independent).toBe('FAIL')
  })

  test('an empty actualPlacement.provider is accepted by A and FAILed by task-binding/1', () => {
    const document = baseReceiptDoc()
    ;(document.actualPlacement as Record<string, unknown>).provider = ''
    const accepted = validateExecutionReceipt(document)
    expect(accepted.ok).toBe(true)
    const item = receipt(r => { r.actualPlacement.provider = '' })
    expect(checkOf(evaluate(baseRequest(), item, null), 'fer.check.task-binding/1').independent).toBe('FAIL')
  })

  test('N-6: registryRef.entryType is not read by E1c', () => {
    const item = receipt(r => {
      r.cleanup = {
        cleanup: 'confirmed',
        evidence: {
          kind: 'documented_absent',
          subject: { kind: 'provider_resource', providerExecutionId: 'provider-exec-1' },
          registryRef: { ...REGISTRY_REF, entryType: 'policy_status' },
          policyRef: 'registry:fer-test@1.0.0#policy:absent',
          policyDigest: DIGEST_A,
          providerApiVersion: '2026-01-01',
          responseDigest: DIGEST_B,
          observedAt: '2026-01-01T00:00:03Z',
        },
      }
    })
    const cleanup = evaluate(baseRequest(), item, null).cleanup
    expect(cleanup.independent).toBe('INCOMPLETE')
    expect(cleanup.predicates.every(predicate => !predicate.id.includes('entryType'))).toBe(true)
  })

  test('a deferred O-09 never yields PASS', () => {
    const check = checkOf(evaluate(), 'fer.check.output-digest/1')
    expect(check.independent).not.toBe('PASS')
    expect(check.deferred).toContain('OD-13')
  })
})

describe('determinism and immutability', () => {
  test('repeated evaluation returns equal results and does not mutate inputs', () => {
    const request = baseRequest()
    const item = baseReceipt()
    const artifacts = matchingArtifacts(item)
    const receiptBefore = JSON.stringify(item)
    const artifactsBefore = artifacts.map(artifact => [...artifact.data])

    const first = evaluate(request, item, artifacts)
    const second = evaluate(request, item, artifacts)

    expect(second).toEqual(first)
    expect(JSON.stringify(item)).toBe(receiptBefore)
    expect(artifacts.map(artifact => [...artifact.data])).toEqual(artifactsBefore)
  })

  test('exactly 11 execution checks are produced in contract order', () => {
    const result = evaluate()
    expect(result.checks.map(check => check.id)).toEqual([...EXECUTION_CHECK_IDS])
  })

  test('every emitted limitation has a known or well-formed code', () => {
    const result = evaluate()
    const codes = [
      ...result.checks.flatMap(check => check.independentLimitations),
      ...result.cleanup.independentLimitations,
    ].map(limitation => limitation.code)
    for (const code of codes) expect(code).toMatch(/^fer\.[a-z0-9.-]+$/)
  })
})

describe('import boundary', () => {
  const PREDICATES_DIR = join(import.meta.dir, '../../src/experimental/predicates')

  test('predicate modules import only allowlisted specifiers', () => {
    const allowed = new Set([
      '../fer-types.ts',
      '../fer-evaluator.ts',
      '../wire/execution-request.ts',
      '../wire/receipt.ts',
      '../wire/strict-json.ts',
      '../wire/primitives.ts',
    ])
    for (const file of readdirSync(PREDICATES_DIR).filter(name => name.endsWith('.ts'))) {
      const text = readFileSync(join(PREDICATES_DIR, file), 'utf8')
      for (const match of text.matchAll(/from\s+'([^']+)'/g)) {
        const specifier = match[1]!
        if (specifier.startsWith('./')) continue
        expect(allowed.has(specifier)).toBe(true)
      }
      // The only M0 import is type-only.
      if (text.includes("from '../fer-evaluator.ts'")) {
        expect(text).toMatch(/import\s+type[^;]*from\s+'\.\.\/fer-evaluator\.ts'/s)
      }
      expect(text).not.toMatch(/from\s+'node:/)
      expect(text).not.toMatch(/from\s+'[^']*(providers|mvp|verifier|lifecycle|ledger|store|run\.ts|contract\.ts|adapter)[^']*'/)
    }
  })
})
