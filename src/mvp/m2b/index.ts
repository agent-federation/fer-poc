/**
 * M2b: the Sandcovery `ExecutionProvider` wrapper and its trusted live wiring.
 *
 * Deliberately not re-exported from `src/mvp/index.ts` or `src/index.ts`.
 * It does not modify the frozen v0.1 adapter or M1/M2a behavior.
 */
export * from './errors.ts'
export * from './types.ts'
export * from './paths.ts'
export * from './secrets.ts'
export * from './client.ts'
export * from './sandcovery-provider.ts'
export * from './config.ts'
