/**
 * The map is a canvas, so tests cannot read it. This hidden list mirrors what is
 * actually drawn: the values are read back from the map entities, not the store.
 */
import { TESTIDS } from '../testids';

export interface MirrorItem {
  id: string;
  kind: 'drone' | 'dock' | 'pin' | 'area' | 'participant' | 'incident';
  lat: number;
  lon: number;
  freshness: string | null;
  selected: boolean;
  /** Area: current or replaced. Participant: presence. */
  status: string | null;
  label: string;
  /** Pixel position inside the map canvas, when on screen. */
  screen: { x: number; y: number } | null;
}

export function writeMirror(list: HTMLElement, items: MirrorItem[]): void {
  const existing = new Map(Array.from(list.children, (c) => [(c as HTMLElement).dataset.entityId, c as HTMLElement]));
  for (const item of items) {
    let li = existing.get(item.id);
    if (li) existing.delete(item.id);
    else {
      li = list.appendChild(document.createElement('li'));
      li.dataset.testid = TESTIDS.mapEntity;
      li.dataset.entityId = item.id;
    }
    Object.assign(li.dataset, {
      kind: item.kind,
      lat: item.lat.toFixed(7),
      lon: item.lon.toFixed(7),
      selected: String(item.selected),
      screenX: item.screen ? String(Math.round(item.screen.x)) : '',
      screenY: item.screen ? String(Math.round(item.screen.y)) : '',
    });
    if (item.kind === 'drone') li.dataset.droneId = item.id;
    const ownId = item.id.slice(item.id.indexOf(':') + 1);
    if (item.kind === 'pin') li.dataset.pinId = ownId;
    if (item.kind === 'area') {
      li.dataset.areaId = ownId;
      li.dataset.areaStatus = item.status ?? '';
    }
    if (item.kind === 'participant') {
      li.dataset.participantId = ownId;
      li.dataset.presence = item.status ?? '';
    }
    if (item.freshness) li.dataset.freshness = item.freshness;
    li.textContent = item.label;
  }
  for (const gone of existing.values()) gone.remove();
}
