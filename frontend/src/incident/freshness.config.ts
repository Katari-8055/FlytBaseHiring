import { FRESHNESS_LIMITS } from '@cockpit/protocol';

/** Every freshness threshold in one place. */
export const freshnessConfig = {
  /** Shared with the backend, which records the same changes in the incident history. */
  ...FRESHNESS_LIMITS,
  /** How often ages are re-checked, so data that stops arriving is noticed. */
  tickMs: 500,
  video: {
    /** No new picture for longer than this: frozen. */
    frozenAfterMs: 2000,
    /** No new picture for longer than this: lost. */
    lostAfterMs: 10000,
  },
};
