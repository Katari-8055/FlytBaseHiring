import { useClock } from '../incident/clock';
import { TESTIDS } from '../testids';

export function ConnectionBanner() {
  const status = useClock((s) => s.status);
  if (status === 'connected' || status === 'connecting') return null;
  return (
    <div className="connection-banner" role="alert" data-testid={TESTIDS.connectionBanner} data-status={status}>
      Disconnected from the server. What you see is not live. Reconnecting…
    </div>
  );
}
