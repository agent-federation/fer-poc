import { afterEach, describe, expect, test } from 'bun:test'
import { JsonLifecycleStore } from '../../src/lifecycle.ts'
import { BoundedStderr, encodeResponseFrame, readExecuteFrame } from '../../src/mvp/m2a/transport.ts'
import { buildMvpError } from '../../src/mvp/m2a/errors.ts'
import { FakeExecutionProvider } from '../../src/mvp/m2a/fake-provider.ts'
import { runM2a } from '../../src/mvp/m2a/runner.ts'
import { MvpValidationError } from '../../src/mvp/errors.ts'
import { ConfiguredProviderRegistry } from '../../src/mvp/termination.ts'
import { MVP_INPUT_LIMITS } from '../../src/mvp/version.ts'
import { cleanupTempDirs, executeLine, fixedClock, frameOf, tempLifecyclePath } from './m2a-fixtures.ts'

async function* streamOf(chunks: Uint8Array[]): AsyncGenerator<Uint8Array> {
  for (const chunk of chunks) yield chunk
}

const errorCode = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(MvpValidationError)
    return (error as MvpValidationError).code
  }
  throw new Error('Expected a rejection')
}

async function runLine(line: string) {
  const provider = new FakeExecutionProvider()
  const lifecycle = new JsonLifecycleStore(await tempLifecyclePath())
  const outcome = await runM2a({
    frame: frameOf(line),
    registry: new ConfiguredProviderRegistry([provider]),
    adapterId: 'fake',
    lifecycle,
    clock: fixedClock(),
  })
  return { outcome, provider }
}

afterEach(cleanupTempDirs)

describe('bounded NDJSON input', () => {
  test('accepts exactly the frozen request-line cap plus its LF', async () => {
    const line = new Uint8Array(MVP_INPUT_LIMITS.maxRequestLineBytes).fill(0x20)
    const withLf = new Uint8Array(line.length + 1)
    withLf.set(line)
    withLf[line.length] = 0x0a
    const frame = await readExecuteFrame(streamOf([withLf]))
    expect(frame.length).toBe(withLf.length)
    expect(frame[frame.length - 1]).toBe(0x0a)
  })

  test('rejects an oversize input before parsing, across chunk boundaries', async () => {
    const oversize = new Uint8Array(MVP_INPUT_LIMITS.maxRequestLineBytes + 2)
    expect(await errorCode(readExecuteFrame(streamOf([
      oversize.subarray(0, 1000),
      oversize.subarray(1000),
    ])))).toBe('protocol_error')
  })

  test('reassembles chunked input without changing bytes', async () => {
    const text = executeLine()
    const bytes = frameOf(text)
    const frame = await readExecuteFrame(streamOf([
      bytes.subarray(0, 7),
      bytes.subarray(7, 40),
      bytes.subarray(40),
    ]))
    expect(new TextDecoder().decode(frame)).toBe(text)
  })
})

describe('bounded stderr', () => {
  test('caps diagnostics and writes the truncation marker exactly once', () => {
    const chunks: string[] = []
    const stderr = new BoundedStderr(text => chunks.push(text), 32)
    stderr.write('a'.repeat(20))
    stderr.write('b'.repeat(20))
    stderr.write('c'.repeat(100))
    const output = chunks.join('')
    expect(stderr.bytesWritten).toBe(32)
    expect(stderr.truncated).toBe(true)
    expect(output).toContain('[stderr truncated at 32 bytes]')
    expect(output.split('[stderr truncated').length - 1).toBe(1)
    expect(Buffer.byteLength(output)).toBeLessThanOrEqual(32 + Buffer.byteLength('\n[stderr truncated at 32 bytes]\n'))
  })
})

describe('response frame encoding', () => {
  test('returns undefined instead of slicing an oversize frame', () => {
    const response = buildMvpError({ code: 'protocol_error', message: 'x'.repeat(500) })
    expect(encodeResponseFrame(response, 50)).toBeUndefined()
    expect(encodeResponseFrame(response, 10_000)).toBeDefined()
  })
})

describe('one terminal frame per process', () => {
  test('a valid request with a terminating LF emits exactly one frame', async () => {
    const { outcome } = await runLine(`${executeLine()}\n`)
    expect(outcome.exitCode).toBe(0)
    const text = new TextDecoder().decode(outcome.frame)
    expect(text.split('\n').filter(Boolean)).toHaveLength(1)
    expect(JSON.parse(text).kind).toBe('result')
  })

  test('an empty input is a protocol error', async () => {
    const { outcome, provider } = await runLine('')
    expect(outcome.exitCode).toBe(2)
    expect(outcome.response?.kind).toBe('error')
    expect((outcome.response as { code: string }).code).toBe('protocol_error')
    expect(provider.calls.create).toBe(0)
  })

  test('a truncated JSON frame is a protocol error, never partial JSON', async () => {
    const { outcome, provider } = await runLine(executeLine().slice(0, 60))
    expect(outcome.exitCode).toBe(2)
    expect((outcome.response as { code: string }).code).toBe('protocol_error')
    expect(provider.calls.create).toBe(0)
  })

  test('two execute lines in one process are rejected', async () => {
    const { outcome, provider } = await runLine(`${executeLine()}\n${executeLine({ executionId: 'exec-2' })}\n`)
    expect(outcome.exitCode).toBe(2)
    expect((outcome.response as { code: string }).code).toBe('protocol_error')
    expect(provider.calls.create).toBe(0)
  })
})
