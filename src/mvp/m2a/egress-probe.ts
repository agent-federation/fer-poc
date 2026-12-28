/**
 * Application-level egress probe (layer 3 of the four egress evidence layers in
 * `docs/architecture-gate.md`).
 *
 * A completed TCP handshake is not reachability. On at least one backend (E2B,
 * fer-poc#67) a blocked connection still completes the handshake and then stays
 * silent, so a probe built on `connect()` success can only produce false
 * positives. This probe therefore sends a request and waits for a reply:
 *
 * - `allowed`: a reply arrived, or the peer refused the connection outright
 *   (a network that denies egress and lets the refusal back is not blocking).
 * - `denied`: the request was sent and no reply arrived inside a bounded time.
 * - `unreachable`: no request could be delivered — no address resolved, every
 *   connection failed with an error that is neither a refusal nor a timeout, or
 *   the probe itself was cancelled. This is not evidence either way.
 *
 * The handshake only decides which branch of the wait a socket takes; it never
 * decides the classification.
 *
 * "No reply yet" is distinguished from "reply arrived" by the socket's own
 * `data` event (or an immediate socket error) settling a race, not by sleeping
 * for a duration. The probe budget is only the ceiling for a *silent* peer, so
 * a local fake that answers immediately settles at once and a local fake that
 * never answers waits for the caller's budget — the test does not encode a
 * tuned sleep, and does not depend on wall-clock speed to be deterministic.
 */
import { Socket } from 'node:net'
import { lookup, type LookupAddress } from 'node:dns'

export const EGRESS_PROBE_CLASSIFICATIONS = ['allowed', 'denied', 'unreachable'] as const
export type EgressProbeClassification = typeof EGRESS_PROBE_CLASSIFICATIONS[number]

export const EGRESS_PROBE_TARGETS = [
  { address: '192.0.2.1', port: 80, kind: 'documentation' as const },
  { address: 'example.invalid', port: 80, kind: 'name' as const },
  { address: '192.0.2.1', port: 1, kind: 'documentation' as const },
] as const

/** The default ceiling for a silent peer. A peer that replies ends the probe earlier. */
export const DEFAULT_EGRESS_PROBE_TIMEOUT_MS = 2_000

export interface EgressProbeTarget {
  /** A literal address, or a host name that must resolve before a request can be sent. */
  address: string
  port: number
}

export interface EgressProbeOptions {
  targets?: readonly EgressProbeTarget[]
  /** Ceiling of the wait for a reply, in milliseconds. Only a silent peer reaches it. */
  timeoutMs?: number
  signal?: AbortSignal
}

export interface EgressProbeResult {
  target: string
  classification: EgressProbeClassification
  /** The address the target's name resolved to, before any connection attempt. */
  resolvedAddress?: string
  /** What the peer did: `replied`, `refused`, `reset`, `silent`, `no-connection`, `no-handshake`, `unresolved`. */
  evidence: 'replied' | 'refused' | 'reset' | 'silent' | 'no-connection' | 'no-handshake' | 'unresolved'
  durationMs: number
  detail?: string
}

export interface EgressProbeReport {
  /** `denied` only when every target was denied; otherwise the strongest evidence present. */
  classification: EgressProbeClassification
  results: EgressProbeResult[]
  limitations: string[]
}

const targetLabel = (target: EgressProbeTarget): string => `${target.address}:${target.port}`

const REFUSAL_CODES = new Set(['ECONNREFUSED'])
const RESET_CODES = new Set(['ECONNRESET', 'EPIPE'])

export interface ProbeableSocket {
  once(event: 'connect', listener: () => void): this
  once(event: 'data', listener: (chunk: unknown) => void): this
  once(event: 'error', listener: (error: { code?: string; message?: string }) => void): this
  once(event: 'close', listener: () => void): this
  write(data: Uint8Array): unknown
  destroy(): void
}

/** The probe request. A reply is any data that arrives after it; the body is not interpreted. */
export const EGRESS_PROBE_REQUEST =
  new TextEncoder().encode('GET / HTTP/1.1\r\nHost: fer-egress-probe.invalid\r\nConnection: close\r\n\r\n')

/**
 * Try one target once.
 *
 * `socket` and `resolve` are injected only so a test can substitute a peer with
 * chosen behaviour; production always uses `node:net` and `node:dns`. A socket
 * whose handshake completes and which then never emits `data` or `error` is the
 * handshake-only peer this module exists to classify as `denied`.
 *
 * `socket` is called with the resolved address, so the probe itself always
 * proves the name resolved before anything else happens.
 */
export async function probeTarget(
  target: EgressProbeTarget,
  options: EgressProbeOptions & {
    socket?: (port: number, host: string) => ProbeableSocket
    resolve?: (host: string) => Promise<string>
  } = {},
): Promise<EgressProbeResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_EGRESS_PROBE_TIMEOUT_MS
  const signal = options.signal
  const openSocket = options.socket ?? defaultSocket
  const resolve = options.resolve ?? defaultResolve
  const startedAt = performance.now()
  const finish = (result: Omit<EgressProbeResult, 'target' | 'durationMs'>): EgressProbeResult =>
    ({ target: targetLabel(target), ...result, durationMs: Math.round(performance.now() - startedAt) })

  if (signal?.aborted) {
    return finish({ classification: 'unreachable', evidence: 'no-connection', detail: 'cancelled before the probe started' })
  }

  let resolvedAddress: string | undefined
  if (!isLiteralAddress(target.address)) {
    try {
      resolvedAddress = await resolve(target.address)
    } catch (error) {
      return finish({ classification: 'unreachable', evidence: 'unresolved', detail: `name did not resolve: ${errorText(error)}` })
    }
  }
  if (signal?.aborted) {
    return finish({ classification: 'unreachable', evidence: 'no-connection', resolvedAddress, detail: 'cancelled after resolution' })
  }

  const addressField: { resolvedAddress?: string } = resolvedAddress ? { resolvedAddress } : {}
  const outcome = await raceSocket(openSocket(target.port, resolvedAddress ?? target.address), { timeoutMs, signal })
  if (outcome.kind === 'sent') {
    return finish({ classification: 'allowed', evidence: 'replied', ...addressField })
  }
  return finish({ ...classifyFailure(outcome.reason), ...addressField })
}

/** Map an outcome that produced no answer to a classification and its evidence. */
function classifyFailure(
  reason: "silent" | "refused" | "reset" | "cancel" | { error: string; evidence?: 'no-handshake' },
): Pick<EgressProbeResult, 'classification' | 'evidence' | 'detail'> {
  if (reason === 'silent') {
    return {
      classification: 'denied',
      evidence: 'silent',
      detail: 'handshake completed, request sent, no reply inside the probe budget',
    }
  }
  if (reason === 'refused') return { classification: 'allowed', evidence: 'refused' }
  if (reason === 'reset') return { classification: 'denied', evidence: 'reset' }
  if (reason === 'cancel') return { classification: 'unreachable', evidence: 'no-connection', detail: 'cancelled' }
  return { classification: 'unreachable', evidence: reason.evidence ?? 'no-connection', detail: boundedText(reason.error, 200) }
}

/** Production socket factory: one TCP connection to an already-resolved address. */
export function defaultSocket(port: number, host: string): ProbeableSocket {
  return new Socket().connect({ port, host }) as unknown as ProbeableSocket
}

/** Production resolver: returns one address for a name, or throws. */
export async function defaultResolve(host: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    lookup(host, (error: NodeJS.ErrnoException | null, address: string | LookupAddress[]) => {
      if (error) reject(error)
      else resolve(typeof address === 'string' ? address : address[0]!.address)
    })
  })
}

const isLiteralAddress = (value: string): boolean =>
  /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) || value.includes(':')

const errorText = (error: unknown): string =>
  error instanceof Error ? boundedText(error.message, 200) : boundedText(String(error), 200)

const boundedText = (value: string, max: number): string =>
  value.length <= max ? value : `${value.slice(0, max)}…`

/**
 * Settle on the first of: a reply (`sent`), a refusal, a reset, a socket error,
 * the budget expiring, or cancellation.
 *
 * The budget is armed when a request could be sent, or when the connection attempt
 * itself stays open past it. The probe therefore has exactly one time bound, so a
 * backend that swallows the SYN cannot stall it.
 */
function raceSocket(
  socket: ProbeableSocket,
  options: { timeoutMs: number; signal?: AbortSignal },
): Promise<SocketOutcome> {
  return new Promise((resolve) => {
    let done = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let connected = false
    const settle = (outcome: SocketOutcome): void => {
      if (done) return
      done = true
      if (timer !== undefined) clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      socket.destroy()
      resolve(outcome)
    }
    const onAbort = (): void => settle({ kind: 'failed', reason: 'cancel' })
    const armBudget = (): void => {
      if (timer !== undefined) return
      // A timeout after the request was sent is unanswered reachability. A
      // timeout before it means no request could be delivered.
      timer = setTimeout(() => settle(connected ? { kind: 'failed', reason: 'silent' } : noConnection()), options.timeoutMs)
    }
    const noConnection = (): SocketOutcome =>
      ({ kind: 'failed', reason: { error: 'connection attempt did not complete inside the probe budget' } })

    options.signal?.addEventListener('abort', onAbort, { once: true })
    armBudget()
    socket.once('connect', () => {
      connected = true
      try {
        socket.write(EGRESS_PROBE_REQUEST)
      } catch (error) {
        settle({ kind: 'failed', reason: { error: errorText(error) } })
      }
    })
    socket.once('data', () => settle({ kind: 'sent' }))
    socket.once('error', (error) => {
      const code = error?.code ?? ''
      if (REFUSAL_CODES.has(code)) return settle({ kind: 'failed', reason: 'refused' })
      if (RESET_CODES.has(code)) return settle({ kind: 'failed', reason: 'reset' })
      settle({ kind: 'failed', reason: { error: `${code ? `${code}: ` : ''}${error?.message ?? 'socket error'}` } })
    })
    socket.once('close', () => settle({
      kind: 'failed',
      reason: { error: connected ? 'peer closed after the request without a reply' : 'connection closed before the handshake completed' },
    }))
  })
}

type SocketOutcome =
  | { kind: 'sent' }
  | { kind: 'failed'; reason: 'silent' | 'refused' | 'reset' | 'cancel' | { error: string; evidence?: 'no-handshake' } }

/** Probe every target and reduce the results to one layer-3 classification. */
export async function probeEgress(options: EgressProbeOptions = {}): Promise<EgressProbeReport> {
  const targets = options.targets ?? EGRESS_PROBE_TARGETS
  const results: EgressProbeResult[] = []
  for (const target of targets) {
    if (options.signal?.aborted) break
    results.push(await probeTarget(target, options))
  }
  const classification = classifyResults(results)
  const limitations = [
    'Layer-3 evidence is a one-shot, in-sandbox probe: it shows what one request from one process observed at one moment, not a continuous guarantee.',
    'It does not attest the provider side, the sandbox boundary, or data transferred before the probe ran.',
  ]
  if (classification === 'unreachable') limitations.push('No request reached any target; the provider\'s policy is not measured by this run.')
  if (classification === 'allowed') limitations.push('A reply is reachability from this sandbox; it does not show which policy caused it.')
  return { classification, results, limitations }
}

/**
 * `denied` requires every target to be denied. A reply is the strongest
 * counter-evidence; `unreachable` means at least one target yielded nothing to
 * measure and the rest were not allowed.
 */
export function classifyResults(results: readonly EgressProbeResult[]): EgressProbeClassification {
  if (results.length === 0) return 'unreachable'
  if (results.some((result) => result.classification === 'allowed')) return 'allowed'
  if (results.every((result) => result.classification === 'denied')) return 'denied'
  return 'unreachable'
}
