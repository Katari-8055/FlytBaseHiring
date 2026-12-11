export const ORG_ID = 'flytbase';

export type FlightStatus = 'standby' | 'taking_off' | 'in_flight' | 'landing';

export type DroneAttribute =
  | 'heartbeat'
  | 'global_position'
  | 'attitude'
  | 'battery'
  | 'flight_status'
  | 'alerts'
  | 'video';

export type DockAttribute = 'heartbeat' | 'dock';

export type TelemetryAttribute = DroneAttribute | DockAttribute;

export const DRONE_ATTRIBUTES: DroneAttribute[] = [
  'heartbeat',
  'global_position',
  'attitude',
  'battery',
  'flight_status',
  'alerts',
  'video',
];

export const DOCK_ATTRIBUTES: DockAttribute[] = ['heartbeat', 'dock'];

export function topic(orgId: string, deviceId: string, attribute: TelemetryAttribute): string {
  return `${orgId}/${deviceId}/telemetry/${attribute}`;
}

export interface ParsedTopic {
  orgId: string;
  deviceId: string;
  attribute: TelemetryAttribute;
}

export function parseTopic(t: string): ParsedTopic | null {
  const parts = t.split('/');
  if (parts.length !== 4 || parts[2] !== 'telemetry') return null;
  return { orgId: parts[0], deviceId: parts[1], attribute: parts[3] as TelemetryAttribute };
}

export interface HeartbeatPayload {
  connected: boolean;
  system_time: number;
  device_heartbeat_timestamp: number;
}

export interface GlobalPositionPayload {
  position: {
    latitude: number;
    longitude: number;
    height: number;
    elevation: number;
    gps_satellites: number;
  };
  speed: { horizontal: number; vertical: number };
  home_position: { latitude: number; longitude: number; distance: number };
  timestamp: number;
}

export interface AttitudePayload {
  roll: number;
  pitch: number;
  yaw: number;
}

export interface BatteryPayload {
  percent: number;
  voltage: number;
  temperature: number;
  remaining_flight_time: number;
}

export interface FlightStatusPayload {
  flight_status: FlightStatus;
  mode: 'auto' | 'manual';
  in_air: boolean;
  armed: boolean;
}

export interface AlertPayload {
  level: 'info' | 'warning' | 'error';
  code: string;
  message: string;
  timestamp: number;
}

export interface VideoPayload {
  enabled: boolean;
  url: string | null;
}

export type DockStatus = 'closed' | 'opening' | 'open' | 'closing';

export interface DockPayload {
  status: DockStatus;
  dock_location: { latitude: number; longitude: number; altitude: number };
  weather: {
    temperature: number;
    humidity: number;
    rainfall: number;
    wind: { speed: number; direction: number };
  };
}

export type CommandType = 'takeoff' | 'land';

export interface Command {
  deviceId: string;
  type: CommandType;
}

export interface CommandAck {
  ok: boolean;
  error?: string;
}

export interface SimControl {
  action: 'start' | 'stop' | 'reset';
  speed?: number;
}

export interface VideoControl {
  action: 'start' | 'stop';
  deviceId?: string;
}

export interface DeviceInfo {
  id: string;
  type: 'drone' | 'dock';
  name: string;
  dockId?: string;
  droneId?: string;
}

export interface DroneSnapshot {
  id: string;
  status: FlightStatus;
  latitude: number;
  longitude: number;
  height: number;
  heading: number;
  battery: number;
}

export interface SimSnapshot {
  running: boolean;
  speed: number;
  tick: number;
  drones: Record<string, DroneSnapshot>;
}

export const DEVICES_TOPIC = 'devices';

/** Retained list of the telemetry attributes a device has ever sent, so unknown ones get subscribed too. */
export function attributesTopic(orgId: string, deviceId: string): string {
  return `${orgId}/${deviceId}/meta/attributes`;
}

export interface AddDroneRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

export interface PublishMessage {
  topic: string;
  payload: unknown;
}

export const CLIENT_EVENTS = {
  SUBSCRIBE: 'Subscribe',
  UNSUBSCRIBE: 'Unsubscribe',
  COMMAND: 'command',
} as const;

export const SIM_EVENTS = {
  PUBLISH: 'publish',
} as const;

export type FaultKind =
  | 'socket-kick'
  | 'socket-refuse'
  | 'socket-delay'
  | 'socket-drop'
  | 'sim-offline'
  | 'video-freeze'
  | 'video-stutter'
  | 'video-degrade'
  | 'video-flicker';

export const FAULT_KINDS: FaultKind[] = [
  'socket-kick',
  'socket-refuse',
  'socket-delay',
  'socket-drop',
  'sim-offline',
  'video-freeze',
  'video-stutter',
  'video-degrade',
  'video-flicker',
];

export interface FaultRequest {
  kind: FaultKind;
  /** Video faults and socket-drop: one device, or every device when omitted. */
  deviceId?: string;
  /** How long the fault stays active. Omitted = until cleared (kick is instantaneous). */
  seconds?: number;
  /** socket-delay: milliseconds; socket-drop: percent 0..100; video-flicker: restart period in seconds. */
  value?: number;
}

export interface ActiveFault {
  kind: FaultKind;
  deviceId?: string;
  /** Epoch ms when it clears itself, or null when it stays until cleared. */
  until: number | null;
  value?: number;
}

// ---------------------------------------------------------------------------
// Freshness: every piece of live information is in exactly one of these states.
// ---------------------------------------------------------------------------

export type Freshness = 'live' | 'delayed' | 'stale' | 'disconnected' | 'unavailable';

export interface FreshnessLimits {
  liveMaxMs: number;
  delayedMaxMs: number;
  staleMaxMs: number;
}

export interface FreshnessConfig {
  drone: FreshnessLimits;
  video: FreshnessLimits;
  participant: FreshnessLimits;
  tickMs: number;
  locationSendMs: number;
}

export { FRESHNESS_CONFIG } from './freshness-config.js';

/**
 * `ageMs` null = this source never gave anything (unavailable).
 * `connected` false = the source or the viewer has lost connection.
 */
export function freshnessFromAge(ageMs: number | null, limits: FreshnessLimits, connected = true): Freshness {
  if (!connected) return 'disconnected';
  if (ageMs === null) return 'unavailable';
  if (ageMs <= limits.liveMaxMs) return 'live';
  if (ageMs <= limits.delayedMaxMs) return 'delayed';
  if (ageMs <= limits.staleMaxMs) return 'stale';
  return 'disconnected';
}

// ---------------------------------------------------------------------------
// Incidents
// ---------------------------------------------------------------------------

export type IncidentStatus = 'active' | 'ended';

export const ROLES = ['owner', 'drone_operator', 'field', 'remote', 'reviewer'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Incident owner',
  drone_operator: 'Drone operator',
  field: 'Field participant',
  remote: 'Remote participant',
  reviewer: 'Reviewer',
};

export type Presence = 'connected' | 'disconnected' | 'left';

export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface ParticipantLocation extends GeoPoint {
  accuracy: number | null;
  /** 'simulated' when the browser gives no real position. */
  source: 'device' | 'simulated';
  /** Server time of the last update. */
  at: string;
  /** Server time of the last update that moved more than a few metres. */
  movedAt: string;
}

export interface IncidentLocation extends GeoPoint {
  setByName: string;
  at: string;
}

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  /** ISO time. */
  createdAt: string;
  endedAt: string | null;
  createdByName: string;
  location: IncidentLocation | null;
}

/** What members may know about a person. Secret keys are never in here. */
export interface Participant {
  id: string;
  name: string;
  role: Role;
  joinedAt: string;
  leftAt: string | null;
  presence: Presence;
  /** When presence last changed. */
  presenceAt: string;
  location: ParticipantLocation | null;
}

export const INCIDENT_LIMITS = {
  title: 80,
  name: 40,
  pinNote: 80,
  messageText: 500,
  areaPoints: 20,
  areaRadiusM: 5000,
  requestText: 200,
  /** Characters of a data: URL, about 150 KB of picture. */
  photoChars: 200_000,
};

export const PHOTO_PATTERN = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

export const PIN_CATEGORIES = ['hazard', 'casualty', 'access', 'info'] as const;
export type PinCategory = (typeof PIN_CATEGORIES)[number];

/** What something shared referred to at the moment it was shared (FR-4.4). */
export interface SharedContext {
  incidentLocation: GeoPoint | null;
  authorLocation: GeoPoint | null;
  dronePosition: GeoPoint | null;
}

interface Shared {
  /** Chosen by the client; also the idempotency key. */
  id: string;
  droneId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  context: SharedContext;
}

export interface Pin extends Shared, GeoPoint {
  photo: string | null;
  note: string;
  category: PinCategory | null;
}

export type AreaShape =
  | { shape: 'circle'; center: GeoPoint; radiusM: number }
  | { shape: 'polygon'; points: GeoPoint[] };

export type AreaStatus = 'current' | 'replaced';

export type Area = Shared &
  AreaShape & {
    label: string;
    version: number;
    replacesId: string | null;
    replacedById: string | null;
    status: AreaStatus;
  };

export interface ChatMessage {
  /** Chosen by the client; also the idempotency key. */
  id: string;
  from: string;
  fromName: string;
  /** 'everyone', or the participant ids that may read it besides the sender. */
  to: 'everyone' | string[];
  text: string;
  droneId: string | null;
  at: string;
  context: SharedContext;
  /** Must be acknowledged by each person it is for. */
  urgent: boolean;
  /** Recipients whose device has confirmed it got the message. */
  deliveredTo: string[];
  /** Recipients who pressed "Got it" on an urgent message. */
  acknowledgedBy: string[];
}

export type RequestStatus = 'open' | 'accepted' | 'done' | 'declined';

/** Something asked of the drone team, tied to a place or a drone. */
export interface DroneRequest {
  id: string;
  text: string;
  droneId: string | null;
  place: GeoPoint | null;
  status: RequestStatus;
  createdBy: string;
  createdByName: string;
  createdAt: string;
  handledByName: string | null;
  updatedAt: string;
  context: SharedContext;
}

/** A warning raised when a telemetry value crosses a limit. Any field can be named. */
export interface WarningRule {
  code: string;
  /** "<attribute>.<field>", for example "battery.percent". */
  path: string;
  below?: number;
  above?: number;
  level: 'warning' | 'critical';
  message: string;
}

export const WARNING_RULES: WarningRule[] = [
  { code: 'BATTERY_LOW', path: 'battery.percent', below: 30, level: 'warning', message: 'Battery low' },
  { code: 'BATTERY_CRITICAL', path: 'battery.percent', below: 15, level: 'critical', message: 'Battery critical' },
];

/** The rules that the latest payloads (by attribute) break. Missing or odd values break none. */
export function brokenRules(data: Record<string, unknown>, rules: WarningRule[] = WARNING_RULES): WarningRule[] {
  return rules.filter((rule) => {
    const value = rule.path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], data);
    if (typeof value !== 'number') return false;
    return (rule.below !== undefined && value < rule.below) || (rule.above !== undefined && value > rule.above);
  });
}

interface IncidentEventBase {
  id: string;
  /** Per incident: starts at 1, increases by 1. */
  seq: number;
  /** Participant id, or null when the actor is not a participant. */
  actorId: string | null;
  actorName: string;
  /** ISO time. */
  at: string;
}

export type IncidentEventBody =
  | { type: 'incident_started'; payload: { title: string } }
  | { type: 'incident_ended'; payload: { endedAt: string } }
  | { type: 'incident_location'; payload: { location: IncidentLocation } }
  | { type: 'participant_joined'; payload: { participant: Participant } }
  | { type: 'participant_left'; payload: { participantId: string } }
  | { type: 'participant_presence'; payload: { participantId: string; presence: Presence } }
  | { type: 'participant_location'; payload: { participantId: string; location: ParticipantLocation } }
  | { type: 'pin_added'; payload: { pin: Pin } }
  | { type: 'area_added'; payload: { area: Area } }
  | { type: 'message_sent'; payload: { message: ChatMessage } }
  /** Carries who the message was for, so it is hidden from everyone else like the message itself. */
  | { type: 'message_acknowledged'; payload: { messageId: string; participantId: string; from: string; to: 'everyone' | string[] } }
  | { type: 'request_added'; payload: { request: DroneRequest } }
  | { type: 'request_updated'; payload: { request: DroneRequest } }
  /** Recorded by the backend when the age of a drone's telemetry crosses a limit. */
  | { type: 'drone_freshness'; payload: { droneId: string; freshness: Freshness; lastDataAt: string } }
  | { type: 'drone_flight'; payload: { droneId: string; status: string; previous: string } }
  | { type: 'drone_alert'; payload: { droneId: string; level: string; code: string; message: string } }
  /** Something done to the simulation: fault injected or cleared, drone added, video switched. */
  | { type: 'sim_event'; payload: { what: string; droneId: string | null } }
  /** Stands in for an event this participant may not see, so their seq has no gaps. */
  | { type: 'hidden'; payload: Record<string, never> };

export type IncidentEvent = IncidentEventBase & IncidentEventBody;

export interface IncidentSnapshot {
  incident: Incident;
  /** Includes people who left (presence 'left'). */
  participants: Participant[];
  events: IncidentEvent[];
  pins: Pin[];
  areas: Area[];
  /** Only the messages the viewer may read. */
  messages: ChatMessage[];
  requests: DroneRequest[];
  lastSeq: number;
}

/** GET /api/incidents/:id/events?afterSeq=N */
export interface IncidentEventsResponse {
  incident: Incident;
  events: IncidentEvent[];
  lastSeq: number;
}

export type IncidentRefusal = 'unknown_incident' | 'bad_key' | 'ended';

/** What the server sends on a participant's private topic. */
export type IncidentMessage =
  | { kind: 'snapshot'; snapshot: IncidentSnapshot }
  | { kind: 'event'; event: IncidentEvent }
  /** Frequent position updates; not part of the numbered record. */
  | { kind: 'location'; participantId: string; location: ParticipantLocation }
  /** Someone's device has the message; not part of the numbered record. */
  | { kind: 'delivered'; messageId: string; participantId: string }
  | { kind: 'refused'; reason: IncidentRefusal };

// Requests and responses

export interface CreateIncidentRequest {
  title: string;
  createdByName: string;
  idempotencyKey: string;
}

export interface CreateIncidentResponse {
  incident: Incident;
  /** Secret: only the owner may end the incident and read its record. */
  ownerKey: string;
  /** Goes into the invite link /join/<token>. */
  inviteToken: string;
}

export interface InviteInfo {
  incident: { id: string; title: string };
}

export interface JoinIncidentRequest {
  name: string;
  role: Role;
  /** One per browser tab. Secret: it can fetch back this participant's key. */
  clientId: string;
  idempotencyKey: string;
}

export interface JoinIncidentResponse {
  incidentId: string;
  participant: Participant;
  /** Secret. Proves who is acting; sent in PARTICIPANT_KEY_HEADER and in Subscribe. */
  key: string;
}

export interface CreatePinRequest {
  id: string;
  participantId: string;
  lat: number;
  lon: number;
  note: string;
  category?: PinCategory;
  droneId?: string;
  /** A small picture as a data: URL. */
  photo?: string;
}

export type CreateAreaRequest = AreaShape & {
  id: string;
  participantId: string;
  label: string;
  droneId?: string;
  replacesId?: string;
};

export interface SendMessageRequest {
  id: string;
  from: string;
  to: 'everyone' | string[];
  text: string;
  droneId?: string;
  urgent?: boolean;
}

export interface ReceiptRequest {
  participantId: string;
  kind: 'delivered' | 'acknowledged';
}

export interface CreateDroneRequest {
  id: string;
  participantId: string;
  text: string;
  droneId?: string;
  lat?: number;
  lon?: number;
}

export interface UpdateDroneRequest {
  participantId: string;
  status: RequestStatus;
}

export interface LocationRequest extends GeoPoint {
  participantId: string;
  accuracy?: number;
  source?: 'device' | 'simulated';
}

export const PARTICIPANT_KEY_HEADER = 'x-participant-key';
export const OWNER_KEY_HEADER = 'x-owner-key';

export interface SubscribeMessage {
  topic: string;
  /** Only for participant topics. */
  key?: string;
}

export function participantTopic(orgId: string, incidentId: string, participantId: string): string {
  return `${orgId}/incident/${incidentId}/participant/${participantId}`;
}

/** True for any topic in the incident space; these always need a key check. */
export function isIncidentTopic(t: string): boolean {
  return t.split('/')[1] === 'incident';
}

export function parseParticipantTopic(t: string): { orgId: string; incidentId: string; participantId: string } | null {
  const parts = t.split('/');
  if (parts.length !== 5 || parts[1] !== 'incident' || parts[3] !== 'participant') return null;
  return { orgId: parts[0], incidentId: parts[2], participantId: parts[4] };
}

/** Distance in metres between two points (good enough for a few kilometres). */
export function metresBetween(a: GeoPoint, b: GeoPoint): number {
  const toRad = Math.PI / 180;
  const x = (b.lon - a.lon) * toRad * Math.cos(((a.lat + b.lat) / 2) * toRad);
  const y = (b.lat - a.lat) * toRad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

/** Switchable test defects (BUGS="a,b"). None are on by default. */
export type BugName =
  | 'double_join'
  | 'early_success'
  | 'wrong_drone_data'
  | 'video_mismatch'
  | 'frozen_live'
  | 'stale_looks_live'
  | 'pin_twice'
  | 'reconnect_dupes'
  | 'history_order'
  | 'dm_leak'
  | 'ended_still_open'
  | 'record_editable'
  | 'history_missing'
  | 'old_area_current'
  | 'ghost_presence'
  | 'non_owner_end'
  | 'receipt_early'
  | 'request_stuck'
  | 'warning_hidden'
  | 'slow_keeps_video'
  | 'photo_dropped'
  | 'summary_outdated';
