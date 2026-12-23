import {
  EXECUTION_CHECK_IDS,
  isMixedCheck,
  type CleanupEvaluationInput,
  type EvaluationInput,
  type EvaluationResult,
  type ExecutionCheckId,
  type ExecutionCheckInput,
  type VerificationCheck,
} from '../../src/experimental/index.ts'

export type CheckOverrides = Partial<Record<ExecutionCheckId, Partial<ExecutionCheckInput>>>

/**
 * Full 11-check execution inventory. Defaults are all-PASS with an evaluated
 * context-dependent predicate for mixed checks; individual scenarios override.
 */
export function checkInputs(overrides: CheckOverrides = {}): ExecutionCheckInput[] {
  return EXECUTION_CHECK_IDS.map(id => {
    const base: ExecutionCheckInput = {
      id,
      independent: 'PASS',
      context: isMixedCheck(id) ? { kind: 'evaluated', outcome: 'PASS' } : { kind: 'not-applicable' },
    }
    return { ...base, ...(overrides[id] ?? {}) }
  })
}

export function cleanupInput(overrides: Partial<CleanupEvaluationInput> = {}): CleanupEvaluationInput {
  return {
    structural: 'valid',
    independent: 'PASS',
    evidence: 'confirmed',
    receiptClaim: 'confirmed',
    ...overrides,
  }
}

export function evaluationInput(overrides: Partial<EvaluationInput> = {}): EvaluationInput {
  return {
    executionId: 'exec-experimental-1',
    admission: [],
    checks: checkInputs(),
    cleanup: cleanupInput(),
    ...overrides,
  }
}

export function expectReport(result: EvaluationResult): Extract<EvaluationResult, { kind: 'report' }> {
  if (result.kind !== 'report') {
    throw new Error(`expected a report, got rejection: ${JSON.stringify(result.problems)}`)
  }
  return result
}

export function expectRejected(result: EvaluationResult): Extract<EvaluationResult, { kind: 'rejected' }> {
  if (result.kind !== 'rejected') {
    throw new Error(`expected a rejection, got report: ${JSON.stringify(result.report)}`)
  }
  return result
}

export function checkOf(
  result: Extract<EvaluationResult, { kind: 'report' }>,
  id: VerificationCheck['id'],
): VerificationCheck {
  const check = result.report.checks.find(item => item.id === id)
  if (!check) throw new Error(`check ${id} is missing from the report`)
  return check
}
