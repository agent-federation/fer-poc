import { describe, expect, test } from 'bun:test'
import {
  aggregateCleanup,
  aggregateExecutionCheck,
  classifyAdmission,
  evaluate as evaluateM0,
  toM0Projection,
  type EvaluatedIndependentResult,
  type ExecutionReceipt,
  type IndependentEvaluationInput,
  type ValidatedExecutionRequest,
  type VerificationArtifacts,
} from '../../src/experimental/index.ts'
import { baseReceipt, baseRequest, checkOf, codesOf, evaluate, matchingArtifacts } from './predicates-fixtures.ts'
import { DIGEST_A, DIGEST_B } from './wire-fixtures.ts'

function receipt(mutate: (receipt: ExecutionReceipt) => void): ExecutionReceipt {
  const item = baseReceipt()
  mutate(item)
  return item
}

function confirmedCleanup(item: ExecutionReceipt): ExecutionReceipt {
  item.cleanup = {
    cleanup: 'confirmed',
    evidence: {
      kind: 'provider_confirmed_destruction',
      providerExecutionId: 'provider-exec-1',
      bindingDigest: DIGEST_A,
      providerApiVersion: '2026-01-01',
      destructionObservationId: 'observation-1',
      destructionObservationDigest: DIGEST_B,
      observedAt: '2026-01-01T00:00:03Z',
    },
  }
  return item
}

function projectionFor(
  request: ValidatedExecutionRequest = baseRequest(),
  item: ExecutionReceipt = baseReceipt(),
  artifacts: VerificationArtifacts = matchingArtifacts(item),
) {
  const input: IndependentEvaluationInput = { request, receipt: item, artifacts }
  const result: EvaluatedIndependentResult = evaluate(request, item, artifacts)
  return { input, result, projection: toM0Projection(input, result) }
}

describe('B1 to M0 projection', () => {
  test('undetermined capabilities applicability is rejected, never mapped to not-applicable', () => {
    const { projection } = projectionFor()
    expect(projection.kind).toBe('rejected')
    if (projection.kind !== 'rejected') throw new Error('expected rejection')
    expect(projection.problems.map(problem => problem.code)).toEqual(['capability-context-applicability-undetermined'])
  })

  test('confirmed cleanup projects; only actually applicable context predicates are required-unavailable', () => {
    const item = confirmedCleanup(receipt(() => {}))
    const { projection } = projectionFor(baseRequest(), item)
    expect(projection.kind).toBe('projected')
    if (projection.kind !== 'projected') throw new Error('expected projection')
    const byId = new Map(projection.checks.map(check => [check.id, check]))
    expect(byId.get('fer.check.capabilities/1')?.context).toEqual({ kind: 'required-unavailable' })
    expect(byId.get('fer.check.output-limit/1')?.context).toEqual({ kind: 'not-applicable' })
    expect(byId.get('fer.check.output-digest/1')?.context).toEqual({ kind: 'not-applicable' })
    expect(byId.get('fer.check.task-binding/1')?.context).toEqual({ kind: 'not-applicable' })
  })

  test('provider_reported completeness makes the output-limit context predicate apply', () => {
    const item = receipt(r => {
      r.outputLimits.stdout.completeness = {
        kind: 'provider_reported',
        value: 'complete',
        providerEvidenceId: 'evidence-1',
        providerEvidenceDigest: DIGEST_B,
      }
    })
    const { projection } = projectionFor(baseRequest(), confirmedCleanup(item))
    expect(projection.kind).toBe('projected')
    if (projection.kind !== 'projected') throw new Error('expected projection')
    expect(projection.checks.find(check => check.id === 'fer.check.output-limit/1')?.context).toEqual({ kind: 'required-unavailable' })
  })

  test('a schema obligation makes the output-digest context predicate apply; O-01 does not', () => {
    const obligationRequest = baseRequest()
    obligationRequest.expectedOutput = { schema: DIGEST_B, paths: [baseReceipt().outputs[0]!.path] }
    const obligation = projectionFor(obligationRequest, confirmedCleanup(receipt(() => {})))
    expect(obligation.projection.kind).toBe('projected')
    if (obligation.projection.kind !== 'projected') throw new Error('expected projection')
    expect(obligation.projection.checks.find(check => check.id === 'fer.check.output-digest/1')?.context).toEqual({ kind: 'required-unavailable' })

    const noObligation = receipt(r => {
      r.outputs = []
      r.outputLimits.artifactBytes = 0
    })
    const o01 = projectionFor(baseRequest(), confirmedCleanup(noObligation), null)
    expect(o01.projection.kind).toBe('projected')
    if (o01.projection.kind !== 'projected') throw new Error('expected projection')
    const check = o01.projection.checks.find(item => item.id === 'fer.check.output-digest/1')
    expect(check?.independent).toBe('NOT_APPLICABLE')
    expect(check?.context).toEqual({ kind: 'not-applicable' })
  })
})

describe('B1 M0 aggregation (unchanged M0)', () => {
  test('provider_reported output-limit PASS with required context becomes INCOMPLETE under ADMITTED', () => {
    const check = aggregateExecutionCheck(
      {
        id: 'fer.check.output-limit/1',
        independent: 'PASS',
        context: { kind: 'required-unavailable' },
      },
      classifyAdmission([]),
    )
    expect(check.check.outcome).toBe('INCOMPLETE')
  })

  test('adapter_enforced output-limit PASS with no applicable context stays PASS', () => {
    const check = aggregateExecutionCheck(
      {
        id: 'fer.check.output-limit/1',
        independent: 'PASS',
        independentLimitations: [{ code: 'fer.integrity.stream-truncated' }],
        context: { kind: 'not-applicable' },
      },
      classifyAdmission([]),
    )
    expect(check.check.outcome).toBe('PASS')
  })

  test('M0-G1: capabilities descriptor-unbound is dropped under ADMISSION_INCOMPLETE', () => {
    const input = {
      id: 'fer.check.capabilities/1' as const,
      independent: 'INCOMPLETE' as const,
      independentLimitations: [{ code: 'fer.integrity.capability-descriptor-unbound' }],
      context: { kind: 'not-applicable' as const },
    }
    const admitted = aggregateExecutionCheck(input, classifyAdmission([]))
    expect(codesOf(admitted.check.outcome === 'INCOMPLETE' ? admitted.limitations : [])).toContain('fer.integrity.capability-descriptor-unbound')
    const incompleteAdmission = aggregateExecutionCheck(input, classifyAdmission(['context-missing']))
    expect(codesOf(incompleteAdmission.limitations)).not.toContain('fer.integrity.capability-descriptor-unbound')
  })

  test('cleanup teardown_failed is FAIL/failed under every admission', () => {
    for (const conditions of [[], ['context-missing'], ['context-invalid']] as const) {
      const result = aggregateCleanup(
        { structural: 'valid', independent: 'FAIL', receiptClaim: 'failed' },
        classifyAdmission([...conditions]),
      )
      expect(result.check.outcome).toBe('FAIL')
      expect(result.cleanupVerdict).toBe('failed')
    }
  })

  test('report integration: ADMITTED B1 result is INCOMPLETE, never PASS', () => {
    const item = confirmedCleanup(receipt(() => {}))
    const { input, projection } = projectionFor(baseRequest(), item)
    if (projection.kind !== 'projected') throw new Error('expected projection')
    const report = evaluateM0({
      executionId: input.request.executionId,
      admission: [],
      checks: [...projection.checks],
      cleanup: projection.cleanup,
    })
    if (report.kind !== 'report') throw new Error(`expected report, got ${JSON.stringify(report.problems)}`)
    expect(report.report.verdict).toBe('INCOMPLETE')
    expect(report.report.cleanupVerdict).toBe('unknown')
    expect(codesOf(report.report.limitations)).toContain('fer.integrity.capability-descriptor-unbound')
  })

  test('report integration: ADMISSION_INCOMPLETE keeps an independent FAIL', () => {
    const item = confirmedCleanup(receipt(r => { r.taskId = 'different' }))
    const { input, projection } = projectionFor(baseRequest(), item)
    if (projection.kind !== 'projected') throw new Error('expected projection')
    const report = evaluateM0({
      executionId: input.request.executionId,
      admission: ['context-missing'],
      checks: [...projection.checks],
      cleanup: projection.cleanup,
    })
    if (report.kind !== 'report') throw new Error(`expected report, got ${JSON.stringify(report.problems)}`)
    expect(report.report.verdict).toBe('FAIL')
  })

  test('report integration: ADMISSION_FAIL is fail-closed', () => {
    const item = confirmedCleanup(receipt(() => {}))
    const { input, projection } = projectionFor(baseRequest(), item)
    if (projection.kind !== 'projected') throw new Error('expected projection')
    const report = evaluateM0({
      executionId: input.request.executionId,
      admission: ['context-invalid'],
      checks: [...projection.checks],
      cleanup: projection.cleanup,
    })
    if (report.kind !== 'report') throw new Error(`expected report, got ${JSON.stringify(report.problems)}`)
    expect(report.report.verdict).toBe('FAIL')
    expect(report.report.cleanupVerdict).toBe('failed')
  })

  test('the B1 result exposes no report or verdict type', () => {
    const result = evaluate()
    expect('report' in result).toBe(false)
    expect('verdict' in result).toBe(false)
    expect('cleanupVerdict' in result).toBe(false)
  })
})
