/**
 * One ticking clock for the whole page. Ages are measured on the server's clock,
 * so a wrong clock on someone's laptop does not make live data look old.
 */
import { create } from 'zustand';
import { apiFetch } from '../api/client';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { freshnessConfig } from './freshness.config';
import { networkConfig, noteRoundTrip } from './network';

export const useClock = create<{ now: number; status: SocketStatus }>(() => ({
  now: Date.now(),
  status: socketClient.status,
}));

let offsetMs = 0;
export const serverNow = (): number => Date.now() + offsetMs;

/**
 * The server read its clock at some moment between sending and receiving (slow, and lopsided,
 * while the map loads). So the difference between the clocks lies in a range; take the value in it
 * closest to zero. Never correct by more than the measurement proves.
 */
export function clockOffset(sentAt: number, serverTime: number, receivedAt: number): number {
  const least = serverTime - receivedAt;
  const most = serverTime - sentAt;
  return least > 0 ? least : most < 0 ? most : 0;
}

async function syncWithServer(): Promise<void> {
  try {
    const sent = Date.now();
    const { now } = await apiFetch<{ now: number }>('/api/time');
    noteRoundTrip(Date.now() - sent);
    if (typeof now === 'number') offsetMs = clockOffset(sent, now, Date.now());
  } catch {
    // Keep the previous offset; freshness still works on the local clock.
  }
}

export function startClock(): () => void {
  // The browser knows at once that the network is gone; the socket can take seconds to notice.
  const onStatus = () => {
    const status: SocketStatus = navigator.onLine === false ? 'disconnected' : socketClient.status;
    useClock.setState({ status, now: serverNow() });
    if (status === 'connected') void syncWithServer();
  };
  onStatus();
  const off = socketClient.onStatus(onStatus);
  window.addEventListener('offline', onStatus);
  window.addEventListener('online', onStatus);
  const probe = setInterval(() => {
    if (socketClient.status === 'connected' && navigator.onLine !== false) void syncWithServer();
  }, networkConfig.probeEveryMs);
  const timer = setInterval(() => useClock.setState({ now: serverNow() }), freshnessConfig.tickMs);
  return () => {
    off();
    window.removeEventListener('offline', onStatus);
    window.removeEventListener('online', onStatus);
    clearInterval(timer);
    clearInterval(probe);
  };
}
