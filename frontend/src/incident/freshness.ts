import { freshnessFromAge } from '@cockpit/protocol';
import type { Freshness, FreshnessLimits, Participant } from '@cockpit/protocol';
import { bug } from '../bugs';
import { freshnessConfig as cfg } from './freshness.config';

export type { Freshness };

export const FRESHNESS_LABEL: Record<Freshness, string> = {
  live: 'Live',
  delayed: 'Delayed',
  stale: 'Stale',
  disconnected: 'Disconnected',
  unavailable: 'Unavailable',
};

/** Freshness of data from a drone or a person. `ageMs` null = nothing was ever received. */
export function liveness(ageMs: number | null, limits: FreshnessLimits, connected: boolean): Freshness {
  // BUG stale_looks_live: once a source has sent anything, the age of its data is ignored.
  if (bug('stale_looks_live') && ageMs !== null && connected) return 'live';
  return freshnessFromAge(ageMs, limits, connected);
}

/** A person's position. `viewerConnected` false = this screen cannot know anything new. */
export function participantFreshness(p: Participant, now: number, viewerConnected: boolean): Freshness {
  if (p.presence === 'left') return 'unavailable';
  if (!viewerConnected || p.presence === 'disconnected') return 'disconnected';
  if (!p.location) return 'unavailable';
  return liveness(Math.max(0, now - Date.parse(p.location.at)), cfg.participant, true);
}

export interface VideoInput {
  enabled: boolean;
  /** The WHEP player is trying to get the stream back. */
  reconnecting: boolean;
  /** Time since the last new picture, null before the first one. */
  frameAgeMs: number | null;
  /** Time since this player was created. */
  openForMs: number;
  connected: boolean;
}

export function videoFreshness({ enabled, reconnecting, frameAgeMs, openForMs, connected }: VideoInput): Freshness {
  if (!enabled) return 'unavailable';
  if (!connected) return 'disconnected';
  // BUG frozen_live: once a picture has appeared, a stuck one still counts as live.
  if (bug('frozen_live') && frameAgeMs !== null) return 'live';
  // No picture yet: still loading, unless it has been far too long.
  if (frameAgeMs === null) return openForMs > cfg.video.staleMaxMs ? 'disconnected' : 'unavailable';
  const byAge = freshnessFromAge(frameAgeMs, cfg.video);
  return reconnecting && byAge === 'live' ? 'delayed' : byAge;
}

export function agoText(ageMs: number | null): string {
  if (ageMs === null) return 'never';
  const s = Math.max(0, Math.floor(ageMs / 1000));
  if (s < 60) return `${s} s ago`;
  return `${Math.floor(s / 60)} min ago`;
}

export function durationText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
}
