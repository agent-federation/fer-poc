/** Shared M2a fixtures. Not a test file: bun test does not pick it up. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { RunnerClock } from '../../src/mvp/m2a/clock.ts'
import { utf8 } from '../../src/mvp/digest.ts'
import type { MvpRequest } from '../../src/mvp/request.ts'
import { MVP_PROFILE, MVP_VERSION } from '../../src/mvp/version.ts'
import { sha256 } from '../fixtures.ts'

export const FIXED_NOW = '2026-01-01T00:00:00.000Z'
export const INPUT_TEXT = 'hello\n'
export const INPUT_BASE64 = Buffer.from(INPUT_TEXT).toString('base64')
export const INPUT_DIGEST = sha256(INPUT_TEXT)
export const INPUT_PATH = '/sandbox/fer/input.txt'
export const OUTPUT_PATH = '/sandbox/fer/out.txt'

export interface MvpRequestOverrides {
  executionId?: string
  provider?: string
  inputData?: MvpRequest['inputData']
  inputs?: MvpRequest['request']['inputs']
  maxOutputBytes?: number
  commandTimeoutSeconds?: number
  command?: string
  expectedOutputPaths?: string[]
}

/** A complete, valid `fer.mvp/0` request for the fake provider. */
export function mvpRequest(overrides: MvpRequestOverrides = {}): MvpRequest {
  return {
    mvpVersion: MVP_VERSION,
    kind: 'execute',
    request: {
      ferVersion: '0.1',
      executionId: overrides.executionId ?? 'exec-m2a-1',
      taskId: 'task-m2a-1',
      policyVersion: 'fer-mvp-0',
      inputs: overrides.inputs ?? [{
        id: 'input:hello',
        path: INPUT_PATH,
        digest: INPUT_DIGEST,
        bytes: INPUT_TEXT.length,
        mediaType: 'text/plain',
      }],
      command: overrides.command ?? `cat ${INPUT_PATH}`,
      cwd: '/sandbox/fer',
      limits: {
        ttlSeconds: 300,
        commandTimeoutSeconds: overrides.commandTimeoutSeconds ?? 60,
        maxOutputBytes: overrides.maxOutputBytes ?? 65536,
      },
      egress: { mode: 'deny_all' },
      placement: { slug: 'fake/2x4' },
      expectedOutput: { paths: overrides.expectedOutputPaths ?? [OUTPUT_PATH] },
    },
    experiment: { profile: MVP_PROFILE, provider: overrides.provider ?? 'fake' },
    inputData: overrides.inputData ?? [{ id: 'input:hello', encoding: 'base64', data: INPUT_BASE64 }],
  }
}

/** The exact NDJSON line (no terminating LF). */
export const executeLine = (overrides: MvpRequestOverrides = {}): string => JSON.stringify(mvpRequest(overrides))

export const frameOf = (text: string): Uint8Array => utf8(text)

/** Deterministic clock: fixed wall time, strictly increasing monotonic time. */
export function fixedClock(startMs = 0, stepMs = 1): RunnerClock {
  let value = startMs
  return {
    now: () => new Date(FIXED_NOW),
    monotonicMs: () => {
      const current = value
      value += stepMs
      return current
    },
  }
}

const createdDirs: string[] = []

/** Unique lifecycle path per test; `cleanupTempDirs` removes the directories. */
export async function tempLifecyclePath(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'fer-m2a-'))
  createdDirs.push(dir)
  return join(dir, 'lifecycle.json')
}

export async function cleanupTempDirs(): Promise<void> {
  await Promise.all(createdDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })))
}
