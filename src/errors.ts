/** A create request may have reached the provider, but the adapter did not receive a usable id. */
export class AmbiguousCreateError extends Error {
  constructor(message: string, readonly executionId: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'AmbiguousCreateError'
  }
}

/** An execution failed and a provider resource could not be confirmed destroyed. */
export class CleanupFailedError extends AggregateError {
  constructor(errors: Iterable<unknown>, message = 'Execution failed and cleanup failed') {
    super(errors, message)
    this.name = 'CleanupFailedError'
  }
}
