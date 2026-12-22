import { describe, expect, test } from 'bun:test'
import {
  checkPartialEvidence,
  checkReceiptConsistency,
  checkResponse,
  isCleanSuccess,
  produceWorkloadResult,
  teardownError,
  workloadSucceeded,
} from '../../src/mvp/predicates.ts'
import { classifyTermination } from '../../src/mvp/termination.ts'
import { sampleReceipt } from '../fixtures.ts'
import {
  ambiguous404,
  confirmedTermination,
  failedTermination,
  ferReport,
  mvpArtifacts,
  mvpReceipt,
  mvpResult,
  NOW,
  REQUEST_DIGEST,
} from './fixtures.ts'

describe('workload producer', () => {
  test('a returned command is completed regardless of exit code', () => {
    expect(produceWorkloadResult({ kind: 'returned', exitCode: 0, durationMs: 10 }, { startedAt: NOW, endedAt: NOW }))
      .toEqual({ status: 'completed', exitCode: 0, startedAt: NOW, endedAt: NOW, durationMs: 10 })
    const failedCommand = produceWorkloadResult({ kind: 'returned', exitCode: 7, durationMs: 10 })
    expect(failedCommand.status).toBe('completed')
    expect(failedCommand.exitCode).toBe(7)
    expect(workloadSucceeded(failedCommand)).toBe(false)
  })

  test('non-returned outcomes carry no invented exit code', () => {
    expect(produceWorkloadResult({ kind: 'timed-out', durationMs: 10 })).toEqual({ status: 'timed_out', durationMs: 10 })
    expect(produceWorkloadResult({ kind: 'cancelled', durationMs: 10 })).toEqual({ status: 'cancelled', durationMs: 10 })
    expect(produceWorkloadResult({ kind: 'failed', durationMs: 10 })).toEqual({ status: 'failed', durationMs: 10 })
  })

  test('teardown outcome never changes the workload result', () => {
    const workload = produceWorkloadResult({ kind: 'returned', exitCode: 0, durationMs: 10 })
    const before = structuredClone(workload)
    const termination = classifyTermination({ outcome: 'http-404' })
    expect(termination.cleanup).toBe('unknown')
    expect(workload).toEqual(before)
    const receipt = mvpReceipt({ workload, termination })
    expect(workloadSucceeded(receipt.workload)).toBe(true)
    expect(isCleanSuccess(receipt)).toBe(false)
  })

  test('a clean success requires confirmed teardown', () => {
    expect(isCleanSuccess(mvpReceipt())).toBe(true)
    expect(isCleanSuccess(mvpReceipt({ termination: ambiguous404 }))).toBe(false)
    expect(isCleanSuccess(mvpReceipt({
      workload: { status: 'completed', exitCode: 7, durationMs: 1 },
    }))).toBe(false)
  })
})

describe('receipt consistency predicates', () => {
  test('a consistent receipt passes when artifacts are available', () => {
    expect(checkReceiptConsistency(mvpReceipt(), { artifacts: mvpArtifacts }).verdict).toBe('PASS')
    expect(checkReceiptConsistency(mvpReceipt()).verdict).toBe('INCOMPLETE')
  })

  test('the compatibility status must come from the workload, not teardown', () => {
    const receipt = mvpReceipt({
      execution: sampleReceipt({ status: 'failed', createdAt: NOW, startedAt: NOW, endedAt: NOW }),
    })
    const report = checkReceiptConsistency(receipt, { artifacts: mvpArtifacts })
    expect(report.verdict).toBe('FAIL')
    expect(report.predicates.find(item => item.id === 'mvp.check.compat-status/1')?.outcome).toBe('FAIL')
  })

  test('the compatibility endedAt must be the workload end', () => {
    const receipt = mvpReceipt({
      execution: sampleReceipt({ createdAt: NOW, startedAt: NOW, endedAt: '2026-12-22T00:00:01.000Z' }),
    })
    const report = checkReceiptConsistency(receipt, { artifacts: mvpArtifacts })
    expect(report.predicates.find(item => item.id === 'mvp.check.compat-ended-at/1')?.outcome).toBe('FAIL')
  })

  test('usage bytes must equal the transported artifact total', () => {
    const receipt = mvpReceipt({
      usage: { commandDurationMs: 1000, wallMs: 2000, outputBytes: 99, costSource: 'unavailable' },
    })
    const report = checkReceiptConsistency(receipt, { artifacts: mvpArtifacts })
    expect(report.predicates.find(item => item.id === 'mvp.check.usage-output-bytes/1')?.outcome).toBe('FAIL')
  })

  test('command duration cannot exceed wall time', () => {
    const receipt = mvpReceipt({
      usage: { commandDurationMs: 3000, wallMs: 2000, outputBytes: 5, costSource: 'unavailable' },
    })
    const report = checkReceiptConsistency(receipt, { artifacts: mvpArtifacts })
    expect(report.predicates.find(item => item.id === 'mvp.check.usage-durations/1')?.outcome).toBe('FAIL')
  })
})

describe('partial evidence', () => {
  const receipt = mvpReceipt({ termination: ambiguous404 })

  test('an unconfirmed teardown becomes an error that keeps the evidence', () => {
    const error = teardownError({
      termination: ambiguous404,
      executionId: 'exec-1',
      requestDigest: REQUEST_DIGEST,
      receipt,
      report: ferReport,
      artifacts: mvpArtifacts,
    })
    expect(error.code).toBe('cleanup_unknown')
    expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
    expect(error.partial).toEqual({ receipt, report: ferReport, artifacts: mvpArtifacts })
  })

  test('a failed teardown stays distinct from an unknown one', () => {
    const error = teardownError({ termination: failedTermination })
    expect(error.code).toBe('cleanup_failed')
    expect(error.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_failed' })
    expect(error.partial).toBeUndefined()
  })

  test('a confirmed teardown is not an error', () => {
    expect(() => teardownError({ termination: confirmedTermination })).toThrow()
  })

  test('checks that available evidence was not dropped', () => {
    const error = teardownError({ termination: ambiguous404, receipt, report: ferReport, artifacts: mvpArtifacts })
    expect(checkPartialEvidence(error, { receipt, report: ferReport, artifacts: mvpArtifacts }).outcome).toBe('PASS')
    expect(checkPartialEvidence(error, { receipt: mvpReceipt() }).outcome).toBe('FAIL')
    expect(checkPartialEvidence(teardownError({ termination: ambiguous404 }), { receipt }).outcome).toBe('FAIL')
    expect(checkPartialEvidence(error).outcome).toBe('NOT_EVALUATED')
  })
})

describe('response predicates', () => {
  test('a confirmed result binds to its request', () => {
    expect(checkResponse(mvpResult()).verdict).toBe('PASS')
  })

  test('a plain result cannot carry an unconfirmed teardown', () => {
    const response = mvpResult({ receipt: mvpReceipt({ termination: ambiguous404 }) })
    const report = checkResponse(response)
    expect(report.verdict).toBe('FAIL')
    expect(report.predicates.find(item => item.id === 'mvp.check.teardown-independence/1')?.outcome).toBe('FAIL')
  })

  test('a teardown error passes when its partial evidence is intact', () => {
    const receipt = mvpReceipt({ termination: ambiguous404 })
    const error = teardownError({ termination: ambiguous404, receipt, report: ferReport, artifacts: mvpArtifacts })
    expect(checkResponse(error, { receipt, report: ferReport, artifacts: mvpArtifacts }).verdict).toBe('PASS')
    expect(checkResponse(teardownError({ termination: ambiguous404 }), { receipt }).verdict).toBe('FAIL')
  })

  test('a result must bind to its top-level digest and execution id', () => {
    const report = checkResponse(mvpResult({ executionId: 'exec-2' }))
    expect(report.predicates.find(item => item.id === 'mvp.check.result-binding/1')?.outcome).toBe('FAIL')
  })

  test('a result binding fails when the receipt digest differs from the response digest', () => {
    const response = mvpResult({
      receipt: mvpReceipt({ requestDigest: `sha256:${'0'.repeat(64)}` }),
    })
    const report = checkResponse(response)
    expect(report.predicates.find(item => item.id === 'mvp.check.result-binding/1')?.outcome).toBe('FAIL')
    expect(report.verdict).toBe('FAIL')
  })
})
