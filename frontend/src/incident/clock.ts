/**
 * One ticking clock for the whole page. Ages are measured on the server's clock,
 * so a wrong clock on someone's laptop does not make live data look old.
 */
import { create } from 'zustand';
import { apiFetch } from '../api/client';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { freshnessConfig } from './freshness.config';

export const useClock = create<{ now: number; status: SocketStatus }>(() => ({
  now: Date.now(),
  status: socketClient.status,
}));

let offsetMs = 0;
export const serverNow = (): number => Date.now() + offsetMs;

/**
 * The measurement is only as exact as the round trip (slow while the map loads), so a
 * difference smaller than that is noise and the local clock is used as it is.
 */
export function clockOffset(sentAt: number, serverTime: number, receivedAt: number): number {
  const offset = serverTime - (sentAt + receivedAt) / 2;
  return Math.abs(offset) > (receivedAt - sentAt) / 2 ? offset : 0;
}

async function syncWithServer(): Promise<void> {
  try {
    const sent = Date.now();
    const { now } = await apiFetch<{ now: number }>('/api/time');
    if (typeof now === 'number') offsetMs = clockOffset(sent, now, Date.now());
  } catch {
    // Keep the previous offset; freshness still works on the local clock.
  }
}

export function startClock(): () => void {
  const onStatus = (status: SocketStatus) => {
    useClock.setState({ status, now: serverNow() });
    if (status === 'connected') void syncWithServer();
  };
  onStatus(socketClient.status);
  const off = socketClient.onStatus(onStatus);
  const timer = setInterval(() => useClock.setState({ now: serverNow() }), freshnessConfig.tickMs);
  return () => {
    off();
    clearInterval(timer);
  };
}
