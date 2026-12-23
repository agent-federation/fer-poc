/**
 * CP-01–CP-10 acceptance scenarios from the G7 witness matrix, adapted to the
 * experimental evaluator's predicate-level inputs.
 *
 * Reference: docs/g7-audit-report.md §5 and audits/g7/witnesses/G7-WITNESS-MATRIX.json.
 * These fixtures model predicate outcomes, not concrete wire bytes.
 */
import { describe, expect, test } from 'bun:test'
import {
  aggregateExecutionVerdict,
  evaluate,
  validateReport,
} from '../../src/experimental/index.ts'
import {
  checkInputs,
  checkOf,
  cleanupInput,
  evaluationInput,
  expectRejected,
  expectReport,
} from './fixtures.ts'

const O01 = {
  independent: 'NOT_APPLICABLE',
  context: { kind: 'not-applicable' },
} as const

describe('G7 CP-01–CP-10', () => {
  test('CP-01 / W1-O01: O-01 stays NOT_APPLICABLE and D7-A2 is neutral only in the all-applicable-PASS aggregate', () => {
    const input = evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
      }),
    })
    const result = expectReport(evaluate(input))

    expect(result.report.verdict).toBe('PASS')
    expect(result.report.cleanupVerdict).toBe('confirmed')
    // The check outcome is preserved, never rewritten to PASS.
    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('NOT_APPLICABLE')
    // Literal step 7 has no branch; §11.0 has no admitted aggregate; the owner overlay supplies PASS.
    expect(result.step7.literal).toBe('UNDEFINED')
    expect(result.step7.section110).toBe('NOT_DEFINED')
    expect(result.step7.ownerD7A2).toBe('PASS')

    const validation = validateReport(result.report, { admission: [], o01Established: true })
    expect(validation.problems).toEqual([])
    expect(validation.valid).toBe(true)

    // Without the labeled overlay the report is not serializable.
    const literal = expectRejected(evaluate({ ...input, semantics: 'literal' }))
    expect(literal.problems.map(problem => problem.code)).toContain('step7-no-branch')
  })

  test('CP-02: an execution FAIL dominates and D7-A2 cannot neutralize it', () => {
    const result = expectReport(evaluate(evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.producer-claims/1': {
          independent: 'FAIL',
          independentLimitations: [{ code: 'fer.trust.producer-claims-consistency-only' }],
        },
      }),
    })))

    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('confirmed')
    expect(checkOf(result, 'fer.check.producer-claims/1').outcome).toBe('FAIL')
    expect(result.step7.ownerD7A2).toBe('FAIL')
    expect(result.step7.literal).toBe('FAIL')
  })

  test('CP-03: ADMISSION_INCOMPLETE with O-01 yields INCOMPLETE/unknown', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-missing'],
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
      cleanup: cleanupInput({ evidence: undefined, receiptClaim: 'confirmed' }),
    })))

    expect(result.report.verdict).toBe('INCOMPLETE')
    expect(result.report.cleanupVerdict).toBe('unknown')
    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('NOT_APPLICABLE')
    expect(checkOf(result, 'fer.check.output-limit/1').outcome).toBe('INCOMPLETE')
    expect(checkOf(result, 'fer.check.capabilities/1').outcome).toBe('INCOMPLETE')
    expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe('INCOMPLETE')

    const validation = validateReport(result.report, { admission: ['context-missing'], o01Established: true })
    expect(validation.problems).toEqual([])
  })

  test('CP-04: ADMISSION_FAIL is fail-closed; N/A is retained only for output-digest/1', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-invalid'],
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
    })))

    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('failed')
    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('NOT_APPLICABLE')
    expect(checkOf(result, 'fer.check.output-limit/1').outcome).toBe('FAIL')
    expect(checkOf(result, 'fer.check.capabilities/1').outcome).toBe('FAIL')
    expect(checkOf(result, 'fer.check.contract/1').outcome).toBe('PASS')
    expect(result.report.limitations.map(item => item.code)).toContain('fer.trust.verifier-context-invalid')

    const validation = validateReport(result.report, { admission: ['context-invalid'], o01Established: true })
    expect(validation.problems).toEqual([])
  })

  test('CP-05: O-16 without a schema obligation is still INCOMPLETE under non-admitted context', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-missing'],
      checks: checkInputs({
        // No schema obligation: schema validation is N/A, independent O-16 predicates pass.
        'fer.check.output-digest/1': { independent: 'PASS', context: { kind: 'not-applicable' } },
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
      cleanup: cleanupInput({ evidence: undefined }),
    })))

    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('INCOMPLETE')
    expect(result.report.verdict).toBe('INCOMPLETE')
  })

  test('CP-06: O-16 with a schema obligation is context-dependent and INCOMPLETE under non-admitted context', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-missing'],
      checks: checkInputs({
        // Schema obligation present: the schema-validation predicate is context-dependent.
        'fer.check.output-digest/1': { independent: 'PASS', context: { kind: 'required-unavailable' } },
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
      cleanup: cleanupInput({ evidence: undefined }),
    })))

    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('INCOMPLETE')
    expect(result.report.verdict).toBe('INCOMPLETE')
  })

  test('CP-07 / D5-YES: a check-level output-digest PASS may coexist with report FAIL under ADMISSION_FAIL', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-invalid'],
      checks: checkInputs({
        // O-16 without schema: no context-dependent predicate applies (D8-B2).
        'fer.check.output-digest/1': { independent: 'PASS', context: { kind: 'not-applicable' } },
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
    })))

    expect(checkOf(result, 'fer.check.output-digest/1').outcome).toBe('PASS')
    expect(checkOf(result, 'fer.check.output-limit/1').outcome).toBe('FAIL')
    expect(checkOf(result, 'fer.check.capabilities/1').outcome).toBe('FAIL')
    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('failed')

    const validation = validateReport(result.report, { admission: ['context-invalid'], o01Established: false })
    expect(validation.problems).toEqual([])
  })

  test('CP-08: an independent FAIL dominates ADMISSION_INCOMPLETE', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-missing'],
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.producer-claims/1': { independent: 'FAIL' },
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
      cleanup: cleanupInput({ evidence: undefined }),
    })))

    expect(checkOf(result, 'fer.check.producer-claims/1').outcome).toBe('FAIL')
    expect(checkOf(result, 'fer.check.output-limit/1').outcome).toBe('INCOMPLETE')
    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('unknown')
  })

  test('CP-09: cleanup FAIL does not enter execution aggregation', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-missing'],
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
      cleanup: cleanupInput({
        evidence: undefined,
        independent: 'FAIL',
        independentLimitations: [{ code: 'fer.integrity.destruction-observation-invalid' }],
      }),
    })))

    expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('failed')
    // Execution verdict is exactly CP-03's INCOMPLETE.
    expect(result.report.verdict).toBe('INCOMPLETE')
  })

  test('CP-10: an empty inventory is rejected, not a vacuous PASS', () => {
    // The literal step-7 rule alone is vacuously PASS over an empty inventory...
    const literal = aggregateExecutionVerdict([], 'ADMITTED', 'literal')
    expect(literal.literal).toBe('PASS')
    // ...and the guarded owner overlay refuses it.
    const owner = aggregateExecutionVerdict([], 'ADMITTED', 'owner-d7a2')
    expect(owner.ownerD7A2).toBe('UNDEFINED')

    const rejected = expectRejected(evaluate(evaluationInput({ checks: [] })))
    expect(rejected.problems.map(problem => problem.code)).toContain('inventory-empty')
  })
})
