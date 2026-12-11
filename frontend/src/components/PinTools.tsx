/** The buttons for marking the map, and the small form that follows. */
import { useState, type FormEvent } from 'react';
import { INCIDENT_LIMITS, PIN_CATEGORIES } from '@cockpit/protocol';
import type { PinCategory } from '@cockpit/protocol';
import { useIncidentStore, type Draft, type DrawMode } from '../incident/incident.store';
import { smallPicture } from '../incident/photo';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

function DraftForm({ draft }: { draft: Draft }) {
  const saveDraft = useIncidentStore((s) => s.saveDraft);
  const cancelDraft = useIncidentStore((s) => s.cancelDraft);
  const drones = useTelemetryStore((s) => s.devices).filter((d) => d.type === 'drone');
  const [note, setNote] = useState(draft.note);
  const [category, setCategory] = useState(draft.category ?? '');
  const [droneId, setDroneId] = useState(draft.droneId ?? '');
  const [photo, setPhoto] = useState<string | null>(draft.photo ?? null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const choose = async (file: File | undefined) => {
    setPhotoError(null);
    if (!file) return setPhoto(null);
    setReading(true);
    try {
      setPhoto(await smallPicture(file));
    } catch {
      setPhoto(null);
      setPhotoError('That picture could not be used.');
    }
    setReading(false);
  };
  const locked = draft.status !== 'editing';
  const pin = draft.type === 'pin';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void saveDraft({ note, category: (category || null) as PinCategory | null, droneId: droneId || null, photo });
  };

  const title =
    draft.type === 'pin'
      ? `New pin at ${draft.lat.toFixed(5)}, ${draft.lon.toFixed(5)}`
      : `${draft.replacesId ? 'New boundary' : 'New area'} (${draft.area.shape === 'circle' ? `circle, ${draft.area.radiusM} m` : `${draft.area.points.length} points`})`;

  return (
    <form
      className="pin-form"
      onSubmit={submit}
      data-testid={pin ? TESTIDS.pinForm : TESTIDS.areaForm}
      data-state={draft.status}
    >
      <div className="muted">{title}</div>
      <input
        className="field"
        autoFocus
        aria-label={pin ? 'Pin note' : 'Area label'}
        placeholder={pin ? 'Short note, for example: tank 3' : 'For example: nobody past this line'}
        data-testid={pin ? TESTIDS.pinNote : TESTIDS.areaLabel}
        maxLength={INCIDENT_LIMITS.pinNote}
        value={note}
        disabled={locked}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="incident-row">
        {pin && (
          <select className="field" aria-label="Category" data-testid={TESTIDS.pinCategory} value={category} disabled={locked} onChange={(e) => setCategory(e.target.value)}>
            <option value="">No category</option>
            {PIN_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <select className="field" aria-label="Drone" data-testid={TESTIDS.pinDrone} value={droneId} disabled={locked} onChange={(e) => setDroneId(e.target.value)}>
          <option value="">No drone</option>
          {drones.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>
      {pin && (
        <label className="photo-pick">
          Photo (optional)
          <input type="file" accept="image/*" data-testid={TESTIDS.pinPhoto} disabled={locked} onChange={(e) => void choose(e.target.files?.[0])} />
        </label>
      )}
      {photo && <img className="photo-thumb" src={photo} alt="The photo to share" data-testid={TESTIDS.pinPhotoPreview} />}
      {photoError && <p className="incident-error" role="alert">{photoError}</p>}
      {draft.status === 'failed' && (
        <p className="incident-error" role="alert" data-testid={TESTIDS.pinError}>
          Not saved: {draft.error}
        </p>
      )}
      <div className="incident-row">
        <button type="button" className="btn btn-small" data-testid={TESTIDS.pinCancel} onClick={cancelDraft}>
          Cancel
        </button>
        <button type="submit" className="btn btn-small btn-primary" data-testid={pin ? TESTIDS.pinSave : TESTIDS.areaSave} disabled={draft.status === 'sending' || reading || !note.trim()}>
          {draft.status === 'sending' ? 'Saving…' : draft.status === 'failed' ? 'Retry' : 'Share'}
        </button>
      </div>
    </form>
  );
}

function hint(mode: DrawMode): string {
  if (mode.kind === 'pin') return 'Tap the map to place the pin';
  if (mode.kind === 'incident') return 'Tap the map where the incident is';
  if (mode.shape === 'circle') return mode.points.length ? 'Tap the edge of the circle' : 'Tap the centre of the circle';
  return `Tap the corners (${mode.points.length} so far)`;
}

export function PinTools() {
  const incident = useIncidentStore((s) => s.incident);
  const mode = useIncidentStore((s) => s.mode);
  const draft = useIncidentStore((s) => s.draft);
  const { setMode, finishPolygon, cancelDraft } = useIncidentStore.getState();
  if (incident?.status !== 'active') return null;

  if (draft) {
    return (
      <div className="pin-tools">
        <DraftForm key={draft.id} draft={draft} />
      </div>
    );
  }
  if (mode) {
    return (
      <div className="pin-tools" data-testid={TESTIDS.drawMode} data-mode={mode.kind}>
        <span className="draw-hint" role="status">
          {hint(mode)}
        </span>
        {mode.kind === 'area' && mode.shape === 'polygon' && (
          <button type="button" className="btn btn-small btn-primary" data-testid={TESTIDS.areaFinish} disabled={mode.points.length < 3} onClick={finishPolygon}>
            Finish area
          </button>
        )}
        <button type="button" className="btn btn-small pin-button" data-testid={TESTIDS.drawCancel} onClick={cancelDraft}>
          Cancel
        </button>
      </div>
    );
  }
  const area = (shape: 'circle' | 'polygon') => setMode({ kind: 'area', shape, points: [], replacesId: null });
  return (
    <div className="pin-tools">
      <button type="button" className="btn btn-small pin-button" data-testid={TESTIDS.pinAdd} onClick={() => setMode({ kind: 'pin' })}>
        Add pin
      </button>
      <button type="button" className="btn btn-small pin-button" data-testid={TESTIDS.areaAddCircle} onClick={() => area('circle')}>
        Circle area
      </button>
      <button type="button" className="btn btn-small pin-button" data-testid={TESTIDS.areaAddPolygon} onClick={() => area('polygon')}>
        Polygon area
      </button>
      <button type="button" className="btn btn-small pin-button" data-testid={TESTIDS.incidentLocationSet} onClick={() => setMode({ kind: 'incident' })}>
        Set incident location
      </button>
    </div>
  );
}
