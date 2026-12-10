/** The "Add pin" button and the small form that follows a map click. */
import { useState, type FormEvent } from 'react';
import { INCIDENT_LIMITS, PIN_CATEGORIES } from '@cockpit/protocol';
import type { PinCategory } from '@cockpit/protocol';
import { useIncidentStore, type PinDraft } from '../incident/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

function PinForm({ draft }: { draft: PinDraft }) {
  const savePin = useIncidentStore((s) => s.savePin);
  const cancelPin = useIncidentStore((s) => s.cancelPin);
  const drones = useTelemetryStore((s) => s.devices).filter((d) => d.type === 'drone');
  const [note, setNote] = useState(draft.note);
  const [category, setCategory] = useState(draft.category ?? '');
  const [droneId, setDroneId] = useState(draft.droneId ?? '');
  const locked = draft.status !== 'editing';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void savePin({ note, category: (category || null) as PinCategory | null, droneId: droneId || null });
  };

  return (
    <form className="pin-form" onSubmit={submit} data-testid={TESTIDS.pinForm} data-state={draft.status} data-pin-id={draft.id}>
      <div className="muted">
        New pin at {draft.lat.toFixed(5)}, {draft.lon.toFixed(5)}
      </div>
      <input
        className="field"
        autoFocus
        aria-label="Pin note"
        placeholder="Short note"
        data-testid={TESTIDS.pinNote}
        maxLength={INCIDENT_LIMITS.pinNote}
        value={note}
        disabled={locked}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="incident-row">
        <select className="field" aria-label="Category" data-testid={TESTIDS.pinCategory} value={category} disabled={locked} onChange={(e) => setCategory(e.target.value)}>
          <option value="">No category</option>
          {PIN_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select className="field" aria-label="Drone" data-testid={TESTIDS.pinDrone} value={droneId} disabled={locked} onChange={(e) => setDroneId(e.target.value)}>
          <option value="">No drone</option>
          {drones.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      {draft.status === 'failed' && (
        <p className="incident-error" role="alert" data-testid={TESTIDS.pinError}>
          Not saved: {draft.error}
        </p>
      )}
      <div className="incident-row">
        <button type="button" className="btn btn-small" data-testid={TESTIDS.pinCancel} onClick={cancelPin}>
          Cancel
        </button>
        <button type="submit" className="btn btn-small btn-primary" data-testid={TESTIDS.pinSave} disabled={draft.status === 'sending' || !note.trim()}>
          {draft.status === 'sending' ? 'Saving…' : draft.status === 'failed' ? 'Retry' : 'Save pin'}
        </button>
      </div>
    </form>
  );
}

export function PinTools() {
  const incident = useIncidentStore((s) => s.incident);
  const placing = useIncidentStore((s) => s.placingPin);
  const draft = useIncidentStore((s) => s.pinDraft);
  const setPlacingPin = useIncidentStore((s) => s.setPlacingPin);
  if (incident?.status !== 'active') return null;

  return (
    <div className="pin-tools">
      {draft ? (
        <PinForm key={draft.id} draft={draft} />
      ) : (
        <button
          type="button"
          className={`btn btn-small ${placing ? 'btn-primary' : 'pin-button'}`}
          aria-pressed={placing}
          data-testid={TESTIDS.pinAdd}
          onClick={() => setPlacingPin(!placing)}
        >
          {placing ? 'Click the map to place the pin (cancel)' : 'Add pin'}
        </button>
      )}
    </div>
  );
}
