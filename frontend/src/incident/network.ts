/** Is the connection poor? Judged from how long small requests to the server take. */
import { create } from 'zustand';

export const networkConfig = {
  probeEveryMs: 4000,
  /** A round trip longer than this counts as slow... */
  slowMs: 2500,
  /** ...and this many slow ones in a row make the connection "slow". */
  slowInARow: 3,
  /** One quicker than this makes it fine again. */
  fineMs: 1000,
};

export const useNetwork = create<{ slow: boolean; insisted: boolean; strikes: number; showAnyway: () => void }>((set) => ({
  slow: false,
  /** The user asked for the video despite the slow connection. */
  insisted: false,
  strikes: 0,
  showAnyway: () => set({ insisted: true }),
}));

export function noteRoundTrip(ms: number): void {
  const { slow, strikes } = useNetwork.getState();
  if (ms > networkConfig.slowMs) {
    useNetwork.setState({ strikes: strikes + 1, slow: slow || strikes + 1 >= networkConfig.slowInARow });
  } else if (ms < networkConfig.fineMs) {
    useNetwork.setState({ strikes: 0, slow: false, insisted: false });
  } else {
    useNetwork.setState({ strikes: 0 });
  }
}
