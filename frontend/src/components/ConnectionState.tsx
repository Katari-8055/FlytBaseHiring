/** Connected / reconnecting / disconnected, and whether missed events are still being fetched. */
import { useEffect, useState } from 'react';
import { useClock } from '../incident/clock';
import { incidentUiConfig } from '../incident/config';
import { useIncidentStore } from '../incident/incident.store';
import { TESTIDS } from '../testids';

export function ConnectionState() {
  const connected = useClock((s) => s.status === 'connected');
  const sync = useIncidentStore((s) => s.sync);
  const [longGone, setLongGone] = useState(false);

  useEffect(() => {
    setLongGone(false);
    if (connected) return;
    const timer = setTimeout(() => setLongGone(true), incidentUiConfig.disconnectedAfterMs);
    return () => clearTimeout(timer);
  }, [connected]);

  const state = connected ? 'connected' : longGone ? 'disconnected' : 'reconnecting';
  return (
    <div className="incident-row" role="status">
      <span className={`pill conn-${state}`} data-testid={TESTIDS.incidentConnection} data-connection={state}>
        {state}
      </span>
      {sync === 'catching_up' && (
        <span className="muted" data-testid={TESTIDS.incidentCatchingUp}>
          catching up…
        </span>
      )}
    </div>
  );
}
