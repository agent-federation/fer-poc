/**
 * Deterministic offline fixtures for the E1a wire-ingress tests.
 *
 * The digests are the ones used by the pinned contract's §5.1 examples. The
 * requests are IMPLEMENTATION-GENERATED wire fixtures: §5.1 shows canonical
 * intents (which carry null/empty normalized members), not wire requests, so
 * null-valued optional members are removed here. They are not normative
 * vectors.
 */
export const DIGEST_A = 'sha256:5891b5b522d5df086d0ff0b110fbd9d21bb4fc7163af34d08286a2e846f6be03'
export const DIGEST_B = 'sha256:2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae'

/**
 * Absolute fixture root. It is deliberately not a world-writable directory:
 * these are path strings for validation only and nothing is ever written.
 */
export const FIXTURE_ROOT = '/srv/fer'

const UTF8_ENCODER = new TextEncoder()

export function encodeText(text: string): Uint8Array {
  return UTF8_ENCODER.encode(text)
}

export function encodeJson(value: unknown): Uint8Array {
  return encodeText(JSON.stringify(value))
}

export function minimalRequest(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    executionId: 'exec-e1a',
    taskId: 'task-e1a',
    policyVersion: 'fer-poc-0',
    inputs: [
      { id: 'input:a', path: `${FIXTURE_ROOT}/input.txt`, digest: DIGEST_A, bytes: 6, mediaType: 'text/plain' },
    ],
    command: `cat ${FIXTURE_ROOT}/input.txt`,
    limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65_536 },
    egress: { mode: 'deny_all' },
  }
}

export function fullRequest(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    executionId: 'exec-a',
    taskId: 'task-a',
    policyVersion: 'fer-poc-0',
    inputs: [
      { id: 'input:a', path: `${FIXTURE_ROOT}/input.txt`, digest: DIGEST_A, bytes: 6, mediaType: 'text/plain' },
      { id: 'input:b', path: `${FIXTURE_ROOT}/other.txt`, digest: DIGEST_B, bytes: 3, mediaType: 'text/plain' },
    ],
    command: `cat ${FIXTURE_ROOT}/input.txt`,
    cwd: FIXTURE_ROOT,
    environment: [
      { name: 'MODE', source: 'literal', value: 'test' },
      { name: 'TOKEN', source: 'secret_ref', ref: 'secret://task/token/v3' },
      { name: 'DEFAULT_IMAGE', source: 'adapter_default', key: 'image' },
    ],
    image: 'e2b/2x4',
    limits: {
      ttlSeconds: 300,
      commandTimeoutSeconds: 60,
      maxOutputBytes: 65_536,
      maxStdoutBytes: 65_536,
      maxStderrBytes: 65_536,
    },
    egress: { mode: 'allowlist', destinations: ['a.example', 'b.example'] },
    placement: { slug: 'e2b/2x4', providers: ['e2b', 'sandcovery'], configurationDigest: DIGEST_A },
    expectedOutput: { paths: [`${FIXTURE_ROOT}/log.txt`, `${FIXTURE_ROOT}/out.txt`], schema: DIGEST_B },
  }
}

/**
 * §5.1 Vector B adapted to the wire: canonical null members are omitted and
 * the two log budgets are omitted to exercise the §5.1 default rule.
 */
export function vectorBWireRequest(): Record<string, unknown> {
  return {
    contractVersion: '0.2',
    executionId: 'exec-b',
    taskId: 'task-b',
    policyVersion: 'fer-poc-0',
    inputs: [
      { id: 'input:a', path: `${FIXTURE_ROOT}/a.txt`, digest: DIGEST_A, bytes: 6, mediaType: 'text/plain' },
    ],
    command: 'true',
    environment: [],
    limits: { ttlSeconds: 60, commandTimeoutSeconds: 1, maxOutputBytes: 1024 },
    egress: { mode: 'deny_all' },
    placement: { providers: [] },
    expectedOutput: { paths: [] },
  }
}

/** Deep clone via JSON so each test can mutate independently. */
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
