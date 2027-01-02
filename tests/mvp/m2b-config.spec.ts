import { describe, expect, test } from 'bun:test'
import {
  createLiveProviderRegistry,
  describeLiveConfig,
  loadSandcoveryLiveConfig,
  M2B_IMAGE_ENV,
  M2B_KEY_FD_ENV,
  M2B_KEY_FILE_ENV,
  M2B_LIVE_FLAG_ENV,
  M2B_SLUG_ENV,
  M2B_SPEND_CAP_ENV,
  M2B_TEMPLATE_ENV,
} from '../../src/mvp/m2b/config.ts'
import { M2bConfigError } from '../../src/mvp/m2b/errors.ts'
import { IMAGE, SLUG } from './m2b-fixtures.ts'

const validEnv = (): Record<string, string | undefined> => ({
  FER_MVP_PROVIDER: 'sandcovery',
  [M2B_LIVE_FLAG_ENV]: '1',
  [M2B_SLUG_ENV]: SLUG,
  [M2B_IMAGE_ENV]: IMAGE,
  [M2B_KEY_FILE_ENV]: '/run/secrets/sandcovery.key',
  [M2B_SPEND_CAP_ENV]: '500000',
})

const codeOf = (env: Record<string, string | undefined>): string => {
  try {
    loadSandcoveryLiveConfig(env)
  } catch (error) {
    expect(error).toBeInstanceOf(M2bConfigError)
    return (error as M2bConfigError).code
  }
  throw new Error('Expected a configuration failure')
}

describe('M2b live configuration', () => {
  test('a complete explicit configuration is accepted and never describes the key', () => {
    const config = loadSandcoveryLiveConfig(validEnv())
    expect(config).toMatchObject({ provider: 'sandcovery', slug: SLUG, image: IMAGE, spendCapMicroUsd: 500000 })
    const described = describeLiveConfig(config)
    expect(described).toMatchObject({
      provider: 'sandcovery',
      slug: SLUG,
      image: IMAGE,
      keySource: 'file:/run/secrets/sandcovery.key',
      spendCapMicroUsd: 500000,
    })
    expect(JSON.stringify(described)).not.toContain('Bearer')
  })

  test('there is no default provider', () => {
    const env = validEnv()
    delete env.FER_MVP_PROVIDER
    expect(codeOf(env)).toBe('provider_missing')
  })

  test('the fake provider is refused in live mode', () => {
    expect(codeOf({ ...validEnv(), FER_MVP_PROVIDER: 'fake' })).toBe('provider_unknown')
  })

  test('an unknown provider fails closed', () => {
    expect(codeOf({ ...validEnv(), FER_MVP_PROVIDER: 'other' })).toBe('provider_unknown')
  })

  test('the live flag is required', () => {
    const env = validEnv()
    delete env[M2B_LIVE_FLAG_ENV]
    expect(codeOf(env)).toBe('live_flag_missing')
    expect(codeOf({ ...validEnv(), [M2B_LIVE_FLAG_ENV]: '0' })).toBe('live_flag_missing')
  })

  test('slug and key source are required; the image is optional', () => {
    const noSlug = validEnv()
    delete noSlug[M2B_SLUG_ENV]
    expect(codeOf(noSlug)).toBe('slug_missing')

    const noImage = validEnv()
    delete noImage[M2B_IMAGE_ENV]
    const defaultImage = loadSandcoveryLiveConfig(noImage)
    expect(defaultImage.image).toBeUndefined()
    expect(describeLiveConfig(defaultImage).image).toBe('provider-default')

    const noKey = validEnv()
    delete noKey[M2B_KEY_FILE_ENV]
    expect(codeOf(noKey)).toBe('key_source_missing')
  })

  test('two key sources are refused', () => {
    expect(codeOf({ ...validEnv(), [M2B_KEY_FD_ENV]: '3' })).toBe('key_source_ambiguous')
  })

  test('an inherited FD is accepted as the only key source', () => {
    const env = validEnv()
    delete env[M2B_KEY_FILE_ENV]
    env[M2B_KEY_FD_ENV] = '7'
    expect(loadSandcoveryLiveConfig(env).secret.describe()).toBe('fd:7')
  })

  test('SANDCOVERY_API_KEY in the environment is never a key source', () => {
    const env = validEnv()
    delete env[M2B_KEY_FILE_ENV]
    env.SANDCOVERY_API_KEY = 'must-not-be-read'
    expect(codeOf(env)).toBe('key_source_missing')
  })

  test('the spend cap is required and never defaulted', () => {
    const env = validEnv()
    delete env[M2B_SPEND_CAP_ENV]
    expect(codeOf(env)).toBe('spend_cap_missing')
  })

  test('an invalid spend cap is refused rather than guessed', () => {
    expect(codeOf({ ...validEnv(), [M2B_SPEND_CAP_ENV]: '1.5' })).toBe('spend_cap_invalid')
  })

  test('the live registry contains sandcovery only and never the fake provider', () => {
    const registry = createLiveProviderRegistry(loadSandcoveryLiveConfig(validEnv()))
    expect(registry.ids()).toEqual(['sandcovery'])
    expect(() => registry.select('fake')).toThrow()
    expect(registry.select('sandcovery').capabilities.id).toBe('sandcovery')
  })
})

describe('M2b live configuration: E2B template', () => {
  test('accepts a template instead of an image and describes it', () => {
    const env = validEnv()
    delete env[M2B_IMAGE_ENV]
    env[M2B_TEMPLATE_ENV] = 'tpl_test'
    const config = loadSandcoveryLiveConfig(env)
    expect(config).toMatchObject({ slug: SLUG, image: undefined, templateId: 'tpl_test' })
    expect(describeLiveConfig(config)).toMatchObject({ templateId: 'tpl_test', image: 'provider-default' })
  })

  test('refuses an image and a template together', () => {
    expect(codeOf({ ...validEnv(), [M2B_TEMPLATE_ENV]: 'tpl_test' })).toBe('placement_conflict')
  })
})
