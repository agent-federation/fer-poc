/**
 * Experimental MVP validation errors.
 *
 * A code is a stable, machine-readable classification. The wire `MvpError.code`
 * is an open string, so these values are compatible with the readiness
 * assessment without extending its schema.
 */

export type MvpValidationErrorCode =
  | 'provider_mismatch'
  | 'protocol_error'
  | 'request_invalid'
  | 'input_data_count_mismatch'
  | 'input_data_duplicate'
  | 'input_data_missing'
  | 'input_data_extra'
  | 'input_data_invalid_base64'
  | 'input_data_too_large'
  | 'input_data_total_too_large'
  | 'input_data_byte_length_mismatch'
  | 'input_data_digest_mismatch'
  | 'provider_capability_invalid'

/** A fail-closed ingress or interface error, raised before any provider call. */
export class MvpValidationError extends Error {
  constructor(
    readonly code: MvpValidationErrorCode,
    message: string,
    readonly path?: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'MvpValidationError'
  }
}

/**
 * The request asserted a provider that trusted configuration did not select.
 *
 * This is always raised before lifecycle persistence and before any provider
 * call. Request data can only make the assertion fail; it can never select an
 * adapter.
 */
export class ProviderMismatchError extends MvpValidationError {
  constructor(readonly assertedProvider: string, readonly adapterId: string) {
    super(
      'provider_mismatch',
      `Request asserts provider "${assertedProvider}" but trusted configuration selected "${adapterId}"`,
      'experiment.provider',
    )
    this.name = 'ProviderMismatchError'
  }
}
