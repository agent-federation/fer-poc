import { describe, expect, test } from 'bun:test'
import { sha256Digest } from '../../src/mvp/digest.ts'
import { ProviderMismatchError } from '../../src/mvp/errors.ts'
import { executionIdentity, resolveAdapterId } from '../../src/mvp/identity.ts'
import { prepareMvpRequest } from '../../src/mvp/prepare.ts'

const payload = new TextEncoder().encode('hello\n')

function requestObject(provider = 'sandcovery', data = Buffer.from(payload).toString('base64')): Record<string, any> {
  return {
    mvpVersion: 'fer.mvp/0',
    kind: 'execute',
    request: {
      ferVersion: '0.1',
      executionId: 'exec-1',
      taskId: 'task-1',
      policyVersion: 'fer-mvp-0',
      inputs: [{
        id: 'input:hello', path: '/sandbox/fer/input.txt', digest: sha256Digest(payload),
        bytes: payload.length, mediaType: 'text/plain',
      }],
      command: 'cat /sandbox/fer/input.txt',
      limits: { ttlSeconds: 300, commandTimeoutSeconds: 60, maxOutputBytes: 65536 },
      egress: { mode: 'deny_all' },
    },
    experiment: { profile: 'synthetic-public-v1', provider },
    inputData: [{ id: 'input:hello', encoding: 'base64', data }],
  }
}

const line = (provider?: string, data?: string): Uint8Array =>
  new TextEncoder().encode(JSON.stringify(requestObject(provider, data)))

describe('adapter selection and identity', () => {
  test('selects the adapter from trusted configuration only', () => {
    expect(resolveAdapterId({}, {})).toBe('sandcovery')
    expect(resolveAdapterId({}, { FER_MVP_PROVIDER: 'fake' })).toBe('fake')
    expect(resolveAdapterId({ adapterId: 'explicit' }, { FER_MVP_PROVIDER: 'fake' })).toBe('explicit')
  })

  test('a request provider assertion can only fail, never select an adapter', () => {
    try {
      prepareMvpRequest(line('fake'), { adapterId: 'sandcovery', env: {} })
      throw new Error('Expected provider_mismatch')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderMismatchError)
      expect((error as ProviderMismatchError).code).toBe('provider_mismatch')
      expect((error as ProviderMismatchError).assertedProvider).toBe('fake')
      expect((error as ProviderMismatchError).adapterId).toBe('sandcovery')
    }
  })

  test('the configured adapter accepts a matching assertion', async () => {
    const prepared = prepareMvpRequest(line('fake'), { adapterId: 'fake', env: {} })
    expect(prepared.adapterId).toBe('fake')
    expect(await prepared.inputData.store.read('input:hello')).toEqual(payload)
  })

  test('a padded provider assertion is normalized but still cannot switch the adapter', () => {
    expect(prepareMvpRequest(line(' sandcovery '), { adapterId: 'sandcovery', env: {} }).adapterId)
      .toBe('sandcovery')
    expect(() => prepareMvpRequest(line(' other '), { adapterId: 'sandcovery', env: {} }))
      .toThrow(ProviderMismatchError)
  })

  test('provider_mismatch is raised before input decoding', () => {
    try {
      prepareMvpRequest(line('sandcovery', '!!!!'), { adapterId: 'fake', env: {} })
      throw new Error('Expected provider_mismatch')
    } catch (error) {
      expect(error).toBeInstanceOf(ProviderMismatchError)
    }
  })

  test('records the three identities without merging them', () => {
    const identity = executionIdentity({ adapterId: 'sandcovery', backendProvider: 'e2b', placement: { slug: 'e2b/2x4' } })
    expect(identity).toEqual({ adapterId: 'sandcovery', backendProvider: 'e2b', placement: { slug: 'e2b/2x4' } })
    expect(() => executionIdentity({ adapterId: 'sandcovery', backendProvider: '' })).toThrow()
  })
})
