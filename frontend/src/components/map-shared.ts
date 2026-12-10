/** Draws what people share on the map: pins, areas, the people themselves and the incident location. */
import * as Cesium from 'cesium';
import type { Area, GeoPoint, Participant, Pin } from '@cockpit/protocol';
import { useClock } from '../incident/clock';
import { FRESHNESS_LABEL, agoText, participantFreshness, type Freshness } from '../incident/freshness';
import { areaCentre } from '../incident/geometry';
import { areaStatus, useIncidentStore } from '../incident/incident.store';
import type { MirrorItem } from './map-mirror';

/** What each drawn entity represents, for the hidden mirror list. */
export const drawn = new WeakMap<Cesium.Entity, Pick<MirrorItem, 'kind' | 'freshness' | 'selected' | 'status'>>();
/** How an area or pin was last drawn, so it is only rebuilt when it changes. */
const looks = new WeakMap<Cesium.Entity, string>();

const SHARED_PREFIXES = ['pin:', 'area:', 'person:', 'incident:', 'draw:'];
export const isShared = (entityId: string) => SHARED_PREFIXES.some((p) => entityId.startsWith(p));

const css = (c: string) => Cesium.Color.fromCssColorString(c);
const PIN_COLOR = css('#f16722');
const AREA_COLOR = css('#f8473a');
const REPLACED_COLOR = css('#9a9a9e');
const PERSON_COLOR: Record<Freshness, Cesium.Color> = {
  live: css('#1eae6d'),
  delayed: css('#fdb022'),
  stale: css('#f16722'),
  disconnected: css('#c62f24'),
  unavailable: css('#8a8a8e'),
};

const label = (text: string, offsetY: number): Cesium.LabelGraphics.ConstructorOptions => ({
  text,
  font: '12px Inter, sans-serif',
  showBackground: true,
  backgroundColor: css('#1e1e20').withAlpha(0.85),
  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
  pixelOffset: new Cesium.Cartesian2(0, offsetY),
  heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
  disableDepthTestDistance: Number.POSITIVE_INFINITY,
});

const dot = (color: Cesium.Color, size: number): Cesium.PointGraphics.ConstructorOptions => ({
  pixelSize: size,
  color,
  outlineColor: Cesium.Color.WHITE,
  outlineWidth: 2,
  heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
  disableDepthTestDistance: Number.POSITIVE_INFINITY,
});

const at = (p: GeoPoint) => Cesium.Cartesian3.fromDegrees(p.lon, p.lat);
const short = (s: string) => (s.length > 28 ? `${s.slice(0, 27)}…` : s);

/** The outline of an area as a closed ring of points. */
function ring(area: Area): GeoPoint[] {
  if (area.shape === 'polygon') return [...area.points, area.points[0]];
  const { center, radiusM } = area;
  const perLat = 111320;
  const perLon = perLat * Math.cos((center.lat * Math.PI) / 180);
  return Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48) * 2 * Math.PI;
    return { lat: center.lat + (Math.cos(a) * radiusM) / perLat, lon: center.lon + (Math.sin(a) * radiusM) / perLon };
  });
}

type Make = (viewer: Cesium.Viewer) => void;

/** Keeps one entity per id, rebuilding it only when its look changes. */
function keep(viewer: Cesium.Viewer, wanted: Set<string>, id: string, look: string, make: () => Cesium.Entity.ConstructorOptions) {
  wanted.add(id);
  const existing = viewer.entities.getById(id);
  if (existing && looks.get(existing) === look) return existing;
  if (existing) viewer.entities.remove(existing);
  const entity = viewer.entities.add({ id, ...make() });
  looks.set(entity, look);
  return entity;
}

function pins(viewer: Cesium.Viewer, wanted: Set<string>, list: Pin[]) {
  for (const pin of list) {
    const text = `${pin.category ? `[${pin.category}] ` : ''}${short(pin.note)} · ${pin.createdByName}`;
    const entity = keep(viewer, wanted, `pin:${pin.id}`, text, () => ({
      position: at(pin),
      point: dot(PIN_COLOR, 14),
      label: label(text, -14),
    }));
    drawn.set(entity, { kind: 'pin', freshness: null, selected: false, status: null });
  }
}

function areas(viewer: Cesium.Viewer, wanted: Set<string>, list: Area[]) {
  for (const area of list) {
    const status = areaStatus(area);
    const current = status === 'current';
    const text = current ? short(area.label) : `REPLACED: ${short(area.label)}`;
    const points = () => ring(area).map(at);
    const entity = keep(viewer, wanted, `area:${area.id}`, `${status}|${text}`, () => ({
      position: at(areaCentre(area)),
      label: label(text, 0),
      polyline: {
        positions: points(),
        clampToGround: true,
        width: current ? 4 : 2,
        material: current ? AREA_COLOR : new Cesium.PolylineDashMaterialProperty({ color: REPLACED_COLOR, dashLength: 12 }),
      },
      polygon: current ? { hierarchy: new Cesium.PolygonHierarchy(points()), material: AREA_COLOR.withAlpha(0.22) } : undefined,
    }));
    drawn.set(entity, { kind: 'area', freshness: null, selected: false, status });
  }
}

function people(viewer: Cesium.Viewer, wanted: Set<string>, list: Participant[]) {
  const { now, status } = useClock.getState();
  for (const p of list) {
    if (p.presence === 'left' || !p.location) continue;
    const freshness = participantFreshness(p, now, status === 'connected');
    const age = now - Date.parse(p.location.at);
    const text =
      freshness === 'live' ? p.name : `${p.name} · ${FRESHNESS_LABEL[freshness].toUpperCase()} · ${agoText(age)}`;
    // Old positions are drawn hollow and faded, not just recoloured.
    const old = freshness === 'stale' || freshness === 'disconnected';
    const entity = keep(viewer, wanted, `person:${p.id}`, `${freshness}`, () => ({
      position: at(p.location!),
      point: { ...dot(PERSON_COLOR[freshness].withAlpha(old ? 0.35 : 1), 13), outlineColor: PERSON_COLOR[freshness] },
      label: label(text, -12),
    }));
    entity.position = new Cesium.ConstantPositionProperty(at(p.location));
    entity.label!.text = new Cesium.ConstantProperty(text);
    drawn.set(entity, { kind: 'participant', freshness, selected: false, status: p.presence });
  }
}

export function syncShared(viewer: Cesium.Viewer): void {
  const state = useIncidentStore.getState();
  const wanted = new Set<string>();
  areas(viewer, wanted, state.areas);
  pins(viewer, wanted, state.pins);
  people(viewer, wanted, state.participants);
  const here = state.incident?.status === 'active' ? state.incident.location : null;
  if (here) {
    const entity = keep(viewer, wanted, 'incident:here', `${here.lat},${here.lon}`, () => ({
      position: at(here),
      point: { ...dot(css('#ffd500'), 20), outlineColor: Cesium.Color.BLACK, outlineWidth: 3 },
      label: label('INCIDENT', -18),
    }));
    drawn.set(entity, { kind: 'incident', freshness: null, selected: false, status: null });
  }
  // The corners already tapped while drawing an area.
  if (state.mode?.kind === 'area') {
    state.mode.points.forEach((p, i) => {
      keep(viewer, wanted, `draw:${i}`, `${p.lat},${p.lon}`, () => ({ position: at(p), point: dot(AREA_COLOR, 10) }));
    });
  }
  for (const entity of viewer.entities.values.slice()) {
    const id = String(entity.id);
    if (isShared(id) && !wanted.has(id)) viewer.entities.remove(entity);
  }
}
