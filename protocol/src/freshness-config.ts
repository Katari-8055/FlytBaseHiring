/**
 * Every freshness threshold in one place. The backend serves it at GET /api/config/freshness,
 * and the backend record and the browser use the same values.
 *
 * age <= liveMaxMs: live. <= delayedMaxMs: delayed. <= staleMaxMs: stale. Older: disconnected.
 */
import type { FreshnessConfig } from './index.js';

export const FRESHNESS_CONFIG: FreshnessConfig = {
  /** Drone telemetry and position arrive every 0.5 to 1 s. */
  drone: { liveMaxMs: 3000, delayedMaxMs: 6000, staleMaxMs: 15000 },
  /** Time since the last new video picture. */
  video: { liveMaxMs: 2000, delayedMaxMs: 5000, staleMaxMs: 15000 },
  /** A person's phone sends its location every locationSendMs. */
  participant: { liveMaxMs: 5000, delayedMaxMs: 10000, staleMaxMs: 20000 },
  /** How often ages are re-checked, so data that stops arriving is noticed. */
  tickMs: 500,
  locationSendMs: 2000,
};
