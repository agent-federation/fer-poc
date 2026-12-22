/**
 * The two clocks the runner needs.
 *
 * `now()` is wall time for workload timestamps; `monotonicMs()` measures
 * durations and cannot go backwards. Tests inject a deterministic clock.
 */
export interface RunnerClock {
  now(): Date
  monotonicMs(): number
}

export const systemClock: RunnerClock = {
  now: () => new Date(),
  monotonicMs: () => performance.now(),
}
