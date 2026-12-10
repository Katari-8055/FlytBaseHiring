/** Every freshness threshold in one place. */
export const freshnessConfig = {
  /** Telemetry this old or younger is LIVE. Healthy updates arrive every 0.5 to 1 s. */
  liveMaxMs: 3000,
  /** Older than live but this old or younger is STALE; older still is LOST. */
  staleMaxMs: 10000,
  /** How often ages are re-checked, so data that stops arriving is noticed. */
  tickMs: 500,
  video: {
    /** No new picture for longer than this: frozen. */
    frozenAfterMs: 2000,
    /** No new picture for longer than this: lost. */
    lostAfterMs: 10000,
  },
};
