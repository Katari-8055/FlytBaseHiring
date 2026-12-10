import { bug } from '../bugs';
import { freshnessConfig as cfg } from './freshness.config';

export type Freshness = 'live' | 'stale' | 'lost';
export type VideoStatus = 'off' | 'loading' | 'live' | 'frozen' | 'reconnecting';

/** `ageMs` null = nothing ever received. Without a server connection nothing is live. */
export function freshnessOf(ageMs: number | null, connected: boolean): Freshness {
  // BUG stale_looks_live: once a drone has sent anything, the age of its data is ignored.
  if (bug('stale_looks_live') && ageMs !== null) return connected ? 'live' : 'stale';
  if (ageMs === null || ageMs > cfg.staleMaxMs) return 'lost';
  if (ageMs > cfg.liveMaxMs || !connected) return 'stale';
  return 'live';
}

export interface VideoInput {
  enabled: boolean;
  /** The WHEP player is trying to get the stream back. */
  reconnecting: boolean;
  /** Time since the last new picture, null before the first one. */
  frameAgeMs: number | null;
  connected: boolean;
}

export function videoStatus({ enabled, reconnecting, frameAgeMs, connected }: VideoInput): VideoStatus {
  if (!enabled) return 'off';
  // BUG frozen_live: once a picture has appeared, a stuck one still counts as live.
  if (bug('frozen_live') && connected && frameAgeMs !== null) return 'live';
  if (!connected || reconnecting) return 'reconnecting';
  if (frameAgeMs === null) return 'loading';
  return frameAgeMs > cfg.video.frozenAfterMs ? 'frozen' : 'live';
}

export function videoFreshness(status: VideoStatus, frameAgeMs: number | null): Freshness {
  if (status === 'live') return 'live';
  if (status === 'off' || frameAgeMs === null || frameAgeMs > cfg.video.lostAfterMs) return 'lost';
  return 'stale';
}

export function agoText(ageMs: number | null): string {
  if (ageMs === null) return 'never';
  const s = Math.max(0, Math.floor(ageMs / 1000));
  if (s < 60) return `${s} s ago`;
  return `${Math.floor(s / 60)} min ago`;
}
