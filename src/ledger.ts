/** Append-only JSONL execution ledger. Idempotent by execution id. */
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { ExecutionReceipt } from './contract.ts'
import type { VerificationReport } from './verifier.ts'

export interface LedgerRecord {
  recordedAt: string
  receipt: ExecutionReceipt
  report: VerificationReport
}

const queues = new Map<string, Promise<void>>()

/** One JSON object per line; a repeated execution id is not appended twice. */
export class JsonlLedger {
  constructor(private readonly path: string) {}

  async record(receipt: ExecutionReceipt, report: VerificationReport, now = new Date()): Promise<LedgerRecord> {
    // The queue is shared by every instance in this process and keyed by the
    // normalized path, so two instances writing the same file cannot race the
    // idempotency check. It is still not a cross-process lock.
    const key = resolve(this.path)
    const previous = queues.get(key) ?? Promise.resolve()
    const run = previous.then(() => this.recordOnce(receipt, report, now), () => this.recordOnce(receipt, report, now))
    const tail = run.then(() => undefined, () => undefined)
    queues.set(key, tail)
    void tail.finally(() => {
      if (queues.get(key) === tail) queues.delete(key)
    })
    return run
  }

  private async recordOnce(receipt: ExecutionReceipt, report: VerificationReport, now: Date): Promise<LedgerRecord> {
    const existing = await this.get(receipt.executionId)
    if (existing) return existing
    const record: LedgerRecord = { recordedAt: now.toISOString(), receipt, report }
    await mkdir(dirname(this.path), { recursive: true })
    await appendFile(this.path, `${JSON.stringify(record)}\n`, 'utf8')
    return record
  }

  async readAll(): Promise<LedgerRecord[]> {
    let text: string
    try {
      text = await readFile(this.path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return text.split('\n').filter(line => line.trim()).map(line => JSON.parse(line) as LedgerRecord)
  }

  async get(executionId: string): Promise<LedgerRecord | undefined> {
    const records = await this.readAll()
    return records.findLast(record => record.receipt.executionId === executionId)
  }

  async list(): Promise<LedgerRecord[]> {
    return this.readAll()
  }
}