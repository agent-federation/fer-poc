/**
 * Trusted live configuration for the M2b Sandcovery wrapper.
 *
 * Live selection is explicit and fail-closed:
 *
 *   FER_MVP_PROVIDER=sandcovery
 *   FER_MVP_LIVE=1
 *   FER_MVP_SANDCOVERY_SLUG=<placement slug>
 *   FER_MVP_SANDCOVERY_IMAGE=<OCI image>   (optional; provider default when omitted)
 *   FER_MVP_SANDCOVERY_KEY_FILE=<0400 file path>   (exactly one of)
 *   FER_MVP_SANDCOVERY_KEY_FD=<inherited fd number>
 *   FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD=<operator limit>
 *
 * There is no default provider, slug or spend cap. The image is optional and
 * falls back to the provider default; the key value is
 * never read from the environment: only a path or an FD number may appear
 * there. The fake provider is never registered in live mode.
 */
import { MVP_PROVIDER_ENV } from '../version.ts'
import { ConfiguredProviderRegistry } from '../termination.ts'
import { M2bConfigError } from './errors.ts'
import { SandcoveryProvider, type SandcoveryProviderOptions } from './sandcovery-provider.ts'
import { secretSourceFromPaths, type SecretSource } from './secrets.ts'

export const M2B_LIVE_FLAG_ENV = 'FER_MVP_LIVE'
export const M2B_SLUG_ENV = 'FER_MVP_SANDCOVERY_SLUG'
export const M2B_IMAGE_ENV = 'FER_MVP_SANDCOVERY_IMAGE'
export const M2B_TEMPLATE_ENV = 'FER_MVP_SANDCOVERY_TEMPLATE_ID'
export const M2B_KEY_FILE_ENV = 'FER_MVP_SANDCOVERY_KEY_FILE'
export const M2B_KEY_FD_ENV = 'FER_MVP_SANDCOVERY_KEY_FD'
export const M2B_SPEND_CAP_ENV = 'FER_MVP_SANDCOVERY_SPEND_CAP_MICRO_USD'

export interface SandcoveryLiveConfig {
  provider: 'sandcovery'
  slug: string
  /** Optional: omit to use the provider default image (E2B rejects custom images). */
  image?: string
  /** Optional provider template id (E2B custom templates). Mutually exclusive with `image`. */
  templateId?: string
  secret: SecretSource
  /** Operator limit, recorded only. FER does not claim to enforce spend. */
  spendCapMicroUsd: number
}

const required = (
  env: Record<string, string | undefined>,
  name: string,
  code: 'slug_missing' | 'image_missing',
  what: string,
): string => {
  const value = env[name]?.trim()
  if (!value) throw new M2bConfigError(code, `Live mode requires ${what} in ${name}; there is no default`)
  return value
}

/** Parse trusted environment configuration. It never reads a key value. */
export function loadSandcoveryLiveConfig(
  env: Record<string, string | undefined>,
): SandcoveryLiveConfig {
  const provider = env[MVP_PROVIDER_ENV]?.trim()
  if (!provider) {
    throw new M2bConfigError('provider_missing',
      `Live mode requires ${MVP_PROVIDER_ENV}=sandcovery; there is no default provider`)
  }
  if (provider !== 'sandcovery') {
    throw new M2bConfigError('provider_unknown',
      `Live mode registers only "sandcovery"; "${provider}" is not available (the fake provider is never registered in live mode)`)
  }
  if (env[M2B_LIVE_FLAG_ENV]?.trim() !== '1') {
    throw new M2bConfigError('live_flag_missing',
      `Live mode requires the explicit flag ${M2B_LIVE_FLAG_ENV}=1`)
  }

  const slug = required(env, M2B_SLUG_ENV, 'slug_missing', 'a placement slug')
  const image = env[M2B_IMAGE_ENV]?.trim() || undefined
  const templateId = env[M2B_TEMPLATE_ENV]?.trim() || undefined
  if (image !== undefined && templateId !== undefined) {
    throw new M2bConfigError('placement_conflict',
      `Live mode accepts either ${M2B_IMAGE_ENV} or ${M2B_TEMPLATE_ENV}, not both`)
  }

  const filePath = env[M2B_KEY_FILE_ENV]?.trim()
  const fdText = env[M2B_KEY_FD_ENV]?.trim()
  let fd: number | undefined
  if (fdText) {
    if (!/^\d+$/.test(fdText) || !Number.isSafeInteger(Number(fdText))) {
      throw new M2bConfigError('key_source_invalid',
        `${M2B_KEY_FD_ENV} must be a non-negative integer file descriptor`)
    }
    fd = Number(fdText)
  }
  const secret = secretSourceFromPaths({
    ...(filePath ? { filePath } : {}),
    ...(fd === undefined ? {} : { fd }),
  })

  const spendText = env[M2B_SPEND_CAP_ENV]?.trim()
  if (!spendText) {
    throw new M2bConfigError('spend_cap_missing',
      `Live mode requires the operator spend limit in ${M2B_SPEND_CAP_ENV}; there is no default`)
  }
  if (!/^\d+$/.test(spendText) || !Number.isSafeInteger(Number(spendText))) {
    throw new M2bConfigError('spend_cap_invalid',
      `${M2B_SPEND_CAP_ENV} must be a non-negative integer amount in micro-USD`)
  }
  const spendCapMicroUsd = Number(spendText)

  return { provider: 'sandcovery', slug, image, templateId, secret, spendCapMicroUsd }
}

/**
 * Live options deliberately exclude `baseUrl`: the live base is pinned and
 * cannot be overridden by configuration. `fetch` stays an explicit test seam.
 */
export type LiveProviderOptions = Omit<SandcoveryProviderOptions, 'slug' | 'image' | 'secret' | 'baseUrl'>

export function createLiveSandcoveryProvider(
  config: SandcoveryLiveConfig,
  options: LiveProviderOptions = {},
): SandcoveryProvider {
  return new SandcoveryProvider({
    slug: config.slug,
    secret: config.secret,
    ...(config.image === undefined ? {} : { image: config.image }),
    ...(config.templateId === undefined ? {} : { templateId: config.templateId }),
    ...options,
  })
}

/** The live registry contains Sandcovery only: no fake provider, no routing. */
export function createLiveProviderRegistry(
  config: SandcoveryLiveConfig,
  options: LiveProviderOptions = {},
): ConfiguredProviderRegistry {
  return new ConfiguredProviderRegistry([createLiveSandcoveryProvider(config, options)])
}

/** Evidence-safe configuration description. It never contains the key. */
export function describeLiveConfig(config: SandcoveryLiveConfig): Record<string, string | number> {
  return {
    provider: config.provider,
    slug: config.slug,
    image: config.image ?? 'provider-default',
    ...(config.templateId === undefined ? {} : { templateId: config.templateId }),
    keySource: config.secret.describe(),
    spendCapMicroUsd: config.spendCapMicroUsd,
  }
}
