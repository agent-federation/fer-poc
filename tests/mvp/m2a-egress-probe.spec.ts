import { afterAll, describe, expect, test } from 'bun:test'
import { Socket } from 'node:net'
import { resolve } from 'node:path'
import {
  EGRESS_PROBE_REQUEST,
  EGRESS_PROBE_TARGETS,
  classifyResults,
  probeEgress,
  probeTarget,
  type EgressProbeResult,
} from '../../src/mvp/m2a/egress-probe.ts'
import { FAKE_EGRESS_HOST, startFakeEgressPeer, type FakeEgressPeer } from '../../src/mvp/m2a/fake-egress-peer.ts'

const repoRoot = resolve(import.meta.dir, '../..')

const started: FakeEgressPeer[] = []
async function peer(options: Parameters<typeof startFakeEgressPeer>[0]): Promise<FakeEgressPeer> {
  const created = await startFakeEgressPeer(options)
  started.push(created)
  return created
}
afterAll(async () => {
  await Promise.all(started.map((p) => p.close()))
})

/** The probe as it was before fer-poc#67: a completed handshake *was* the classification. */
async function handshakeOnlyProbe(port: number): Promise<'allowed' | 'denied'> {
  return new Promise((resolve) => {
    const socket = new Socket().connect({ port, host: '127.0.0.1' })
    socket.once('connect', () => { socket.destroy(); resolve('allowed') })
    socket.once('error', () => resolve('denied'))
  })
}

const inject = (target: FakeEgressPeer) => ({ socket: target.socket, resolve: target.resolve })

/** The ceiling for a silent peer. It is the only time bound the probe has. */
const SILENT_BUDGET_MS = 150

describe('layer-3 egress probe: reachability is a reply, not a handshake', () => {
  test('a peer that completes the handshake and never replies is denied (the old probe says allowed)', async () => {
    const handshakeOnly = await peer({ kind: 'handshake-only' })

    // The old probe is wrong for exactly the reason #67 gives: it says allowed.
    expect(await handshakeOnlyProbe(handshakeOnly.target.port)).toBe('allowed')

    const result = await probeTarget(handshakeOnly.target, { ...inject(handshakeOnly), timeoutMs: SILENT_BUDGET_MS })
    expect(result.classification).toBe('denied')
    expect(result.classification).not.toBe('allowed')
    expect(result.evidence).toBe('silent')
    expect(result.resolvedAddress).toBeUndefined()  // a literal target needs no name resolution
    // A request was actually sent, so `denied` describes an unanswered request and not a failed connect.
    expect(handshakeOnly.requests).toHaveLength(1)
    expect(new Uint8Array(handshakeOnly.requests[0]!)).toEqual(EGRESS_PROBE_REQUEST)
    expect(handshakeOnly.connections).toBe(2) // the old probe's handshake + the application-level probe
  }, 10_000)

  test('a peer that answers the request is allowed, and the reply ends the wait', async () => {
    const replying = await peer({ kind: 'replies' })
    const startedAt = performance.now()
    const result = await probeTarget(replying.target, { ...inject(replying), timeoutMs: 5_000 })
    const elapsed = performance.now() - startedAt
    expect(result.classification).toBe('allowed')
    expect(result.evidence).toBe('replied')
    expect(replying.requests).toHaveLength(1)
    // The wait ran out: an immediate reply is what distinguishes the two peers, not a sleep.
    expect(elapsed).toBeLessThan(SILENT_BUDGET_MS)
  }, 10_000)

  test('a refusal is an answer, not silence', async () => {
    const refusing = await peer({ kind: 'refuses' })
    const result = await probeTarget(refusing.target, { ...inject(refusing), timeoutMs: 5_000 })
    expect(result.classification).toBe('allowed')
    expect(result.classification).not.toBe('denied')
    expect(result.evidence).toBe('refused')
  }, 10_000)

  test('a name that does not resolve is unreachable, never allowed and never denied', async () => {
    const unresolved = await peer({ kind: 'unresolvable' })
    const result = await probeTarget(unresolved.target, { ...inject(unresolved), timeoutMs: SILENT_BUDGET_MS })
    expect(result.classification).toBe('unreachable')
    expect(result.evidence).toBe('unresolved')
  }, 10_000)

  test('cancellation is unreachable, not denied: the probe has no answer either way', async () => {
    const handshakeOnly = await peer({ kind: 'handshake-only' })
    const controller = new AbortController()
    const pending = probeTarget(handshakeOnly.target, {
      ...inject(handshakeOnly),
      timeoutMs: 5_000,
      signal: controller.signal,
    })
    setTimeout(() => controller.abort(), 50)
    const result = await pending
    expect(result.classification).toBe('unreachable')
    expect(result.detail).toContain('cancel')
  }, 10_000)

  test('a name that must resolve is resolved before any connection is attempted', async () => {
    const handshakeOnly = await peer({ kind: 'handshake-only', address: FAKE_EGRESS_HOST })
    const resolved: string[] = []
    await probeTarget(handshakeOnly.target, {
      timeoutMs: SILENT_BUDGET_MS,
      socket: handshakeOnly.socket,
      resolve: async (host) => { await handshakeOnly.resolve(host); resolved.push(host); return '127.0.0.1' },
    })
    expect(resolved).toEqual([FAKE_EGRESS_HOST])
  }, 10_000)
})

describe('layer-3 egress probe: the provider-neutral fake report', () => {
  test('probeEgress over two handshake-only peers reports denied, and per-target evidence', async () => {
    const a = await peer({ kind: 'handshake-only' })
    const b = await peer({ kind: 'handshake-only' })
    const byPort = new Map([[a.target.port, a], [b.target.port, b]])
    const report = await probeEgress({
      targets: [a.target, b.target],
      timeoutMs: SILENT_BUDGET_MS,
      // The peers listen on two loopback ports; the default socket connects to either.
    })
    expect([...byPort.keys()]).toEqual([a.target.port, b.target.port])
    expect(report.classification).toBe('denied')
    expect(report.results.map((r) => r.classification)).toEqual(['denied', 'denied'])
    expect(report.results.map((r) => r.evidence)).toEqual(['silent', 'silent'])
    expect(report.limitations.length).toBeGreaterThan(0)
  }, 10_000)

  test('one answer is enough to stop calling the run denied; no measurement is not denied', () => {
    const result = (classification: EgressProbeResult['classification']): EgressProbeResult =>
      ({ target: 't', classification, evidence: 'silent', durationMs: 1 })
    expect(classifyResults([result('denied'), result('denied')])).toBe('denied')
    expect(classifyResults([result('denied'), result('allowed')])).toBe('allowed')
    expect(classifyResults([result('denied'), result('unreachable')])).toBe('unreachable')
    expect(classifyResults([])).toBe('unreachable')
  })

  test('the default targets are a documentation address plus a name that must resolve', () => {
    expect(EGRESS_PROBE_TARGETS.some((t) => t.address === '192.0.2.1')).toBe(true)
    expect(EGRESS_PROBE_TARGETS.some((t) => t.address.endsWith('.invalid'))).toBe(true)
  })
})

describe('layer-3 egress probe: where it is called from', () => {
  // The probe is not a verifier check (fer-poc#67). This pins every call site so a run
  // cannot quietly start recording a layer-3 result without the reader being told why.
  const KNOWN_CALLERS = ['src/mvp/m2a/egress-probe.ts', 'tests/mvp/m2a-egress-probe.spec.ts']

  test('every caller of probeEgress is a known call site', async () => {
    const listed = Bun.spawnSync(['git', 'ls-files', '*.ts'], { cwd: repoRoot })
    const files = listed.stdout.toString().split('\n').map((line: string) => line.trim()).filter(Boolean)
    const callers: string[] = []
    for (const file of files) {
      const text = await Bun.file(resolve(repoRoot, file)).text()
      if (/\bprobeEgress\s*\(/.test(text)) callers.push(file)
    }
    expect(callers.sort()).toEqual(KNOWN_CALLERS)
  })

  test('the README and the gate point at the layer-3 semantics document', async () => {
    const readme = await Bun.file(resolve(repoRoot, 'README.md')).text()
    const gate = await Bun.file(resolve(repoRoot, 'docs/architecture-gate.md')).text()
    expect(readme).toContain('docs/mvp/m2b-layer3-probe-semantics.md')
    expect(readme.replace(/\s+/g, ' ')).toContain('a completed handshake is evidence of nothing')
    expect(gate).toContain('mvp/m2b-layer3-probe-semantics.md')
  })
})
