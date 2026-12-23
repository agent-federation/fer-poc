/**
 * EXPERIMENTAL / NON-NORMATIVE FER v0.2 evaluator surface.
 *
 * Independent of PAP: nothing here imports pap-verifier or reuses PAP check
 * IDs, report types or verdict semantics.
 */
export * from './fer-types.ts'
export * from './fer-evaluator.ts'
export * from './fer-report.ts'
export * from './wire/index.ts'
export * from './predicates/index.ts'
