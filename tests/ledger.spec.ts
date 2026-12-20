import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { JsonlLedger } from '../src/ledger.ts'
import type { VerificationReport } from '../src/verifier.ts'
import { sampleReceipt } from './fixtures.ts'

const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))) })

const report = (executionId: string): VerificationReport => ({
  ferVersion: '0.1',
  executionId,
  verdict: 'PASS',
  checks: [{ id: 'fer.check.task-binding/1', outcome: 'PASS' }],
  limitations: [],
})

describe('JSONL ledger', () => {
  test('appends once per execution id and reads it back', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fer-ledger-'))
    dirs.push(dir)
    const ledger = new JsonlLedger(join(dir, 'ledger.jsonl'))
    const receipt = sampleReceipt()
    const first = await ledger.record(receipt, report(receipt.executionId))
    const second = await ledger.record(receipt, report(receipt.executionId))
    expect(second.recordedAt).toBe(first.recordedAt)
    expect(await ledger.readAll()).toHaveLength(1)
    expect((await ledger.get(receipt.executionId))?.receipt.taskId).toBe('task-1')
  })

  test('serializes concurrent records for the same execution id', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fer-ledger-'))
    dirs.push(dir)
    const ledger = new JsonlLedger(join(dir, 'ledger.jsonl'))
    const receipt = sampleReceipt()
    const results = await Promise.all(Array.from({ length: 10 }, () => ledger.record(receipt, report(receipt.executionId))))
    expect(new Set(results.map(item => item.recordedAt)).size).toBe(1)
    expect(await ledger.readAll()).toHaveLength(1)
  })

  test('serializes concurrent records across instances for the same file', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fer-ledger-'))
    dirs.push(dir)
    const file = join(dir, 'ledger.jsonl')
    const first = new JsonlLedger(file)
    const second = new JsonlLedger(join(dir, '.', 'ledger.jsonl'))
    const receipt = sampleReceipt()
    const results = await Promise.all(Array.from({ length: 10 }, (_, index) =>
      (index % 2 ? first : second).record(receipt, report(receipt.executionId))))
    expect(new Set(results.map(item => item.recordedAt)).size).toBe(1)
    expect(await first.readAll()).toHaveLength(1)
    expect(await second.readAll()).toHaveLength(1)
  })

  test('returns an empty list when the ledger does not exist', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'fer-ledger-'))
    dirs.push(dir)
    expect(await new JsonlLedger(join(dir, 'missing.jsonl')).readAll()).toEqual([])
  })
})