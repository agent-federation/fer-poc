import { describe, expect, test } from 'bun:test'
import { MvpValidationError } from '../../src/mvp/errors.ts'
import {
  classifyTermination,
  ConfiguredProviderRegistry,
  ProviderCapabilitiesSchema,
  TerminationResultSchema,
  terminationToAdapterStatus,
  terminationToLifecycle,
  validateProviderCapabilities,
  type ExecutionProvider,
  type ProviderCapabilities,
} from '../../src/mvp/termination.ts'

function provider(
  capabilities: Partial<ProviderCapabilities> = {},
  members: { recoverByKey?: boolean; recoverById?: boolean } = {},
): ExecutionProvider {
  const caps: ProviderCapabilities = {
    id: 'fake', termination: 'provider-status', cost: 'unavailable', recoverBy: 'unsupported', ...capabilities,
  }
  const value: ExecutionProvider = {
    name: caps.id,
    capabilities: caps,
    async create() { throw new Error('not used in M1') },
    async inspect() { throw new Error('not used in M1') },
    async exec() { throw new Error('not used in M1') },
    async collect() { throw new Error('not used in M1') },
    async terminate() {
      return { cleanup: 'confirmed', basis: 'provider-destroyed', providerState: { state: 'completed' } }
    },
  }
  if (members.recoverByKey) value.recoverByKey = async () => undefined
  if (members.recoverById) value.recoverById = async () => undefined
  return value
}

const expectCapabilityError = (fn: () => unknown): void => {
  try {
    fn()
  } catch (error) {
    expect(error).toBeInstanceOf(MvpValidationError)
    expect((error as MvpValidationError).code).toBe('provider_capability_invalid')
    return
  }
  throw new Error('Expected provider_capability_invalid')
}

const completedState = { state: 'completed' as const, endedAt: '2026-12-22T00:00:00.000Z' }

describe('termination classification', () => {
  test('provider-reported destruction is the only confirmed outcome', () => {
    const result = classifyTermination({ outcome: 'provider-destroyed', providerState: completedState })
    expect(result).toEqual({ cleanup: 'confirmed', basis: 'provider-destroyed', providerState: completedState })
    expect(TerminationResultSchema.safeParse(result).success).toBe(true)
  })

  test('404 is unknown/ambiguous-404, never confirmed', () => {
    const result = classifyTermination({ outcome: 'http-404' })
    expect(result.cleanup).toBe('unknown')
    if (result.cleanup !== 'unknown') throw new Error('unreachable')
    expect(result.basis).toBe('ambiguous-404')
    expect(result.detail).toContain('ambiguous')
    expect(() => terminationToAdapterStatus(result)).toThrow(/no lossless v0.1 AdapterStatus/)
    expect(terminationToLifecycle(result)).toMatchObject({ cleanup: 'cleanup_unknown', phase: 'cleanup_unknown' })
  })

  test('transport loss and inconclusive 5xx responses are unknown/no-response', () => {
    for (const observation of [
      { outcome: 'no-response', detail: 'connection reset' },
      { outcome: 'inconclusive-response', detail: 'HTTP 503' },
    ] as const) {
      const result = classifyTermination(observation)
      expect(result).toEqual({ cleanup: 'unknown', basis: 'no-response', detail: observation.detail })
    }
  })

  test('definitive refusals and confirmed operation failures are failed', () => {
    expect(classifyTermination({ outcome: 'provider-refused', detail: 'delete is not permitted' }))
      .toEqual({ cleanup: 'failed', basis: 'provider-refused', detail: 'delete is not permitted' })
    expect(classifyTermination({ outcome: 'operation-failed', detail: 'delete returned a provider error' }))
      .toEqual({ cleanup: 'failed', basis: 'operation-failed', detail: 'delete returned a provider error' })
  })

  test('a confirmed result requires a completed provider state', () => {
    const contradictory = { cleanup: 'confirmed', basis: 'provider-destroyed', providerState: { state: 'failed' } }
    expect(TerminationResultSchema.safeParse(contradictory).success).toBe(false)
  })
})

describe('termination lifecycle translation', () => {
  test('keeps unknown and failed distinct', () => {
    const confirmed = classifyTermination({ outcome: 'provider-destroyed', providerState: completedState })
    expect(terminationToLifecycle(confirmed)).toEqual({ cleanup: 'cleanup_confirmed' })

    const unknown = classifyTermination({ outcome: 'http-404' })
    expect(terminationToLifecycle(unknown)).toMatchObject({ cleanup: 'cleanup_unknown', phase: 'cleanup_unknown' })

    const failed = classifyTermination({ outcome: 'provider-refused', detail: 'no' })
    expect(terminationToLifecycle(failed)).toMatchObject({ cleanup: 'cleanup_failed', phase: 'cleanup_unknown' })
  })

  test('the v0.1 compatibility view never reports an unconfirmed teardown as completed', () => {
    expect(terminationToAdapterStatus(classifyTermination({ outcome: 'provider-destroyed', providerState: completedState })).state)
      .toBe('completed')
    expect(terminationToAdapterStatus(classifyTermination({ outcome: 'provider-refused', detail: 'no' })).state).toBe('failed')
    expect(() => terminationToAdapterStatus(classifyTermination({ outcome: 'http-404' })))
      .toThrow(/no lossless v0.1 AdapterStatus/)
    expect(() => terminationToAdapterStatus(classifyTermination({ outcome: 'no-response', detail: 'timeout' })))
      .toThrow(/no lossless v0.1 AdapterStatus/)
  })
})

describe('provider capabilities and registry', () => {
  test('declares only supported capability/member pairs', () => {
    expect(() => validateProviderCapabilities(provider({ recoverBy: 'unsupported' }))).not.toThrow()
    expect(() => validateProviderCapabilities(provider({ recoverBy: 'idempotency-key' }, { recoverByKey: true }))).not.toThrow()
    expect(() => validateProviderCapabilities(provider({ recoverBy: 'known-id' }, { recoverById: true }))).not.toThrow()

    expectCapabilityError(() => validateProviderCapabilities(provider({ recoverBy: 'idempotency-key' })))
    expectCapabilityError(() => validateProviderCapabilities(provider({ recoverBy: 'known-id' })))
    expectCapabilityError(() => validateProviderCapabilities(provider({ recoverBy: 'unsupported' }, { recoverByKey: true })))
  })

  test('rejects an invalid capability shape', () => {
    expect(ProviderCapabilitiesSchema.safeParse({
      id: 'fake', termination: 'magic', cost: 'unavailable', recoverBy: 'unsupported',
    }).success).toBe(false)
  })

  test('normalizes an invalid capability object to one stable registry error', () => {
    const malformed = provider()
    ;(malformed as unknown as { capabilities: unknown }).capabilities = {
      id: 'fake', termination: 'magic', cost: 'unavailable', recoverBy: 'unsupported',
    }
    expectCapabilityError(() => validateProviderCapabilities(malformed))
  })

  test('registry selects by id and never falls back', () => {
    const fake = provider({ id: 'fake' })
    const registry = new ConfiguredProviderRegistry([fake])
    expect(registry.select('fake')).toBe(fake)
    expect(registry.ids()).toEqual(['fake'])
    expectCapabilityError(() => registry.select('sandcovery'))
  })

  test('registry construction validates capabilities and rejects duplicates', () => {
    expectCapabilityError(() => new ConfiguredProviderRegistry([provider({ recoverBy: 'idempotency-key' })]))
    expectCapabilityError(() => new ConfiguredProviderRegistry([provider({ id: 'fake' }), provider({ id: 'fake' })]))
  })
})
