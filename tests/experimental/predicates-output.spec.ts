import { describe, expect, test } from 'bun:test'
import type { ArtifactRef, CollectedArtifact, ExecutionReceipt } from '../../src/experimental/index.ts'
import { baseReceipt, baseRequest, checkOf, codesOf, evaluate } from './predicates-fixtures.ts'
import { DIGEST_B } from './wire-fixtures.ts'

const encoder = new TextEncoder()

function receipt(mutate: (receipt: ExecutionReceipt) => void = () => {}): ExecutionReceipt {
  const item = baseReceipt()
  mutate(item)
  return item
}

function artifactsOf(outputs: readonly ArtifactRef[], data?: (output: ArtifactRef) => Uint8Array): CollectedArtifact[] {
  return outputs.map(output => ({ ...output, data: data?.(output) ?? new Uint8Array(output.bytes) }))
}

const SECOND_OUTPUT: ArtifactRef = {
  id: 'output:b',
  path: '/srv/fer/other.txt',
  digest: DIGEST_B,
  bytes: 4,
  mediaType: 'text/plain',
}

describe('B1 output-limit predicates', () => {
  test('base fixture: PASS with adapter truncation limitation', () => {
    const result = evaluate(baseRequest(), receipt(), null)
    const check = checkOf(result, 'fer.check.output-limit/1')
    expect(check.independent).toBe('PASS')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.stream-truncated'])
  })

  test('OL-01/OL-02/OL-03: evidence maxima must equal the request limits', () => {
    for (const key of ['maxOutputBytes', 'maxStdoutBytes', 'maxStderrBytes'] as const) {
      const item = receipt(r => { r.outputLimits[key] = 1_000 })
      expect(checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-limit/1').independent).toBe('FAIL')
    }
  })

  test('OL-04: unsupported enforcement FAILs', () => {
    const result = evaluate(baseRequest(), receipt(r => { r.outputLimits.enforcement = 'unsupported' }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-05: duplicate receipt outputs FAIL before summation', () => {
    const item = receipt(r => { r.outputs = [r.outputs[0]!, { ...r.outputs[0]! }] })
    const check = checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-limit/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toContain('fer.integrity.output-duplicate-id')
    expect(codesOf(check.independentLimitations)).toContain('fer.integrity.output-duplicate-path')
  })

  test('OL-06: artifactBytes must equal the output sum', () => {
    const result = evaluate(baseRequest(), receipt(r => { r.outputLimits.artifactBytes = 4 }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-06: overflow of individually safe output counts FAILs', () => {
    const huge: ArtifactRef = { id: 'output:huge', path: '/srv/fer/huge.bin', digest: DIGEST_B, bytes: Number.MAX_SAFE_INTEGER - 1, mediaType: 'application/octet-stream' }
    const item = receipt(r => {
      r.outputs = [huge, { ...SECOND_OUTPUT, bytes: 2 }]
      r.outputLimits.artifactBytes = Number.MAX_SAFE_INTEGER
    })
    const check = checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-limit/1')
    expect(check.independent).toBe('FAIL')
    const overflow = check.predicates.find(predicate => predicate.id === 'OL-06')
    expect(overflow?.outcome).toBe('FAIL')
    expect(overflow?.detail).toContain('overflows')
  })

  test('OL-07: artifactBytes must not exceed maxOutputBytes', () => {
    const item = receipt(r => {
      r.outputs = [{ ...r.outputs[0]!, bytes: 70_000 }]
      r.outputLimits.artifactBytes = 70_000
    })
    expect(checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-08: output bytes must be a non-negative safe integer', () => {
    const item = receipt(r => {
      r.outputs = [{ ...r.outputs[0]!, bytes: -1 }]
      r.outputLimits.artifactBytes = 0
    })
    expect(checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-09: output bytes must equal supplied artifact data length', () => {
    const item = baseReceipt()
    const artifacts = artifactsOf(item.outputs, () => new Uint8Array(2))
    expect(checkOf(evaluate(baseRequest(), item, artifacts), 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-10: retained bytes must not exceed the stream budget', () => {
    const result = evaluate(baseRequest(), receipt(r => {
      r.outputLimits.stdout.retainedBytes = 70_000
      r.outputLimits.stdout.observedBytes = 70_000
    }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-11: observed bytes must not be below retained bytes', () => {
    const result = evaluate(baseRequest(), receipt(r => { r.outputLimits.stdout.observedBytes = 2 }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-12: providerTotalBytes must not be below observedBytes', () => {
    const result = evaluate(baseRequest(), receipt(r => { r.outputLimits.stdout.providerTotalBytes = 2 }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('FAIL')
  })

  test('OL-14: unknown completeness is INCOMPLETE with its limitation', () => {
    const result = evaluate(baseRequest(), receipt(r => {
      r.outputLimits.stderr.completeness = { kind: 'unknown', reason: 'no_provider_length' }
    }), null)
    const check = checkOf(result, 'fer.check.output-limit/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toContain('fer.integrity.stream-completeness-unknown')
  })

  test('provider_reported leaves the independent part PASS and the context part unavailable', () => {
    const result = evaluate(baseRequest(), receipt(r => {
      r.outputLimits.stdout.completeness = {
        kind: 'provider_reported',
        value: 'complete',
        providerEvidenceId: 'evidence-1',
        providerEvidenceDigest: DIGEST_B,
      }
    }), null)
    expect(checkOf(result, 'fer.check.output-limit/1').independent).toBe('PASS')
  })
})

describe('B1 output-digest independent rows', () => {
  test('O-01: no obligation and no artifacts is NOT_APPLICABLE', () => {
    const item = receipt(r => {
      r.outputs = []
      r.outputLimits.artifactBytes = 0
    })
    const check = checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-digest/1')
    expect(check.independent).toBe('NOT_APPLICABLE')
    expect(check.predicates.map(predicate => predicate.id)).toEqual(['OD-01'])
  })

  test('O-02: duplicate receipt output IDs/paths FAIL', () => {
    const item = receipt(r => { r.outputs = [r.outputs[0]!, { ...r.outputs[0]! }] })
    const check = checkOf(evaluate(baseRequest(), item, null), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.output-duplicate-id', 'fer.integrity.output-duplicate-path'])
  })

  test('O-03: an expected path absent from the receipt FAILs', () => {
    const request = baseRequest()
    request.expectedOutput = { paths: ['/srv/fer/missing.txt'] }
    const check = checkOf(evaluate(request, baseReceipt(), null), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.expected-output-missing'])
  })

  test('O-06: an undeclared artifact FAILs', () => {
    const item = baseReceipt()
    const artifacts: CollectedArtifact[] = [{ ...SECOND_OUTPUT, data: new Uint8Array(4) }]
    const check = checkOf(evaluate(baseRequest(), item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.undeclared-artifact'])
  })

  test('O-07: duplicate artifact IDs/paths FAIL', () => {
    const item = baseReceipt()
    const artifact: CollectedArtifact = { ...item.outputs[0]!, data: new Uint8Array(3) }
    const check = checkOf(evaluate(baseRequest(), item, [artifact, { ...artifact }]), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.artifact-duplicate-id', 'fer.integrity.artifact-duplicate-path'])
  })

  test('O-08: Q1-A cross-match FAILs without selecting a target', () => {
    const item = receipt(r => {
      r.outputs = [
        { ...r.outputs[0]!, id: 'output:x', path: '/srv/fer/x.txt' },
        { ...SECOND_OUTPUT, id: 'output:y', path: '/srv/fer/y.txt' },
      ]
    })
    const artifacts: CollectedArtifact[] = [{
      id: 'output:x',
      path: '/srv/fer/y.txt',
      digest: DIGEST_B,
      bytes: 3,
      mediaType: 'text/plain',
      data: new Uint8Array(3),
    }]
    const check = checkOf(evaluate(baseRequest(), item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.artifact-metadata-mismatch'])
    expect(check.predicates.find(predicate => predicate.id === 'OD-12')?.detail).toContain('Q1-A')
  })

  test('O-08: metadata mismatch FAILs', () => {
    const item = baseReceipt()
    const artifacts: CollectedArtifact[] = [{ ...item.outputs[0]!, bytes: 4, data: new Uint8Array(4) }]
    const check = checkOf(evaluate(baseRequest(), item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('FAIL')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.artifact-metadata-mismatch'])
  })

  test('O-04: schema without target paths is INCOMPLETE', () => {
    const request = baseRequest()
    request.expectedOutput = { schema: DIGEST_B }
    const item = receipt(r => {
      r.outputs = []
      r.outputLimits.artifactBytes = 0
    })
    const check = checkOf(evaluate(request, item, null), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.schema-target-undefined'])
  })

  test('O-10: artifacts null with an obligation is NOT_EVALUATED', () => {
    const check = checkOf(evaluate(baseRequest(), baseReceipt(), null), 'fer.check.output-digest/1')
    expect(check.independent).toBe('NOT_EVALUATED')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.outputs-not-supplied'])
  })

  test('O-11: artifacts [] with an obligation is INCOMPLETE', () => {
    const check = checkOf(evaluate(baseRequest(), baseReceipt(), []), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.outputs-incomplete'])
  })

  test('O-12: Q2-A strict subset is INCOMPLETE', () => {
    const item = receipt(r => {
      r.outputs = [r.outputs[0]!, SECOND_OUTPUT]
      r.outputLimits.artifactBytes = 7
    })
    const artifacts = artifactsOf(item.outputs.slice(0, 1))
    const check = checkOf(evaluate(baseRequest(), item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.outputs-incomplete'])
  })

  test('O-09: digest recomputation is deferred and never PASS', () => {
    const check = checkOf(evaluate(), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(check.deferred).toContain('OD-13')
    expect(check.independent).not.toBe('PASS')
  })

  test('O-13 parser: a depth-ceiling document is INCOMPLETE, not a false FAIL', () => {
    const item = baseReceipt()
    const request = baseRequest()
    request.expectedOutput = { schema: DIGEST_B, paths: [item.outputs[0]!.path] }
    const deep = encoder.encode('['.repeat(300) + ']'.repeat(300))
    const artifacts: CollectedArtifact[] = [{ ...item.outputs[0]!, data: deep }]
    const check = checkOf(evaluate(request, item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toEqual([])
  })

  test('O-12 precedes the O-13 parser in the recorded B1 order', () => {
    const item = receipt(r => {
      r.outputs = [r.outputs[0]!, SECOND_OUTPUT]
      r.outputLimits.artifactBytes = 7
    })
    const request = baseRequest()
    request.expectedOutput = { schema: DIGEST_B, paths: [item.outputs[0]!.path] }
    const artifacts: CollectedArtifact[] = [{ ...item.outputs[0]!, data: encoder.encode('{') }]
    const check = checkOf(evaluate(request, item, artifacts), 'fer.check.output-digest/1')
    expect(check.independent).toBe('INCOMPLETE')
    expect(codesOf(check.independentLimitations)).toEqual(['fer.integrity.outputs-incomplete'])
    expect(check.predicates.some(predicate => predicate.id === 'OD-20')).toBe(false)
  })

  test('O-13 parser: invalid UTF-8, invalid JSON, duplicate key and non-finite', () => {
    const item = baseReceipt()
    const request = baseRequest()
    request.expectedOutput = { schema: DIGEST_B, paths: [item.outputs[0]!.path] }
    const cases: Array<[Uint8Array, string]> = [
      [new Uint8Array([0xff]), 'fer.integrity.invalid-utf8'],
      [encoder.encode('{'), 'fer.integrity.invalid-json'],
      [encoder.encode('{"a":1,"a":2}'), 'fer.integrity.duplicate-json-key'],
      [encoder.encode('{"a":1e999}'), 'fer.integrity.invalid-json'],
    ]
    for (const [data, code] of cases) {
      const artifacts: CollectedArtifact[] = [{ ...item.outputs[0]!, data }]
      const check = checkOf(evaluate(request, item, artifacts), 'fer.check.output-digest/1')
      expect(check.independent).toBe('FAIL')
      expect(codesOf(check.independentLimitations)).toContain(code)
    }
  })
})
