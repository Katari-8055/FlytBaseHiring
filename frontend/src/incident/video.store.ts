import { create } from 'zustand';
import type { Freshness } from './freshness';

/** What the one video player currently shows, so the drone panel can say the same. */
export const useVideoState = create<{ droneId: string | null; freshness: Freshness }>(() => ({
  droneId: null,
  freshness: 'unavailable',
}));
