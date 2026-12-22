import { afterEach, describe, expect, test } from 'bun:test'
import { resolve } from 'node:path'
import { MVP_INPUT_LIMITS } from '../../src/mvp/version.ts'
import { cleanupTempDirs, executeLine, tempLifecyclePath } from './m2a-fixtures.ts'

const repoRoot = resolve(import.meta.dir, '../..')

async function runCli(input: string, lifecyclePath: string) {
  const proc = Bun.spawn([process.execPath, 'run', 'src/mvp/m2a/cli.ts'], {
    cwd: repoRoot,
    env: { ...process.env, FER_MVP_PROVIDER: 'fake', FER_MVP_LIFECYCLE: lifecyclePath },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  proc.stdin.write(input)
  proc.stdin.end()
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, exitCode }
}

afterEach(cleanupTempDirs)

describe('M2a CLI process', () => {
  test('writes one result frame to stdout and persists confirmed lifecycle', async () => {
    const lifecyclePath = await tempLifecyclePath()
    const { stdout, stderr, exitCode } = await runCli(`${executeLine()}\n`, lifecyclePath)
    expect(exitCode).toBe(0)
    expect(stderr).toBe('')
    const lines = stdout.split('\n').filter(Boolean)
    expect(lines).toHaveLength(1)
    const response = JSON.parse(lines[0]!)
    expect(response.kind).toBe('result')
    expect(response.receipt.termination.cleanup).toBe('confirmed')

    const persisted = JSON.parse(await Bun.file(lifecyclePath).text())
    expect(persisted.records).toHaveLength(1)
    expect(persisted.records[0]).toMatchObject({ phase: 'completed', cleanup: 'cleanup_confirmed' })
  })

  test('a protocol error frame exits 2 and persists nothing', async () => {
    const lifecyclePath = await tempLifecyclePath()
    const { stdout, exitCode } = await runCli('{not json\n', lifecyclePath)
    expect(exitCode).toBe(2)
    const response = JSON.parse(stdout.trim())
    expect(response).toMatchObject({ kind: 'error', code: 'protocol_error' })
    expect(await Bun.file(lifecyclePath).exists()).toBe(false)
  })

  test('an oversize input frame is rejected without hanging or parsing', async () => {
    const lifecyclePath = await tempLifecyclePath()
    const { stdout, exitCode } = await runCli('x'.repeat(MVP_INPUT_LIMITS.maxRequestLineBytes + 2), lifecyclePath)
    expect(exitCode).toBe(2)
    const response = JSON.parse(stdout.trim())
    expect(response).toMatchObject({ kind: 'error', code: 'protocol_error' })
    expect(await Bun.file(lifecyclePath).exists()).toBe(false)
  })
})
