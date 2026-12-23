/**
 * Inventory, aggregation, cleanup separation, mutation and report-validation
 * tests for the experimental FER v0.2 evaluator.
 */
import { describe, expect, test } from 'bun:test'
import {
  CHECK_IDS,
  EXECUTION_CHECK_IDS,
  EXPERIMENTAL_LABEL,
  FER_V023311_BASELINE,
  aggregateExecutionCheck,
  aggregateExecutionVerdict,
  canonicalizeReport,
  createExperimentalEnvelope,
  createExperimentalEnvelopeForReport,
  serializeExperimentalEnvelope,
  classifyAdmission,
  contextMutationReport,
  evaluate,
  serializeReport,
  validateReport,
  type AdmissionCondition,
  type CheckId,
  type CleanupEvidenceOutcome,
  type ExecutionCheckInput,
  type VerificationReport,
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

function o01Report(): VerificationReport {
  return expectReport(evaluate(evaluationInput({
    checks: checkInputs({
      'fer.check.output-digest/1': O01,
      'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
      'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
    }),
  }))).report
}

describe('inventory', () => {
  test('is exactly 11 unique execution checks plus the separate cleanup check', () => {
    expect(EXECUTION_CHECK_IDS).toHaveLength(11)
    expect(new Set(EXECUTION_CHECK_IDS).size).toBe(11)
    expect(CHECK_IDS).toHaveLength(12)
    expect(CHECK_IDS.at(-1)).toBe('fer.check.cleanup/1')
  })

  test('rejects missing, duplicate and unknown check IDs', () => {
    const missing = expectRejected(evaluate(evaluationInput({
      checks: checkInputs().filter(check => check.id !== 'fer.check.lifecycle/1'),
    })))
    expect(missing.problems.map(problem => problem.code)).toContain('inventory-missing-check')

    const all = checkInputs()
    const duplicate = expectRejected(evaluate(evaluationInput({ checks: [...all, all[0]!] })))
    expect(duplicate.problems.map(problem => problem.code)).toContain('inventory-duplicate-check')

    const unknownCheck = { id: 'fer.check.unknown/1', independent: 'PASS', context: { kind: 'not-applicable' } } as unknown as ExecutionCheckInput
    const unknown = expectRejected(evaluate(evaluationInput({ checks: [...all, unknownCheck] })))
    expect(unknown.problems.map(problem => problem.code)).toContain('inventory-unknown-check')
  })

  test('rejects an unknown context predicate discriminant at runtime', () => {
    const all = checkInputs()
    const malformed = { ...all[0]!, context: { kind: 'bogus' } } as unknown as ExecutionCheckInput
    const result = expectRejected(evaluate(evaluationInput({ checks: [malformed, ...all.slice(1)] })))
    expect(result.problems.map(problem => problem.code)).toContain('inventory-context-invalid')

    // Direct aggregation of malformed input is fail-closed too, never PASS.
    const aggregated = aggregateExecutionCheck(malformed, classifyAdmission([]))
    expect(aggregated.check.outcome).toBe('INCOMPLETE')
  })

  test('rejects malformed evaluated payloads, not just the discriminant', () => {
    const all = checkInputs()
    const badOutcome = { ...all[0]!, context: { kind: 'evaluated', outcome: 'BOGUS' } } as unknown as ExecutionCheckInput
    const badLimitations = {
      ...all[0]!,
      context: { kind: 'evaluated', outcome: 'PASS', limitations: 'not-an-array' },
    } as unknown as ExecutionCheckInput

    for (const malformed of [badOutcome, badLimitations]) {
      const result = expectRejected(evaluate(evaluationInput({ checks: [malformed, ...all.slice(1)] })))
      expect(result.problems.map(problem => problem.code)).toContain('inventory-context-invalid')
      // Direct aggregation never promotes a malformed evaluated payload to PASS.
      expect(aggregateExecutionCheck(malformed, classifyAdmission([])).check.outcome).toBe('INCOMPLETE')
    }

    const valid: ExecutionCheckInput = {
      ...all[0]!,
      context: { kind: 'evaluated', outcome: 'PASS', limitations: [{ code: 'fer.integrity.configuration-unbound' }] },
    }
    expect(aggregateExecutionCheck(valid, classifyAdmission([])).check.outcome).toBe('PASS')
  })

  test('rejects a NOT_APPLICABLE outcome outside output-digest/1', () => {
    const result = expectRejected(evaluate(evaluationInput({
      checks: checkInputs({ 'fer.check.contract/1': { independent: 'NOT_APPLICABLE' } }),
    })))
    expect(result.problems.map(problem => problem.code)).toContain('inventory-not-applicable')
  })

  test('rejects structurally invalid receipt cleanup input without a report', () => {
    const result = expectRejected(evaluate(evaluationInput({
      cleanup: cleanupInput({ structural: { invalid: 'not_attempted is forbidden in a v0.2 receipt' } }),
    })))
    expect(result.problems.map(problem => problem.code)).toContain('producer-input-rejected')
  })
})

describe('admission', () => {
  test('FAIL admission conditions dominate INCOMPLETE conditions', () => {
    const classification = classifyAdmission(['context-missing', 'context-invalid'])
    expect(classification.status).toBe('ADMISSION_FAIL')
    expect(classification.limitations.map(item => item.code)).toEqual([
      'fer.trust.verifier-context-missing',
      'fer.trust.verifier-context-invalid',
    ])
  })

  test('unknown admission conditions fail closed', () => {
    const classification = classifyAdmission(['bogus'] as unknown as AdmissionCondition[])
    expect(classification.status).toBe('ADMISSION_FAIL')
    expect(classification.limitations.map(item => item.code)).toContain('fer.trust.verifier-context-invalid')
  })

  test('ADMISSION_FAIL cannot produce a report PASS', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['trust-anchor-invalid'],
      cleanup: cleanupInput({ evidence: undefined }),
    })))
    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('failed')
  })

  test('ADMISSION_INCOMPLETE cannot produce a report PASS', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['snapshot-ambiguous'],
      cleanup: cleanupInput({ evidence: undefined }),
    })))
    expect(result.report.verdict).toBe('INCOMPLETE')
    expect(result.report.cleanupVerdict).toBe('unknown')
  })
})

describe('aggregation', () => {
  test('FAIL dominates INCOMPLETE', () => {
    const result = expectReport(evaluate(evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'INCOMPLETE' } },
        'fer.check.producer-claims/1': { independent: 'FAIL' },
      }),
    })))
    expect(checkOf(result, 'fer.check.output-limit/1').outcome).toBe('INCOMPLETE')
    expect(checkOf(result, 'fer.check.producer-claims/1').outcome).toBe('FAIL')
    expect(result.report.verdict).toBe('FAIL')
  })

  test('cleanup FAIL leaves an all-execution-PASS verdict at PASS', () => {
    const result = expectReport(evaluate(evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
      }),
      cleanup: cleanupInput({ independent: 'FAIL' }),
    })))
    expect(result.report.verdict).toBe('PASS')
    expect(result.report.cleanupVerdict).toBe('failed')
    expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe('FAIL')
  })

  test('D7-A2 never turns an invalid inventory into PASS', () => {
    const rejected = expectRejected(evaluate(evaluationInput({
      checks: checkInputs().filter(check => check.id !== 'fer.check.contract/1'),
    })))
    expect(rejected.problems.map(problem => problem.code)).toContain('inventory-missing-check')

    // A full inventory with N/A on a non-output check is still invalid.
    const invalidChecks = checkInputs({ 'fer.check.contract/1': { independent: 'NOT_APPLICABLE' } })
    expect(aggregateExecutionVerdict(invalidChecks.map(check => ({
      id: check.id, scope: 'execution' as const, outcome: check.independent,
    })), 'ADMITTED').ownerD7A2).toBe('UNDEFINED')
  })
})

describe('cleanup claim consistency (§10.1 step 6)', () => {
  const cases: ReadonlyArray<{
    evidence: CleanupEvidenceOutcome
    claim: CleanupEvidenceOutcome
    check: 'PASS' | 'INCOMPLETE' | 'FAIL'
    verdict: 'confirmed' | 'unknown' | 'failed'
    mismatch: boolean
  }> = [
    { evidence: 'confirmed', claim: 'confirmed', check: 'PASS', verdict: 'confirmed', mismatch: false },
    { evidence: 'confirmed', claim: 'unknown', check: 'INCOMPLETE', verdict: 'unknown', mismatch: true },
    { evidence: 'confirmed', claim: 'failed', check: 'FAIL', verdict: 'failed', mismatch: true },
    { evidence: 'unknown', claim: 'confirmed', check: 'INCOMPLETE', verdict: 'unknown', mismatch: true },
    { evidence: 'unknown', claim: 'unknown', check: 'INCOMPLETE', verdict: 'unknown', mismatch: false },
    { evidence: 'unknown', claim: 'failed', check: 'FAIL', verdict: 'failed', mismatch: true },
    { evidence: 'failed', claim: 'confirmed', check: 'FAIL', verdict: 'failed', mismatch: true },
    { evidence: 'failed', claim: 'unknown', check: 'FAIL', verdict: 'failed', mismatch: true },
    { evidence: 'failed', claim: 'failed', check: 'FAIL', verdict: 'failed', mismatch: false },
  ]

  for (const item of cases) {
    test(`evidence ${item.evidence} + receipt claim ${item.claim}`, () => {
      const result = expectReport(evaluate(evaluationInput({
        checks: checkInputs({
          'fer.check.output-digest/1': O01,
          'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
          'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        }),
        cleanup: cleanupInput({ evidence: item.evidence, receiptClaim: item.claim }),
      })))
      expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe(item.check)
      expect(result.report.cleanupVerdict).toBe(item.verdict)
      const codes = result.report.limitations.map(limitation => limitation.code)
      expect(codes.includes('fer.integrity.cleanup-claim-mismatch')).toBe(item.mismatch)
    })
  }

  test('provider-response-only confirmation cannot confirm cleanup', () => {
    const result = expectReport(evaluate(evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
      }),
      cleanup: cleanupInput({ providerResponsesOnly: true }),
    })))
    expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe('INCOMPLETE')
    expect(result.report.cleanupVerdict).toBe('unknown')
    const codes = result.report.limitations.map(limitation => limitation.code)
    expect(codes).toContain('fer.trust.provider-response-unauthenticated')
    expect(codes).toContain('fer.integrity.cleanup-unconfirmed')
  })
})

describe('mid-verification mutation', () => {
  test('aborts fail-closed with every check FAIL and discards earlier PASS evidence', () => {
    const result = expectReport(evaluate(evaluationInput({ mutationOccurred: true })))
    expect(result.report.verdict).toBe('FAIL')
    expect(result.report.cleanupVerdict).toBe('failed')
    expect(result.report.checks).toHaveLength(12)
    expect(result.report.checks.every(check => check.outcome === 'FAIL')).toBe(true)
    const codes = result.report.limitations.map(limitation => limitation.code)
    expect(codes).toContain('fer.trust.context-mutation')
    expect(codes).toContain('fer.integrity.cleanup-failed')

    const validation = validateReport(result.report, {
      admission: [],
      o01Established: false,
      mutationOccurred: true,
    })
    expect(validation.problems).toEqual([])
  })
})

describe('report validation (step 8 subset)', () => {
  test('accepts a report that agrees with the pipeline', () => {
    expect(validateReport(o01Report(), { admission: [], o01Established: true }).valid).toBe(true)
  })

  test('rejects missing, duplicate, unknown and scope-mismatched checks', () => {
    const report = o01Report()
    const cases: Array<{ name: string; checks: VerificationReport['checks'] }> = [
      { name: 'missing', checks: report.checks.filter(check => check.id !== 'fer.check.lifecycle/1') },
      { name: 'duplicate', checks: [...report.checks, report.checks[0]!] },
      { name: 'unknown', checks: [...report.checks, { id: 'fer.check.unknown/1' as CheckId, scope: 'execution', outcome: 'PASS' }] },
      {
        name: 'scope',
        checks: report.checks.map(check => check.id === 'fer.check.contract/1' ? { ...check, scope: 'cleanup' as const } : check),
      },
    ]
    for (const item of cases) {
      const validation = validateReport({ ...report, checks: item.checks }, { admission: [], o01Established: true })
      expect(validation.valid, item.name).toBe(false)
    }
  })

  test('rejects a check-level NOT_APPLICABLE rewritten to PASS', () => {
    const report = o01Report()
    const rewritten: VerificationReport = {
      ...report,
      checks: report.checks.map(check =>
        check.id === 'fer.check.output-digest/1' ? { ...check, outcome: 'PASS' } : check),
    }
    const validation = validateReport(rewritten, { admission: [], o01Established: true })
    expect(validation.problems.map(problem => problem.code)).toContain('inventory-applicability-mismatch')
  })

  test('rejects a verdict that disagrees with the checks', () => {
    const report = o01Report()
    const validation = validateReport({ ...report, verdict: 'FAIL' }, { admission: [], o01Established: true })
    expect(validation.problems.map(problem => problem.code)).toContain('verdict-mismatch')
  })

  test('rejects any verdict when the pipeline defines none (W1-O01 without D7-A2)', () => {
    const report = o01Report()
    const validation = validateReport({ ...report, verdict: 'FAIL' }, {
      admission: [], o01Established: true, semantics: 'literal',
    })
    expect(validation.problems.map(problem => problem.code)).toContain('verdict-mismatch')
  })

  test('rejects PASS despite a FAIL check', () => {
    const report = o01Report()
    const checks = report.checks.map(check =>
      check.id === 'fer.check.contract/1' ? { ...check, outcome: 'FAIL' as const } : check)
    const validation = validateReport({ ...report, checks }, { admission: [], o01Established: true })
    expect(validation.problems.map(problem => problem.code)).toContain('verdict-fail-dominance')
  })

  const cleanupMappings: ReadonlyArray<{ outcome: 'PASS' | 'INCOMPLETE' | 'FAIL'; verdict: 'confirmed' | 'unknown' | 'failed' }> = [
    { outcome: 'PASS', verdict: 'confirmed' },
    { outcome: 'INCOMPLETE', verdict: 'unknown' },
    { outcome: 'FAIL', verdict: 'failed' },
  ]
  for (const item of cleanupMappings) {
    test(`maps cleanup/1 ${item.outcome} to cleanupVerdict ${item.verdict}`, () => {
      const mapped = evaluate(evaluationInput({
        checks: checkInputs({
          'fer.check.output-digest/1': O01,
          'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
          'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        }),
        cleanup: item.outcome === 'PASS'
          ? cleanupInput()
          : item.outcome === 'INCOMPLETE'
            ? cleanupInput({ evidence: 'unknown', receiptClaim: 'unknown' })
            : cleanupInput({ independent: 'FAIL' }),
      }))
      const result = expectReport(mapped)
      expect(checkOf(result, 'fer.check.cleanup/1').outcome).toBe(item.outcome)
      expect(result.report.cleanupVerdict).toBe(item.verdict)
      expect(validateReport(result.report, { admission: [], o01Established: true }).valid).toBe(true)
      // A wrong mapping is rejected.
      const wrong = item.verdict === 'confirmed' ? 'failed' : 'confirmed'
      expect(validateReport({ ...result.report, cleanupVerdict: wrong }, {
        admission: [], o01Established: true,
      }).valid).toBe(false)
    })
  }

  test('rejects PASS/confirmed under non-admitted context', () => {
    const report = o01Report()
    const validation = validateReport(report, { admission: ['context-missing'], o01Established: true })
    const codes = validation.problems.map(problem => problem.code)
    expect(codes).toContain('pass-under-non-admitted')
    expect(codes).toContain('confirmed-under-non-admitted')
    expect(codes).toContain('missing-admission-limitation')
  })

  test('rejects a missing mandatory admission limitation', () => {
    const result = expectReport(evaluate(evaluationInput({
      admission: ['context-invalid'],
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'required-unavailable' } },
        'fer.check.capabilities/1': { context: { kind: 'required-unavailable' } },
      }),
    })))
    const stripped: VerificationReport = {
      ...result.report,
      limitations: result.report.limitations.filter(limitation => limitation.code !== 'fer.trust.verifier-context-invalid'),
    }
    const validation = validateReport(stripped, { admission: ['context-invalid'], o01Established: true })
    expect(validation.problems.map(problem => problem.code)).toContain('missing-admission-limitation')
  })

  test('rejects a report claiming PASS after a mutation', () => {
    const report = o01Report()
    const validation = validateReport(report, { admission: [], o01Established: true, mutationOccurred: true })
    const codes = validation.problems.map(problem => problem.code)
    expect(codes).toContain('mutation-not-fail-closed')
    expect(codes).toContain('missing-mutation-limitation')
  })

  test('context-mutation report is the only accepted mutation shape', () => {
    const report = contextMutationReport('exec-experimental-1')
    const validation = validateReport(report, { admission: [], o01Established: false, mutationOccurred: true })
    expect(validation.problems).toEqual([])
  })
})

describe('serialization subset', () => {
  test('canonicalizes checks by id and limitations by code', () => {
    const report = o01Report()
    const canonical = canonicalizeReport(report)
    const ids = canonical.checks.map(check => check.id)
    expect(ids).toEqual([...ids].sort())
    const codes = canonical.limitations.map(limitation => limitation.code)
    expect(codes).toEqual([...codes].sort())
  })

  test('produces the same bytes for permuted report arrays', () => {
    const report = o01Report()
    const permuted: VerificationReport = {
      ...report,
      checks: [...report.checks].reverse(),
      limitations: [...report.limitations].reverse(),
    }
    expect(serializeReport(permuted)).toBe(serializeReport(report))
  })

  test('the experimental envelope carries the baseline and the D7-A2 semantics', () => {
    const result = expectReport(evaluate(evaluationInput({
      checks: checkInputs({
        'fer.check.output-digest/1': O01,
        'fer.check.output-limit/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
        'fer.check.capabilities/1': { context: { kind: 'evaluated', outcome: 'PASS' } },
      }),
    })))
    const envelope = createExperimentalEnvelope(result)

    expect(envelope.experimental).toBe(true)
    expect(envelope.label).toBe(EXPERIMENTAL_LABEL)
    expect(envelope.baseline).toEqual(FER_V023311_BASELINE)
    expect(envelope.baseline.contractRevision).toBe('0.2.3.3.11')
    expect(envelope.baseline.contractCommit).toBe('c10f0fecdd56429ae84ae3a724f8871326f4a00f')
    expect(envelope.aggregationSemantics).toBe('owner-d7a2')
    expect(envelope.report.verdict).toBe('PASS')

    const parsed = JSON.parse(serializeExperimentalEnvelope(envelope)) as Record<string, unknown>
    expect(parsed.aggregationSemantics).toBe('owner-d7a2')
    expect((parsed.baseline as Record<string, unknown>).contractRevision).toBe('0.2.3.3.11')
    expect((parsed.report as Record<string, unknown>).verdict).toBe('PASS')
  })

  test('the envelope carries literal semantics when that is what produced the verdict', () => {
    const literalResult = expectReport(evaluate(evaluationInput({ semantics: 'literal' })))
    expect(literalResult.step7.semantics).toBe('literal')
    const envelope = createExperimentalEnvelope(literalResult)
    const parsed = JSON.parse(serializeExperimentalEnvelope(envelope)) as Record<string, unknown>
    expect(parsed.aggregationSemantics).toBe('literal')
  })

  test('rejects an inconsistent report/semantics combination', () => {
    // W1-O01 has no literal step-7 branch, so labeling its PASS report `literal` is invalid.
    expect(() => createExperimentalEnvelopeForReport(o01Report(), 'literal')).toThrow(/inconsistent/)
    // The same report is consistent under the owner overlay it was produced with.
    expect(createExperimentalEnvelopeForReport(o01Report(), 'owner-d7a2').aggregationSemantics).toBe('owner-d7a2')
  })

  test('the envelope serialization is deterministic for permuted report arrays', () => {
    const report = o01Report()
    const permuted: VerificationReport = {
      ...report,
      checks: [...report.checks].reverse(),
      limitations: [...report.limitations].reverse(),
    }
    expect(serializeExperimentalEnvelope(createExperimentalEnvelopeForReport(permuted, 'owner-d7a2')))
      .toBe(serializeExperimentalEnvelope(createExperimentalEnvelopeForReport(report, 'owner-d7a2')))
  })
})
