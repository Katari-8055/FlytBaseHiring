/**
 * Everything the tester assumes about the product, in one place. Nothing is imported from the app:
 * addresses and names come from docs/reference.md; time limits are read from the running app.
 */
export const config = {
  app: process.env.QA_APP ?? 'http://localhost:4010',
  api: process.env.QA_API ?? 'http://localhost:4000',
  orgId: process.env.ORG_ID ?? 'flytbase',
  simSecret: process.env.SIM_SHARED_SECRET ?? 'sim-secret',
  /** Map pictures come from the internet and are not under test; QA_TILES=1 loads them. */
  blockMapTiles: process.env.QA_TILES !== '1',
};

export interface Limits3 {
  liveMaxMs: number;
  delayedMaxMs: number;
  staleMaxMs: number;
}

/** The product's published thresholds (GET /api/config/freshness), filled in before the run. */
export const freshness = {} as { drone: Limits3; video: Limits3; participant: Limits3; tickMs: number };

export const limits = {
  /** The screen re-checks ages every 0.5 s; this allows for that and for a busy machine. */
  marginMs: 1500,
  /** Video is judged by sampled frames, so its window is a little wider. */
  videoMarginMs: 2500,
  /** A pin or message should reach everyone within this. */
  latencyMs: 5000,
  /** A cut connection should be noticed within this. */
  presenceMs: 25_000,
  /** Longest wait for a screen to settle. Longer than the app's own 10 s request timeout. */
  settleMs: 20_000,
  pageLoadMs: 60_000,
  /** How long a "this must not happen" rule is watched. */
  watchMs: 2500,
  mapToleranceM: 5,
  soakMinutes: Number(process.env.QA_SOAK_MINUTES ?? 10),
  attempts: 3,
};

export const protocol = {
  subscribe: 'Subscribe',
  simPublish: 'publish',
  simNamespace: '/sim',
  participantKey: 'x-participant-key',
  ownerKey: 'x-owner-key',
  droneAttributes: ['heartbeat', 'global_position', 'attitude', 'battery', 'flight_status', 'video'],
  participantTopic: (org: string, incident: string, participant: string) => `${org}/incident/${incident}/participant/${participant}`,
  telemetryTopic: (org: string, device: string, attribute: string) => `${org}/${device}/telemetry/${attribute}`,
};
