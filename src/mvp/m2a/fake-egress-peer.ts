/**
 * Deterministic egress peers for probing — the provider-neutral fake for layer 3.
 *
 * None of these needs a network namespace or a real blocked backend. Each peer
 * completes the TCP handshake, so the only thing that can distinguish them is
 * the application-level exchange. `handshake-only` is the E2B behaviour reported
 * in fer-poc#67 and the one a raw-TCP probe misreads as reachability.
 *
 * Every peer listens on loopback and offers `resolve()`/`socket()` for the probe's
 * two injectable steps, so a test wires a peer in without DNS or a network
 * namespace. {@link FAKE_EGRESS_HOST} is the name a test can give a peer when it
 * wants the probe to resolve a name before it connects; `.test` is reserved for
 * tests, so it stays unresolvable on the host.
 */
import { connect as netConnect, createServer, type Server, type Socket } from 'node:net'
import type { EgressProbeTarget, ProbeableSocket } from './egress-probe.ts'


export const FAKE_EGRESS_HOST = 'fer-egress-peer.test'

export const FAKE_EGRESS_PEER_KINDS = ['handshake-only', 'replies', 'refuses', 'unresolvable'] as const
export type FakeEgressPeerKind = typeof FAKE_EGRESS_PEER_KINDS[number]

export interface FakeEgressPeerOptions {
  kind: FakeEgressPeerKind
  /**
   * The address the peer offers. A literal loopback address (the default) is reached
   * through `socket()` alone; a name (see {@link FAKE_EGRESS_HOST}) makes the probe
   * resolve first, so the test can observe that step. The `unresolvable` peer uses
   * its default `.invalid` name.
   */
  address?: string
}

export interface FakeEgressPeer {
  name: string
  kind: FakeEgressPeerKind
  target: EgressProbeTarget
  /** The name resolves; a test injects this into `probeTarget`/`probeEgress`. */
  resolve(host: string): Promise<string>
  /** The socket the probe opens once `resolve()` returned this peer's address. */
  socket(port: number, host: string): ProbeableSocket
  /** Connections the peer accepted. */
  readonly connections: number
  /** Requests the peer's probe socket received after the handshake. */
  readonly requests: Uint8Array[]
  close(): Promise<void>
}

/**
 * Wrap a real loopback connection as a probe socket.
 *
 * The wrapper is what makes a silent peer deterministic: the real handshake
 * decides when a request can be sent, but a silent peer has nothing to emit, so
 * the caller's budget alone ends the wait. `data`, `error` and `close` are
 * forwarded with `on`, because the wrapper's own listener is attached before
 * the probe's and a one-shot `once` registered later could miss the event.
 */
function wrap(socket: Socket, peer: { kind: FakeEgressPeerKind; requests: Uint8Array[] }): ProbeableSocket {
  // A `refuses` peer answers the request with a refusal. The probe subscribes in one
  // fixed order (`data` hooks, then `connect`, then `error`, then `close`), so a refusal
  // is delivered as a socket error once `error` is subscribed; a refusal the transport
  // reports only as a close is delivered on `close`.
  const refusal = { code: 'ECONNREFUSED', message: 'connection refused by the peer' }
  let onError: ((error: { code?: string; message?: string }) => void) | undefined
  socket.on('close', () => {
    if (peer.kind !== 'refuses') return
    onError?.(refusal)
  })
  // `once` is typed on the probe's interface, so each branch narrows its own listener.
  const wrapOnce = (event: 'connect' | 'data' | 'error' | 'close', listener: (...args: any[]) => void): void => {
    if (event === 'data') {
      socket.on('data', (chunk: Uint8Array) => {
        if (peer.kind !== 'refuses') (listener as (chunk: Uint8Array) => void)(chunk)
      })
    } else if (event === 'error') {
      const onSocketError = (error: { code?: string; message?: string }): void =>
        (listener as (error: { code?: string; message?: string }) => void)(error)
      onError = onSocketError
      if (socket.destroyed && peer.kind === 'refuses') onSocketError(refusal)
      socket.on('error', (error: NodeJS.ErrnoException) => onSocketError({ code: error.code, message: error.message }))
    } else if (event === 'close') {
      socket.once('close', () => (listener as () => void)())
    } else {
      socket.once('connect', () => (listener as () => void)())
    }
  }
  return {
    once(event, listener) {
      wrapOnce(event, listener)
      return this
    },
    write(data) {
      peer.requests.push(data)
      if (peer.kind === 'refuses') {
        // Answered by a refusal: closing alone would look like a silent close.
        socket.destroy()
        return true
      }
      socket.write(data)
      return true
    },
    destroy: () => socket.destroy(),
  }
}

/** Start a loopback peer. The OS chooses the port; the address is the peer's `target.address`. */
export async function startFakeEgressPeer(options: FakeEgressPeerOptions): Promise<FakeEgressPeer> {
  const requests: Uint8Array[] = []
  let connections = 0
  const sockets = new Set<Socket>()
  let server: Server | undefined
  let target: EgressProbeTarget
  const listeningAddress = '127.0.0.1'

  if (options.kind === 'unresolvable') {
    target = { address: options.address ?? 'fer-egress-probe.unresolvable.invalid', port: 80 }
  } else {
    server = createServer((socket) => {
      connections += 1
      sockets.add(socket)
      socket.on('error', () => sockets.delete(socket))
      socket.on('close', () => sockets.delete(socket))
      // The handshake is complete here. What follows decides the classification.
      if (options.kind === 'replies') {
        socket.once('data', () => socket.write('fer-egress-probe-pong'))
      } else if (options.kind === 'refuses') {
        // The connection is answered by an immediate refusal, not left silent.
        socket.once('data', () => socket.destroy(Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' })))
      }
      // `handshake-only`: keep the socket open and never answer.
    })
    await new Promise<void>((resolve, reject) => {
      server!.once('error', reject)
      server!.listen(0, '127.0.0.1', () => resolve())
    })
    const address = server.address()
    if (typeof address === 'string' || address === null) throw new Error('fake peer has no address')
    // A literal (the default) needs no resolution; a name makes the probe resolve first.
    target = { address: options.address ?? listeningAddress, port: address.port }
  }

  return {
    name: `fake-egress-peer:${options.kind}`,
    kind: options.kind,
    target,
    get connections() { return connections },
    get requests() { return requests },
    async resolve(host: string): Promise<string> {
      if (host !== target.address) throw new Error(`unexpected probe host ${host}`)
      if (options.kind === 'unresolvable') throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' })
      return listeningAddress
    },
    socket(port: number, host: string): ProbeableSocket {
      if (options.kind === 'unresolvable') throw new Error('the unresolvable peer is never connected to')
      if (port !== target.port) throw new Error(`unexpected probe port ${port} (peer listens on ${target.port})`)
      if (host !== listeningAddress) throw new Error(`unexpected resolved address ${host}`)
      return wrap(netConnect({ port, host: '127.0.0.1' }), { kind: options.kind, requests })
    },
    async close() {
      for (const socket of sockets) socket.destroy()
      sockets.clear()
      if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
    },
  }
}
