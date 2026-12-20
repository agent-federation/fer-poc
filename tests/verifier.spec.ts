import { describe, expect, test } from 'bun:test'
import type { CollectedArtifact } from '../src/adapter.ts'
import { verifyExecution } from '../src/verifier.ts'
import { sampleReceipt, sampleRequest, sha256 } from './fixtures.ts'

const output = (): CollectedArtifact => ({
  id: 'output:/tmp/fer/out.txt',
  path: '/tmp/fer/out.txt',
  mediaType: 'text/plain',
  bytes: 5,
  digest: sha256('done\n'),
  data: new TextEncoder().encode('done\n'),
})

describe('FER verifier', () => {
  test('passes a bound receipt when output bytes are supplied', () => {
    const report = verifyExecution(sampleRequest(), sampleReceipt(), [output()])
    expect(report.verdict).toBe('PASS')
    expect(report.checks.find(check => check.id === 'fer.check.output-digest/1')?.outcome).toBe('PASS')
  })

  test('is incomplete when output bytes cannot be recomputed', () => {
    const report = verifyExecution(sampleRequest(), sampleReceipt())
    expect(report.verdict).toBe('INCOMPLETE')
    expect(report.limitations.map(item => item.code)).toContain('fer.integrity.outputs-not-recomputed')
  })

  test('fails on a task or input binding mismatch', () => {
    expect(verifyExecution(sampleRequest(), sampleReceipt({ taskId: 'other' }), [output()]).verdict).toBe('FAIL')
    const report = verifyExecution(sampleRequest(), sampleReceipt({ inputDigests: { 'input:hello': sha256('other') } }), [output()])
    expect(report.verdict).toBe('FAIL')
    expect(report.checks.find(check => check.id === 'fer.check.input-digest/1')?.outcome).toBe('FAIL')
  })

  test('fails when egress was widened or an output was tampered with', () => {
    expect(verifyExecution(sampleRequest(), sampleReceipt({ egress: { mode: 'allow_all' } }), [output()]).verdict).toBe('FAIL')
    const tampered: CollectedArtifact = { ...output(), data: new TextEncoder().encode('evil\n') }
    expect(verifyExecution(sampleRequest(), sampleReceipt(), [tampered]).verdict).toBe('FAIL')
  })

  test('is incomplete when only one of two outputs is supplied', () => {
    const second = {
      id: 'output:/tmp/fer/second.txt', path: '/tmp/fer/second.txt', mediaType: 'text/plain',
      bytes: 7, digest: sha256('second\n'),
    }
    const request = sampleRequest({ expectedOutput: { paths: ['/tmp/fer/out.txt', '/tmp/fer/second.txt'] } })
    const receipt = sampleReceipt({ outputs: [...sampleReceipt().outputs, second] })
    const report = verifyExecution(request, receipt, [output()])
    expect(report.verdict).toBe('INCOMPLETE')
    expect(report.checks.find(check => check.id === 'fer.check.output-digest/1')?.outcome).toBe('NOT_EVALUATED')
    expect(report.limitations.map(item => item.code)).toContain('fer.integrity.outputs-incomplete')
  })

  test('fails on unexpected or duplicate artifacts', () => {
    const extra = { ...output(), id: 'output:/tmp/fer/extra.txt', path: '/tmp/fer/extra.txt' }
    expect(verifyExecution(sampleRequest(), sampleReceipt(), [output(), extra]).verdict).toBe('FAIL')
    expect(verifyExecution(sampleRequest(), sampleReceipt(), [output(), output()]).verdict).toBe('FAIL')
  })

  test('fails when collected artifact metadata disagrees with the receipt', () => {
    const cases = [
      { ...output(), path: '/tmp/fer/other.txt' },
      { ...output(), bytes: 6 },
      { ...output(), mediaType: 'application/json' },
      { ...output(), digest: sha256('other') },
    ]
    for (const artifact of cases) expect(verifyExecution(sampleRequest(), sampleReceipt(), [artifact]).verdict).toBe('FAIL')
  })

  test('fails when a producer claim disagrees with the computed result', () => {
    const receipt = sampleReceipt({ producerClaims: {
      checkerId: 'fer-poc.test',
      checkerVersion: '0.1.0',
      claims: [
        { checkId: 'fer.claim.exit-code', outcome: 'FAIL' },
        { checkId: 'fer.claim.egress-policy', outcome: 'PASS' },
      ],
    } })
    const report = verifyExecution(sampleRequest(), receipt, [output()])
    expect(report.verdict).toBe('FAIL')
    expect(report.checks.find(check => check.id === 'fer.check.producer-claims/1')?.outcome).toBe('FAIL')
  })
})