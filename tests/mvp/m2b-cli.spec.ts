import { describe, expect, test } from 'bun:test'
import { Readable } from 'node:stream'
import { main } from '../../src/mvp/m2b/cli.ts'
import { M2A_EXIT_CODES } from '../../src/mvp/m2a/transport.ts'

const liveEnv = (): Record<string, string | undefined> => ({
  FER_MVP_PROVIDER: 'sandcovery',
  FER_MVP_LIVE: '1',
  FER_MVP_SANDCOVERY_SLUG: 'e2b/2x4',
  FER_MVP_SANDCOVERY_KEY_FILE: '/run/secrets/sandcovery.key',
  FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD: '27600',
  FER_MVP_LIFECYCLE: '/tmp/fer-m2b-cli-test/lifecycle.json',
})

const frame = (text: string): AsyncIterable<Uint8Array> => Readable.from([new TextEncoder().encode(text)])

const countedFrame = (text: string): { stream: AsyncIterable<Uint8Array>; reads: () => number } => {
  let reads = 0
  return {
    reads: () => reads,
    stream: {
      async *[Symbol.asyncIterator]() {
        reads += 1
        yield new TextEncoder().encode(text)
      },
    },
  }
}

describe('M2b live CLI', () => {
  test('a missing live configuration fails closed before reading a frame', async () => {
    const input = countedFrame('{}\n')
    const exit = await main(input.stream, {})
    expect(exit).toBe(M2A_EXIT_CODES.FATAL)
    expect(input.reads()).toBe(0)
  })

  test('an unknown provider fails closed', async () => {
    const input = countedFrame('{}\n')
    const exit = await main(input.stream, { ...liveEnv(), FER_MVP_PROVIDER: 'fake' })
    expect(exit).toBe(M2A_EXIT_CODES.FATAL)
    expect(input.reads()).toBe(0)
  })

  test('the live CLI accepts a valid configuration and reports a malformed frame as protocol error', async () => {
    const exit = await main(frame('not-json\n'), liveEnv())
    expect(exit).toBe(M2A_EXIT_CODES.PROTOCOL)
  })
})
