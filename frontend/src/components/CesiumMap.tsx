import { useEffect, useRef, useState } from 'react';
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import type { DeviceInfo } from '@cockpit/protocol';
import { config, type MapTerrain, type MapTiles } from '../config';
import { useClock } from '../incident/clock';
import { droneForClick, readPosition, telemetryAge } from '../incident/droneView';
import { agoText, freshnessOf, type Freshness } from '../incident/freshness';
import { useIncidentStore } from '../incident/incident.store';
import { useTelemetryStore, type TelemetryState } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { writeMirror, type MirrorItem } from './map-mirror';

const HOME_FLY_HEIGHT_M = 1500;
const PAN_MIN_HEIGHT_M = 400;

/* Cockpit palette (libs/shared/configs/colors.ts) */
const COLOR_TRACK = Cesium.Color.fromCssColorString('#6D8AD3');

/* Cockpit map assets (apps/cockpit/public/assets), copied into public/assets. */
const DOCK_ICON = {
  onlineSelected: 'assets/docks/online-selected-dock.svg',
  onlineUnselected: 'assets/docks/online-unselected-dock.svg',
  offlineSelected: 'assets/docks/offline-selected-dock.svg',
  offlineUnselected: 'assets/docks/offline-unselected-dock.svg',
};
const DRONE_MODEL = { selected: 'assets/models/drone-model.glb', unselected: 'assets/models/unSelected-drone.glb' };
/* DEFAULT_DRONE_MODEL_STYLE in libs/shared/map devices-entities-sytles.ts */
const DRONE_MODEL_STYLE = { minimumPixelSize: 86, maximumScale: 300, scale: 1.0 };
const DOCK_SCALE_BY_DISTANCE = new Cesium.NearFarScalar(500, 0.9, 8000, 0.4);
/* How a drone is drawn when its data is not live: tinted, faded and labelled. */
const DRONE_TINT: Record<Freshness, { color: Cesium.Color; amount: number }> = {
  live: { color: Cesium.Color.WHITE, amount: 0 },
  stale: { color: Cesium.Color.fromCssColorString('#fdb022').withAlpha(0.8), amount: 0.8 },
  lost: { color: Cesium.Color.GRAY.withAlpha(0.45), amount: 0.9 },
};
/* Label text and background: not-live drones get a solid warning chip. */
const LABEL_STYLE: Record<Freshness, { text: Cesium.Color; background: Cesium.Color }> = {
  live: { text: Cesium.Color.WHITE, background: Cesium.Color.fromCssColorString('#496dc8') },
  stale: { text: Cesium.Color.BLACK, background: Cesium.Color.fromCssColorString('#fdb022') },
  lost: { text: Cesium.Color.WHITE, background: Cesium.Color.fromCssColorString('#c62f24') },
};
/** What each drawn entity represents, for the hidden mirror list. */
const drawn = new WeakMap<Cesium.Entity, { kind: MirrorItem['kind']; freshness: Freshness | null; selected: boolean }>();
const PIN_PREFIX = 'pin:';
const PIN_COLOR = Cesium.Color.fromCssColorString('#f16722');
const STALE_AFTER_MS = 5000;
/* Height reference: dotted drop line to the ground plus a height label beside the device. */
const HEIGHT_LINE_MATERIAL = new Cesium.PolylineDashMaterialProperty({
  color: Cesium.Color.WHITE.withAlpha(0.8),
  gapColor: Cesium.Color.TRANSPARENT,
  dashLength: 10,
});
const MIN_HEIGHT_LINE_M = 0.5;
/* Camera pitch for the 2D (top-down) and 3D (oblique) views. */
const PITCH_2D = -Cesium.Math.PI_OVER_TWO;
const PITCH_3D = Cesium.Math.toRadians(-45);
export type MapView = '2d' | '3d';

function dockIcon(online: boolean, selected: boolean): string {
  if (online) return selected ? DOCK_ICON.onlineSelected : DOCK_ICON.onlineUnselected;
  return selected ? DOCK_ICON.offlineSelected : DOCK_ICON.offlineUnselected;
}

function droneOrientation(lon: number, lat: number, alt: number, headingDeg: number): Cesium.Quaternion {
  const position = Cesium.Cartesian3.fromDegrees(lon, lat, alt);
  const hpr = new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(headingDeg), 0, 0);
  return Cesium.Transforms.headingPitchRollQuaternion(position, hpr);
}

function createImageryProvider(kind: MapTiles): Cesium.UrlTemplateImageryProvider {
  if (kind === 'osm') {
    return new Cesium.UrlTemplateImageryProvider({
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      credit: '© OpenStreetMap contributors',
    });
  }
  return new Cesium.UrlTemplateImageryProvider({
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    subdomains: ['0', '1', '2', '3'],
    credit: 'Google',
  });
}

async function applyTerrain(viewer: Cesium.Viewer, kind: MapTerrain): Promise<void> {
  if (kind !== 'world') return;
  try {
    if (config.ionToken) Cesium.Ion.defaultAccessToken = config.ionToken;
    const terrain = await Cesium.createWorldTerrainAsync();
    if (viewer.isDestroyed()) return;
    viewer.scene.terrainProvider = terrain;
    viewer.scene.globe.depthTestAgainstTerrain = true;
    viewer.scene.requestRender();
  } catch (e) {
    // Keep the flat ellipsoid so the map still works offline or without Cesium ion access.
    console.warn('[map] Cesium World Terrain unavailable, using flat terrain', e);
  }
}

/** Ground height (m, ellipsoid) under a point, from the loaded globe tiles; remembers the last value per key. */
function groundHeight(viewer: Cesium.Viewer, cache: Map<string, number>, key: string, lon: number, lat: number): number {
  const h = viewer.scene.globe.getHeight(Cesium.Cartographic.fromDegrees(lon, lat));
  if (h !== undefined && Number.isFinite(h)) cache.set(key, h);
  return cache.get(key) ?? 0;
}

/** Viewer options mirrored from the monorepo's cesium-map-service defaults. */
function viewerOptions(): Cesium.Viewer.ConstructorOptions {
  return {
    animation: false,
    timeline: false,
    homeButton: false,
    infoBox: false,
    sceneModePicker: false,
    navigationHelpButton: false,
    fullscreenButton: false,
    shouldAnimate: false,
    sceneMode: Cesium.SceneMode.SCENE3D,
    selectionIndicator: false,
    useBrowserRecommendedResolution: true,
    baseLayerPicker: false,
    requestRenderMode: true,
    maximumRenderTimeChange: Infinity,
    scene3DOnly: true,
    showRenderLoopErrors: false,
    targetFrameRate: 30,
    geocoder: false,
    orderIndependentTranslucency: false,
    msaaSamples: 1,
    skyAtmosphere: false,
    skyBox: false,
    shadows: false,
    contextOptions: {
      allowTextureFilterAnisotropic: false,
      webgl: { powerPreference: 'high-performance', alpha: false, failIfMajorPerformanceCaveat: false },
    },
    baseLayer: new Cesium.ImageryLayer(createImageryProvider(config.mapTiles)),
  };
}

function tuneScene(viewer: Cesium.Viewer): void {
  const { scene } = viewer;
  scene.terrainProvider = new Cesium.EllipsoidTerrainProvider();
  scene.globe.tileCacheSize = 1000;
  scene.globe.maximumScreenSpaceError = 2;
  scene.highDynamicRange = false;
  scene.fog.enabled = false;
  scene.globe.enableLighting = false;
  scene.globe.showGroundAtmosphere = false;
  if (scene.sun) scene.sun.show = false;
  if (scene.moon) scene.moon.show = false;
  const ctrl = scene.screenSpaceCameraController;
  ctrl.minimumZoomDistance = 20;
  ctrl.maximumZoomDistance = 50000;
  ctrl.enableLook = false;
}

const trackId = (id: string) => `track:${id}`;
const heightLineId = (id: string) => `hline:${id}`;
const heightLabelId = (id: string) => `hlabel:${id}`;
const DERIVED_PREFIXES = ['track:', 'hline:', 'hlabel:'];

/** Device id an entity belongs to (strips track/height-line/height-label prefixes). */
function ownerId(entityId: string): string {
  const prefix = DERIVED_PREFIXES.find((p) => entityId.startsWith(p));
  return prefix ? entityId.slice(prefix.length) : entityId;
}

function formatHeight(m: number): string {
  return `${Math.round(m)} m`;
}

/** Dotted line from `top` straight down to `groundH`, plus a height label beside `top`. Hidden when on the ground. */
function syncHeightReference(
  viewer: Cesium.Viewer,
  deviceId: string,
  lon: number,
  lat: number,
  topH: number,
  groundH: number,
  labelText: string,
): void {
  const line = viewer.entities.getOrCreateEntity(heightLineId(deviceId));
  if (!line.polyline) {
    line.polyline = new Cesium.PolylineGraphics({ width: 1.5, material: HEIGHT_LINE_MATERIAL, arcType: Cesium.ArcType.NONE });
  }
  line.polyline.positions = new Cesium.ConstantProperty(Cesium.Cartesian3.fromDegreesArrayHeights([lon, lat, topH, lon, lat, groundH]));
  line.show = topH - groundH > MIN_HEIGHT_LINE_M;

  const label = viewer.entities.getOrCreateEntity(heightLabelId(deviceId));
  if (!label.label) {
    label.label = new Cesium.LabelGraphics({
      font: '12px Inter, sans-serif',
      fillColor: Cesium.Color.WHITE,
      showBackground: true,
      backgroundColor: Cesium.Color.fromCssColorString('#1e1e20').withAlpha(0.8),
      backgroundPadding: new Cesium.Cartesian2(6, 3),
      horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
      verticalOrigin: Cesium.VerticalOrigin.CENTER,
      pixelOffset: new Cesium.Cartesian2(30, 0),
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    });
  }
  label.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(lon, lat, topH));
  label.label.text = new Cesium.ConstantProperty(labelText);
}

function panToDevice(viewer: Cesium.Viewer, state: TelemetryState, lastSeq: { current: number }, ground: Map<string, number>): void {
  const req = state.panRequest;
  if (!req || req.seq === lastSeq.current) return;
  lastSeq.current = req.seq;
  const dd = state.data[req.deviceId];
  const pos = readPosition(dd?.global_position);
  const dock = dd?.dock?.dock_location;
  const target = pos
    ? { lon: pos.longitude, lat: pos.latitude }
    : dock
      ? { lon: dock.longitude, lat: dock.latitude }
      : null;
  if (!target) return;
  const groundH = groundHeight(viewer, ground, `pan:${req.deviceId}`, target.lon, target.lat);
  const height = Math.max(viewer.camera.positionCartographic.height, groundH + PAN_MIN_HEIGHT_M);
  viewer.camera.flyTo({
    destination: Cesium.Cartesian3.fromDegrees(target.lon, target.lat, height),
    orientation: { heading: 0, pitch: -Cesium.Math.PI_OVER_TWO, roll: 0 },
    duration: 0.8,
  });
}

/** One marker per confirmed pin, keyed by pin id so it can never be drawn twice. */
function syncPins(viewer: Cesium.Viewer): void {
  const pins = useIncidentStore.getState().pins;
  const wanted = new Set(pins.map((p) => PIN_PREFIX + p.id));
  for (const entity of viewer.entities.values.slice()) {
    const id = String(entity.id);
    if (id.startsWith(PIN_PREFIX) && !wanted.has(id)) viewer.entities.remove(entity);
  }
  for (const pin of pins) {
    if (viewer.entities.getById(PIN_PREFIX + pin.id)) continue;
    const short = pin.note.length > 28 ? `${pin.note.slice(0, 27)}…` : pin.note;
    const entity = viewer.entities.add({
      id: PIN_PREFIX + pin.id,
      position: Cesium.Cartesian3.fromDegrees(pin.lon, pin.lat),
      point: {
        pixelSize: 14,
        color: PIN_COLOR,
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
      label: {
        text: `${pin.category ? `[${pin.category}] ` : ''}${short} · ${pin.createdByName}`,
        font: '12px Inter, sans-serif',
        showBackground: true,
        backgroundColor: Cesium.Color.fromCssColorString('#1e1e20').withAlpha(0.85),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        pixelOffset: new Cesium.Cartesian2(0, -14),
        heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    drawn.set(entity, { kind: 'pin', freshness: null, selected: false });
  }
}

/** Where on the ground a click landed. */
function groundAt(viewer: Cesium.Viewer, at: Cesium.Cartesian2): { lat: number; lon: number } | null {
  const ray = viewer.camera.getPickRay(at);
  const point =
    (ray && viewer.scene.globe.pick(ray, viewer.scene)) ?? viewer.camera.pickEllipsoid(at, viewer.scene.globe.ellipsoid);
  if (!point) return null;
  const geo = Cesium.Cartographic.fromCartesian(point);
  return { lat: Cesium.Math.toDegrees(geo.latitude), lon: Cesium.Math.toDegrees(geo.longitude) };
}

function syncEntities(
  viewer: Cesium.Viewer,
  state: TelemetryState,
  flownHome: { current: boolean },
  ground: Map<string, number>,
): void {
  const byId = new Map<string, DeviceInfo>(state.devices.map((d) => [d.id, d]));
  const { now, status: socketStatus } = useClock.getState();
  const connected = socketStatus === 'connected';

  for (const device of state.devices) {
    const dd = state.data[device.id];

    if (device.type === 'dock') {
      const loc = dd?.dock?.dock_location;
      if (!loc) continue;
      const entity = viewer.entities.getOrCreateEntity(device.id);
      // Docks stand on the ground; their reported altitude is shown in the height label.
      const dockGround = groundHeight(viewer, ground, device.id, loc.longitude, loc.latitude);
      entity.position = new Cesium.ConstantPositionProperty(
        Cesium.Cartesian3.fromDegrees(loc.longitude, loc.latitude, dockGround),
      );
      syncHeightReference(viewer, device.id, loc.longitude, loc.latitude, dockGround, dockGround, `${formatHeight(loc.altitude)} ASL`);
      const online = connected && now - (dd?.heartbeat?.device_heartbeat_timestamp ?? 0) < STALE_AFTER_MS;
      const dockSelected = byId.get(device.droneId ?? '')?.id === state.selectedDeviceId;
      drawn.set(entity, { kind: 'dock', freshness: null, selected: dockSelected });
      if (!entity.billboard) {
        entity.billboard = new Cesium.BillboardGraphics({
          width: 44,
          height: 44,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          scaleByDistance: DOCK_SCALE_BY_DISTANCE,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        entity.label = new Cesium.LabelGraphics({
          text: device.name,
          font: '13px Inter, sans-serif',
          fillColor: Cesium.Color.WHITE,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 2,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.TOP,
          pixelOffset: new Cesium.Cartesian2(0, 24),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }
      entity.billboard!.image = new Cesium.ConstantProperty(dockIcon(online, dockSelected));
      if (!flownHome.current) {
        flownHome.current = true;
        viewer.camera.flyTo({
          destination: Cesium.Cartesian3.fromDegrees(loc.longitude, loc.latitude, dockGround + HOME_FLY_HEIGHT_M),
          duration: 1.5,
        });
      }
      continue;
    }

    const pos = readPosition(dd?.global_position);
    if (!pos) {
      // No usable position: show nothing rather than an old marker that looks current.
      viewer.entities.removeById(device.id);
      viewer.entities.removeById(heightLineId(device.id));
      viewer.entities.removeById(heightLabelId(device.id));
      continue;
    }
    const selected = state.selectedDeviceId === device.id;
    const status = dd?.flight_status?.flight_status ?? '';
    const yaw = dd?.attitude?.yaw;
    const heading = typeof yaw === 'number' ? yaw : 0;
    const height = pos.height ?? 0;
    const elevation = pos.elevation ?? height;
    const age = telemetryAge(dd, state.arrivedAt[device.id], now);
    const freshness = freshnessOf(age, connected);
    // Heights are drawn relative to the ground at the take-off point: take-off ASL maps to that ground.
    const home = dd?.global_position?.home_position;
    const homeGround =
      typeof home?.longitude === 'number' && typeof home.latitude === 'number'
        ? groundHeight(viewer, ground, `home:${device.id}`, home.longitude, home.latitude)
        : 0;
    const offset = homeGround - (elevation - height);
    const droneH = elevation + offset;
    const groundBelow = groundHeight(viewer, ground, `below:${device.id}`, pos.longitude, pos.latitude);
    const entity = viewer.entities.getOrCreateEntity(device.id);
    entity.position = new Cesium.ConstantPositionProperty(Cesium.Cartesian3.fromDegrees(pos.longitude, pos.latitude, droneH));
    entity.orientation = new Cesium.ConstantProperty(droneOrientation(pos.longitude, pos.latitude, droneH, heading));
    syncHeightReference(viewer, device.id, pos.longitude, pos.latitude, droneH, groundBelow, formatHeight(height));
    if (!entity.model) {
      entity.model = new Cesium.ModelGraphics({
        scale: DRONE_MODEL_STYLE.scale,
        minimumPixelSize: DRONE_MODEL_STYLE.minimumPixelSize,
        maximumScale: DRONE_MODEL_STYLE.maximumScale,
        heightReference: Cesium.HeightReference.NONE,
      });
      entity.label = new Cesium.LabelGraphics({
        font: '13px Inter, sans-serif',
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 2,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, 28),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    entity.model!.uri = new Cesium.ConstantProperty(selected ? DRONE_MODEL.selected : DRONE_MODEL.unselected);
    const text =
      freshness === 'live'
        ? `${device.name} ${status}`.trim()
        : `${device.name} · ${freshness.toUpperCase()} · ${agoText(age)}`;
    entity.label!.text = new Cesium.ConstantProperty(selected ? `▶ ${text}` : text);
    entity.label!.fillColor = new Cesium.ConstantProperty(LABEL_STYLE[freshness].text);
    entity.label!.style = new Cesium.ConstantProperty(Cesium.LabelStyle.FILL);
    entity.label!.showBackground = new Cesium.ConstantProperty(selected || freshness !== 'live');
    entity.label!.backgroundColor = new Cesium.ConstantProperty(LABEL_STYLE[freshness].background);
    entity.model!.color = new Cesium.ConstantProperty(DRONE_TINT[freshness].color);
    entity.model!.colorBlendMode = new Cesium.ConstantProperty(Cesium.ColorBlendMode.MIX);
    entity.model!.colorBlendAmount = new Cesium.ConstantProperty(DRONE_TINT[freshness].amount);
    drawn.set(entity, { kind: 'drone', freshness, selected });

    const track = state.track[device.id];
    if (track && track.length >= 2) {
      const line = viewer.entities.getOrCreateEntity(trackId(device.id));
      const positions = Cesium.Cartesian3.fromDegreesArrayHeights(track.flatMap(([lon, lat, asl]) => [lon, lat, asl + offset]));
      if (!line.polyline) {
        line.polyline = new Cesium.PolylineGraphics({ width: 2, material: COLOR_TRACK });
      }
      line.polyline.positions = new Cesium.ConstantProperty(positions);
    }
  }

  for (const entity of viewer.entities.values.slice()) {
    const id = String(entity.id);
    if (!id.startsWith(PIN_PREFIX) && !byId.has(ownerId(id))) viewer.entities.remove(entity);
  }
  syncPins(viewer);

  viewer.scene.requestRender();
}

/** Read the drawn markers back from the map. */
function readMarkers(viewer: Cesium.Viewer): MirrorItem[] {
  const items: MirrorItem[] = [];
  for (const entity of viewer.entities.values) {
    const mark = drawn.get(entity);
    const world = entity.position?.getValue(viewer.clock.currentTime);
    if (!mark || !world) continue;
    const geo = Cesium.Cartographic.fromCartesian(world);
    const screen = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, world);
    items.push({
      ...mark,
      id: String(entity.id),
      lat: Cesium.Math.toDegrees(geo.latitude),
      lon: Cesium.Math.toDegrees(geo.longitude),
      label: String(entity.label?.text?.getValue(viewer.clock.currentTime) ?? ''),
      screen: screen ? { x: screen.x, y: screen.y } : null,
    });
  }
  return items;
}

/** Orbit the camera around the point at the centre of the screen to a top-down (2D) or oblique (3D) pitch. */
function setView(viewer: Cesium.Viewer, view: MapView): void {
  const { scene, camera } = viewer;
  const canvas = scene.canvas;
  const centre = new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  const target =
    scene.globe.pick(camera.getPickRay(centre)!, scene) ?? camera.pickEllipsoid(centre, scene.globe.ellipsoid);
  scene.screenSpaceCameraController.enableTilt = view === '3d';
  if (!target) return;
  const range = Math.max(Cesium.Cartesian3.distance(camera.positionWC, target), 200);
  camera.flyToBoundingSphere(new Cesium.BoundingSphere(target, 0), {
    offset: new Cesium.HeadingPitchRange(camera.heading, view === '2d' ? PITCH_2D : PITCH_3D, range),
    duration: 0.8,
  });
}

export function CesiumMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const mirrorRef = useRef<HTMLUListElement>(null);
  const [view, setViewState] = useState<MapView>('3d');

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const viewer = new Cesium.Viewer(container, viewerOptions());
    viewerRef.current = viewer;
    tuneScene(viewer);
    void applyTerrain(viewer, config.mapTerrain);
    const ground = new Map<string, number>();
    const flownHome = { current: false };
    const lastPanSeq = { current: 0 };

    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((movement: Cesium.ScreenSpaceEventHandler.PositionedEvent) => {
      const incidents = useIncidentStore.getState();
      if (incidents.placingPin) {
        const spot = groundAt(viewer, movement.position);
        if (spot) incidents.placePin(spot.lat, spot.lon);
        return;
      }
      // Everything under the pointer: a neighbour's label can lie on top of the icon clicked.
      const hits = viewer.scene
        .drillPick(movement.position, 8)
        .flatMap((p) => (p?.id instanceof Cesium.Entity ? [String(p.id.id)] : []));
      const { devices, select } = useTelemetryStore.getState();
      const droneId = droneForClick(hits, devices);
      if (droneId) select(droneId);
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    const redraw = (state: TelemetryState) => {
      syncEntities(viewer, state, flownHome, ground);
      if (mirrorRef.current) writeMirror(mirrorRef.current, readMarkers(viewer));
    };
    redraw(useTelemetryStore.getState());
    const unsubscribe = useTelemetryStore.subscribe((state) => {
      redraw(state);
      panToDevice(viewer, state, lastPanSeq, ground);
    });
    // Redraw on the clock too, so a drone that goes silent changes its look.
    const unsubscribeClock = useClock.subscribe(() => redraw(useTelemetryStore.getState()));

    const unsubscribePins = useIncidentStore.subscribe((state, previous) => {
      if (state.pins !== previous.pins) redraw(useTelemetryStore.getState());
    });

    return () => {
      unsubscribe();
      unsubscribeClock();
      unsubscribePins();
      handler.destroy();
      viewerRef.current = null;
      viewer.destroy();
    };
  }, []);

  const choose = (next: MapView) => {
    const viewer = viewerRef.current;
    if (!viewer || next === view) return;
    setViewState(next);
    setView(viewer, next);
  };

  return (
    <>
      <div ref={containerRef} className="map-container" data-testid={TESTIDS.mapCanvas} />
      <ul ref={mirrorRef} hidden data-testid={TESTIDS.mapEntities} />
      <div className="map-view-toggle" role="group" aria-label="Map view" data-testid={TESTIDS.mapViewToggle}>
        {(['2d', '3d'] as const).map((v) => (
          <button
            key={v}
            type="button"
            className={v === view ? 'active' : undefined}
            aria-pressed={v === view}
            data-testid={v === '2d' ? TESTIDS.mapView2d : TESTIDS.mapView3d}
            onClick={() => choose(v)}
          >
            {v.toUpperCase()}
          </button>
        ))}
      </div>
    </>
  );
}
