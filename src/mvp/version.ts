/**
 * Frozen experimental MVP constants (milestone M0).
 *
 * These values are the experimental envelope from
 * `docs/mvp-readiness-assessment.md` §4. They do not change the v0.1 contract in
 * `src/contract.ts`, which stays frozen.
 */

/** Experimental envelope version. Independent of the v0.1 `ferVersion`. */
export const MVP_VERSION = 'fer.mvp/0' as const

/** The only experiment profile in the first slice. */
export const MVP_PROFILE = 'synthetic-public-v1' as const

/** Trusted configuration variable that selects the FER adapter. Never read from request data. */
export const MVP_PROVIDER_ENV = 'FER_MVP_PROVIDER'

/** Adapter selected when trusted configuration does not override it. */
export const MVP_DEFAULT_ADAPTER_ID = 'sandcovery'

/** Inline input-data caps from §4.4. All byte caps are decoded bytes. */
export const MVP_INPUT_LIMITS = {
  /** At most 16 inputs (also enforced by the v0.1 request schema). */
  maxInputs: 16,
  /** Per input, decoded. */
  maxInputBytes: 16 * 1024,
  /** Total across all inputs, decoded. */
  maxTotalInputBytes: 64 * 1024,
  /** The whole execute line (the exact bytes covered by `requestDigest`). */
  maxRequestLineBytes: 256 * 1024,
} as const
