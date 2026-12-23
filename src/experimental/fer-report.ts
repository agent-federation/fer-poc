/**
 * EXPERIMENTAL / NON-NORMATIVE: report consistency validation and the
 * serialization subset implemented by the FER v0.2 evaluator prototype.
 *
 * SOURCE: §10 report rules, §10.1 steps 7-8, §11 verdict rules, §3.1.1 array
 * ordering. This module does not compute `reportDigest`; see the experimental
 * README for the intentionally unimplemented wire properties.
 */
import {
  CHECK_IDS,
  CHECK_SCOPES,
  EXPERIMENTAL_LABEL,
  CLEANUP_CHECK_ID,
  isCheckOutcome,
  isCleanupVerdict,
  isExecutionVerdict,
  isKnownCheckId,
  type CleanupVerdict,
  type VerificationCheck,
  type VerificationReport,
} from './fer-types.ts'
import {
  aggregateExecutionVerdict,
  classifyAdmission,
  type AdmissionCondition,
  type D7A2Semantics,
  type EvaluationResult,
} from './fer-evaluator.ts'

export type ReportValidationProblemCode =
  | 'contract-version-invalid'
  | 'execution-id-missing'
  | 'execution-id-mismatch'
  | 'inventory-empty'
  | 'inventory-missing-check'
  | 'inventory-duplicate-check'
  | 'inventory-unknown-check'
  | 'inventory-scope-mismatch'
  | 'inventory-not-applicable'
  | 'inventory-applicability-mismatch'
  | 'check-outcome-invalid'
  | 'cleanup-check-outcome-invalid'
  | 'verdict-invalid'
  | 'verdict-mismatch'
  | 'verdict-fail-dominance'
  | 'cleanup-verdict-invalid'
  | 'cleanup-verdict-mismatch'
  | 'pass-under-non-admitted'
  | 'confirmed-under-non-admitted'
  | 'mutation-not-fail-closed'
  | 'missing-admission-limitation'
  | 'missing-cleanup-limitation'
  | 'missing-mutation-limitation'
  | 'limitations-invalid'
  | 'limitation-code-invalid'

export type ReportValidationProblem = { code: ReportValidationProblemCode; detail: string }

/**
 * Independent facts needed to validate a report against the pipeline. The
 * admission conditions come from the verifier deployment, never from the
 * report under validation.
 */
export type ReportValidationContext = {
  admission: readonly AdmissionCondition[]
  /** Trusted source fact: O-01 matched (no obligation, artifacts null/[]). */
  o01Established: boolean
  mutationOccurred?: boolean
  semantics?: D7A2Semantics
  expectedExecutionId?: string
}

export type ReportValidationResult = { valid: boolean; problems: ReportValidationProblem[] }

/**
 * Validate a report for structural and aggregate consistency with §10.1
 * step 8 as scoped by this prototype. It is fail-closed: any disagreement makes
 * the report invalid.
 */
export function validateReport(report: VerificationReport, context: ReportValidationContext): ReportValidationResult {
  const problems: ReportValidationProblem[] = []
  const add = (code: ReportValidationProblemCode, detail: string): void => {
    problems.push({ code, detail })
  }

  if (report.contractVersion !== '0.2') {
    add('contract-version-invalid', `contractVersion must be '0.2', got ${String(report.contractVersion)}`)
  }
  if (typeof report.executionId !== 'string' || report.executionId.length === 0) {
    add('execution-id-missing', 'executionId must be a non-empty string')
  } else if (context.expectedExecutionId !== undefined && report.executionId !== context.expectedExecutionId) {
    add('execution-id-mismatch', `executionId ${report.executionId} does not match ${context.expectedExecutionId}`)
  }

  const checks: VerificationCheck[] = Array.isArray(report.checks) ? report.checks : []
  if (checks.length === 0) add('inventory-empty', 'a report must carry the full check inventory')

  const byId = new Map<string, VerificationCheck[]>()
  for (const check of checks) {
    if (!check || typeof check !== 'object' || typeof check.id !== 'string') {
      add('inventory-unknown-check', 'check entry has no string id')
      continue
    }
    if (!isKnownCheckId(check.id)) {
      add('inventory-unknown-check', `unknown check id: ${check.id}`)
      continue
    }
    const list = byId.get(check.id) ?? []
    list.push(check)
    byId.set(check.id, list)

    if (!isCheckOutcome(check.outcome)) add('check-outcome-invalid', `${check.id}: invalid outcome ${String(check.outcome)}`)
    if (check.scope !== CHECK_SCOPES[check.id]) {
      add('inventory-scope-mismatch', `${check.id}: scope ${String(check.scope)} does not match ${CHECK_SCOPES[check.id]}`)
    }
  }

  for (const id of CHECK_IDS) {
    const count = byId.get(id)?.length ?? 0
    if (count === 0) add('inventory-missing-check', `missing check: ${id}`)
    if (count > 1) add('inventory-duplicate-check', `duplicate check: ${id} (${count} entries)`)
  }

  const outputDigest = byId.get('fer.check.output-digest/1')?.[0]
  const outputIsNotApplicable = outputDigest?.outcome === 'NOT_APPLICABLE'
  if (outputIsNotApplicable !== context.o01Established) {
    add(
      'inventory-applicability-mismatch',
      `output-digest/1 NOT_APPLICABLE is ${outputIsNotApplicable} but O-01 is ${context.o01Established ? 'established' : 'not established'}`,
    )
  }
  for (const [id, list] of byId) {
    for (const check of list) {
      if (check.outcome === 'NOT_APPLICABLE' && id !== 'fer.check.output-digest/1') {
        add('inventory-not-applicable', `${id}: NOT_APPLICABLE is permitted only for output-digest/1 under O-01`)
      }
      if (id === CLEANUP_CHECK_ID && check.outcome !== 'PASS' && check.outcome !== 'INCOMPLETE' && check.outcome !== 'FAIL') {
        add('cleanup-check-outcome-invalid', `cleanup/1 outcome must be PASS, INCOMPLETE or FAIL, got ${String(check.outcome)}`)
      }
    }
  }

  const admission = classifyAdmission(context.admission)
  const step7 = aggregateExecutionVerdict(checks, admission.status, context.semantics)
  const expectedVerdict = context.mutationOccurred ? 'FAIL' : step7.verdict
  if (report.verdict === undefined || !isExecutionVerdict(report.verdict)) {
    add('verdict-invalid', `verdict must be one of PASS/FAIL/INCOMPLETE, got ${String(report.verdict)}`)
  } else if (expectedVerdict === 'UNDEFINED') {
    add('verdict-mismatch', 'no report verdict is defined for this check state; the report must be rejected')
  } else if (report.verdict !== expectedVerdict) {
    add('verdict-mismatch', `verdict ${report.verdict} disagrees with the pipeline verdict ${expectedVerdict}`)
  }
  const executionChecks = checks.filter(check => check.scope === 'execution')
  if (executionChecks.some(check => check.outcome === 'FAIL') && report.verdict !== 'FAIL') {
    add('verdict-fail-dominance', 'a FAIL execution check must dominate the report verdict')
  }

  const cleanup = byId.get(CLEANUP_CHECK_ID)?.[0]
  const expectedCleanup: CleanupVerdict | undefined =
    cleanup?.outcome === 'PASS' ? 'confirmed'
      : cleanup?.outcome === 'INCOMPLETE' ? 'unknown'
        : cleanup?.outcome === 'FAIL' ? 'failed'
          : undefined
  if (!isCleanupVerdict(report.cleanupVerdict)) {
    add('cleanup-verdict-invalid', `cleanupVerdict must be confirmed/unknown/failed, got ${String(report.cleanupVerdict)}`)
  } else if (expectedCleanup !== undefined && report.cleanupVerdict !== expectedCleanup) {
    add('cleanup-verdict-mismatch', `cleanupVerdict ${report.cleanupVerdict} disagrees with cleanup/1 mapping ${expectedCleanup}`)
  }

  const nonAdmitted = admission.status !== 'ADMITTED' || context.mutationOccurred === true
  if (nonAdmitted && report.verdict === 'PASS') {
    add('pass-under-non-admitted', 'no report may claim PASS without admitted trusted context')
  }
  if (nonAdmitted && report.cleanupVerdict === 'confirmed') {
    add('confirmed-under-non-admitted', 'no report may claim confirmed cleanup without admitted trusted context')
  }

  const limitations = Array.isArray(report.limitations) ? report.limitations : []
  if (!Array.isArray(report.limitations)) add('limitations-invalid', 'limitations must be an array')
  const codes = new Set(limitations.map(limitation => limitation?.code))
  for (const limitation of admission.limitations) {
    if (!codes.has(limitation.code)) add('missing-admission-limitation', `missing mandatory admission limitation ${limitation.code}`)
  }
  if (report.cleanupVerdict === 'unknown' && !codes.has('fer.integrity.cleanup-unconfirmed')) {
    add('missing-cleanup-limitation', 'cleanupVerdict unknown requires fer.integrity.cleanup-unconfirmed')
  }
  if (report.cleanupVerdict === 'failed' && !codes.has('fer.integrity.cleanup-failed')) {
    add('missing-cleanup-limitation', 'cleanupVerdict failed requires fer.integrity.cleanup-failed')
  }

  if (context.mutationOccurred) {
    if (!codes.has('fer.trust.context-mutation')) add('missing-mutation-limitation', 'mutation abort requires fer.trust.context-mutation')
    if (!codes.has('fer.integrity.cleanup-failed')) add('missing-mutation-limitation', 'mutation abort requires fer.integrity.cleanup-failed')
    if (!checks.every(check => check.outcome === 'FAIL')) add('mutation-not-fail-closed', 'mutation abort must make every check FAIL')
    if (report.verdict !== 'FAIL') add('mutation-not-fail-closed', 'mutation abort must report verdict FAIL')
    if (report.cleanupVerdict !== 'failed') add('mutation-not-fail-closed', 'mutation abort must report cleanupVerdict failed')
  }

  for (const limitation of limitations) {
    if (!limitation || typeof limitation.code !== 'string' || !/^fer\.[a-z0-9.-]+$/.test(limitation.code)) {
      add('limitation-code-invalid', `invalid limitation code: ${String(limitation?.code)}`)
    }
  }

  return { valid: problems.length === 0, problems }
}

// ---------------------------------------------------------------------------
// Serialization subset
// ---------------------------------------------------------------------------

/** Code-point comparator (not UTF-16 code-unit order). */
export function compareCodePoint(a: string, b: string): number {
  const left = a[Symbol.iterator]()
  const right = b[Symbol.iterator]()
  for (;;) {
    const l = left.next()
    const r = right.next()
    if (l.done || r.done) return l.done ? (r.done ? 0 : -1) : 1
    const lc = l.value.codePointAt(0) ?? 0
    const rc = r.value.codePointAt(0) ?? 0
    if (lc !== rc) return lc - rc
  }
}

/**
 * Apply the §3.1.1 canonical ordering for the report arrays implemented here:
 * `checks` by id, `limitations` by code then detail. It neither deduplicates nor
 * validates; call it on a validated report.
 */
export function canonicalizeReport(report: VerificationReport): VerificationReport {
  return {
    ...report,
    checks: [...report.checks].sort((a, b) => compareCodePoint(a.id, b.id)),
    limitations: [...report.limitations].sort(
      (a, b) => compareCodePoint(a.code, b.code) || compareCodePoint(a.detail ?? '', b.detail ?? ''),
    ),
  }
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue)
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort(compareCodePoint)) {
      const item = record[key]
      if (item === undefined) continue
      sorted[key] = canonicalValue(item)
    }
    return sorted
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new TypeError('canonical JSON does not accept non-finite numbers')
  }
  return value
}

/**
 * Deterministic JSON for the implemented subset: sorted object keys and the
 * canonical array order above. It is not a full RFC 8785 JCS implementation
 * (no number canonicalization or Unicode normalization) and it does not
 * compute `reportDigest`.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalValue(value))
}

export function serializeReport(report: VerificationReport): string {
  return canonicalJson(canonicalizeReport(report))
}

// ---------------------------------------------------------------------------
// Experimental envelope
// ---------------------------------------------------------------------------

/**
 * Baseline metadata that must travel with an experimental report. A bare
 * `VerificationReport` with `verdict:'PASS'` is indistinguishable from a
 * normative FER v0.2 report, so external consumers serialize this envelope.
 */
export type ExperimentalBaseline = {
  contractRevision: string
  contractCommit: string
  contractSha256: string
}

/** Pinned FER contract baseline used by this prototype. */
export const FER_V023311_BASELINE: ExperimentalBaseline = Object.freeze({
  contractRevision: '0.2.3.3.11',
  contractCommit: 'c10f0fecdd56429ae84ae3a724f8871326f4a00f',
  contractSha256: '97c5bca75f5f18cef00961c5111c2922bb47ec24d2a2ddcc2c4dd87b890ef0f6',
})

/**
 * EXPERIMENTAL / NON-NORMATIVE wrapper. It is not a FER wire object: it nests
 * the FER report and records which aggregation semantics (source-derived
 * `literal` or owner-selected `owner-d7a2`) produced it.
 */
export type ExperimentalEnvelope = {
  experimental: true
  label: typeof EXPERIMENTAL_LABEL
  baseline: ExperimentalBaseline
  aggregationSemantics: D7A2Semantics
  report: VerificationReport
}

export type ExperimentalEvaluationResult = Extract<EvaluationResult, { kind: 'report' }>

/**
 * Derive the admission conditions a report already records. Used only to
 * re-check envelope consistency; it is not an admission authority.
 */
function admissionConditionsFromReport(report: VerificationReport): AdmissionCondition[] {
  const limitations = Array.isArray(report.limitations) ? report.limitations : []
  const codes = new Set(limitations.map(limitation => limitation?.code))
  const conditions: AdmissionCondition[] = []
  if (codes.has('fer.trust.verifier-context-missing')) conditions.push('context-missing')
  if (codes.has('fer.integrity.registry-snapshot-ambiguous')) conditions.push('snapshot-ambiguous')
  if (codes.has('fer.trust.verifier-context-invalid')) conditions.push('context-invalid')
  if (codes.has('fer.trust.trust-anchor-invalid')) conditions.push('trust-anchor-invalid')
  if (codes.has('fer.trust.registry-integrity-failure')) conditions.push('registry-integrity-failure')
  return conditions
}

/**
 * Build an envelope from a report and an explicitly claimed semantics,
 * rejecting the combination when the report's verdict does not follow from
 * that semantics (for example W1-O01 labeled `literal`).
 */
export function createExperimentalEnvelopeForReport(
  report: VerificationReport,
  aggregationSemantics: D7A2Semantics,
  baseline: ExperimentalBaseline = FER_V023311_BASELINE,
): ExperimentalEnvelope {
  if (!Array.isArray(report.checks)) {
    throw new Error('createExperimentalEnvelope: report.checks must be an array')
  }
  const limitations = Array.isArray(report.limitations) ? report.limitations : []
  const mutation = limitations.some(limitation => limitation?.code === 'fer.trust.context-mutation')
  const admission = classifyAdmission(admissionConditionsFromReport(report))
  const step7 = aggregateExecutionVerdict(report.checks, admission.status, aggregationSemantics)
  const expected = mutation ? 'FAIL' : step7.verdict
  if (expected === 'UNDEFINED' || report.verdict !== expected) {
    throw new Error(
      `createExperimentalEnvelope: inconsistent report/aggregation semantics: report verdict ${String(report.verdict)} but ${aggregationSemantics} aggregation yields ${expected}`,
    )
  }
  return {
    experimental: true,
    label: EXPERIMENTAL_LABEL,
    baseline: { ...baseline },
    aggregationSemantics,
    report,
  }
}

/**
 * Preferred constructor: derive the aggregation semantics from the evaluation
 * result itself, so the envelope cannot mislabel how the verdict was produced.
 */
export function createExperimentalEnvelope(
  evaluation: ExperimentalEvaluationResult,
  baseline: ExperimentalBaseline = FER_V023311_BASELINE,
): ExperimentalEnvelope {
  if (evaluation.step7.verdict === 'UNDEFINED') {
    throw new Error('createExperimentalEnvelope: the evaluation has no defined verdict')
  }
  const envelope = createExperimentalEnvelopeForReport(evaluation.report, evaluation.step7.semantics, baseline)
  if (envelope.report.verdict !== evaluation.step7.verdict) {
    throw new Error('createExperimentalEnvelope: evaluation step7 verdict disagrees with its report')
  }
  return envelope
}

/** Serialize the envelope, never the bare report, for external consumers. */
export function serializeExperimentalEnvelope(envelope: ExperimentalEnvelope): string {
  return canonicalJson({
    ...envelope,
    baseline: { ...envelope.baseline },
    report: canonicalizeReport(envelope.report),
  })
}
