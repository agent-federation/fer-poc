import { describe, expect, test } from 'bun:test'
import { MvpErrorSchema, MvpResponseSchema, MvpResultSchema } from '../../src/mvp/response.ts'
import { ferReport, mvpArtifacts, mvpError, mvpReceipt, mvpResult } from './fixtures.ts'

describe('MVP response schemas', () => {
  test('parses a complete result', () => {
    const parsed = MvpResponseSchema.parse(mvpResult())
    expect(parsed.kind).toBe('result')
    if (parsed.kind !== 'result') throw new Error('unreachable')
    expect(parsed.receipt.workload.status).toBe('completed')
    expect(parsed.receipt.termination.cleanup).toBe('confirmed')
    expect(parsed.artifacts[0]?.encoding).toBe('base64')
  })

  test('parses a complete error with partial evidence', () => {
    const parsed = MvpResponseSchema.parse(mvpError())
    expect(parsed.kind).toBe('error')
    if (parsed.kind !== 'error') throw new Error('unreachable')
    expect(parsed.partial?.receipt?.termination.cleanup).toBe('unknown')
    expect(parsed.lifecycle).toEqual({ phase: 'cleanup_unknown', cleanup: 'cleanup_unknown' })
  })

  test('accepts the real v0.1 verifier report', () => {
    expect(ferReport.verdict).toBe('PASS')
    expect(MvpResultSchema.parse(mvpResult()).report.checks.length).toBeGreaterThan(0)
  })

  test('rejects a wrong envelope version', () => {
    expect(MvpResultSchema.safeParse({ ...mvpResult(), mvpVersion: 'fer.mvp/1' }).success).toBe(false)
  })

  test('rejects a completed workload without an exit code', () => {
    const value = mvpResult({ receipt: mvpReceipt({ workload: { status: 'completed', durationMs: 1 } }) })
    expect(MvpResultSchema.safeParse(value).success).toBe(false)
  })

  test('rejects a cost source that disagrees with the provider cost', () => {
    const missingCost = mvpResult({
      receipt: mvpReceipt({ usage: { commandDurationMs: 1, wallMs: 1, outputBytes: 0, costSource: 'provider' } }),
    })
    expect(MvpResultSchema.safeParse(missingCost).success).toBe(false)
    const inventedCost = mvpResult({
      receipt: mvpReceipt({
        usage: { commandDurationMs: 1, wallMs: 1, outputBytes: 0, costSource: 'unavailable', providerCostMicroUsd: 5 },
      }),
    })
    expect(MvpResultSchema.safeParse(inventedCost).success).toBe(false)
  })

  test('rejects unknown fields in strict objects', () => {
    expect(MvpResultSchema.safeParse({ ...mvpResult(), extra: true }).success).toBe(false)
    expect(MvpErrorSchema.safeParse({ ...mvpError(), partial: { ...mvpError().partial, extra: true } }).success).toBe(false)
  })

  test('rejects an artifact without transported bytes', () => {
    const { data: _data, ...artifactWithoutData } = mvpArtifacts[0]!
    const value = mvpResult({ artifacts: [artifactWithoutData as any] })
    expect(MvpResultSchema.safeParse(value).success).toBe(false)
  })

  test('rejects an invalid verifier report', () => {
    const value = mvpResult({ report: { ...ferReport, verdict: 'MAYBE' as any } })
    expect(MvpResultSchema.safeParse(value).success).toBe(false)
  })

  test('rejects an unknown response kind', () => {
    expect(MvpResponseSchema.safeParse({ mvpVersion: 'fer.mvp/0', kind: 'other' }).success).toBe(false)
  })
})
