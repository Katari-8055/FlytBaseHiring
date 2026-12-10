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
// Incidents
// ---------------------------------------------------------------------------

export type IncidentStatus = 'active' | 'ended';

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  /** ISO time. */
  createdAt: string;
  endedAt: string | null;
  createdByName: string;
}

/** What everyone may know about a person. The secret key and clientId are never in here. */
export interface Participant {
  id: string;
  name: string;
  joinedAt: string;
  leftAt: string | null;
}

export const INCIDENT_LIMITS = {
  title: 80,
  name: 40,
  pinNote: 80,
  messageText: 500,
};

/** Telemetry this old or younger is live; up to staleMaxMs it is stale; older is lost. */
export const FRESHNESS_LIMITS = { liveMaxMs: 3000, staleMaxMs: 10000 };
export type DroneFreshness = 'live' | 'stale' | 'lost';

export const PIN_CATEGORIES = ['hazard', 'casualty', 'access', 'info'] as const;
export type PinCategory = (typeof PIN_CATEGORIES)[number];

export interface Pin {
  /** Chosen by the client; also the idempotency key. */
  id: string;
  lat: number;
  lon: number;
  note: string;
  category: PinCategory | null;
  droneId: string | null;
  createdBy: string;
  createdByName: string;
  createdAt: string;
}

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
}

export interface CreatePinRequest {
  id: string;
  lat: number;
  lon: number;
  note: string;
  category?: PinCategory;
  droneId?: string;
  participantId: string;
}

export interface SendMessageRequest {
  id: string;
  from: string;
  to: 'everyone' | string[];
  text: string;
  droneId?: string;
}

/** GET /api/incidents/:id/events?afterSeq=N */
export interface IncidentEventsResponse {
  incident: Incident;
  events: IncidentEvent[];
  lastSeq: number;
}

interface IncidentEventBase {
  id: string;
  /** Per incident: starts at 1, increases by 1. */
  seq: number;
  /** Participant id, or null when the actor is not a participant (starting an incident). */
  actorId: string | null;
  actorName: string;
  /** ISO time. */
  at: string;
}

export type IncidentEventBody =
  | { type: 'incident_started'; payload: { title: string } }
  | { type: 'participant_joined'; payload: { participant: Participant } }
  | { type: 'participant_left'; payload: { participantId: string } }
  | { type: 'incident_ended'; payload: { endedAt: string } }
  | { type: 'pin_added'; payload: { pin: Pin } }
  | { type: 'message_sent'; payload: { message: ChatMessage } }
  /** Recorded by the backend when the age of a drone's telemetry crosses a limit. */
  | { type: 'drone_freshness'; payload: { droneId: string; freshness: DroneFreshness; lastDataAt: string } }
  /** Stands in for an event this participant may not see, so their seq has no gaps. */
  | { type: 'hidden'; payload: Record<string, never> };

export type IncidentEvent = IncidentEventBase & IncidentEventBody;

export interface IncidentSnapshot {
  incident: Incident;
  /** Includes people who left (leftAt set). */
  participants: Participant[];
  events: IncidentEvent[];
  pins: Pin[];
  /** Only the messages the viewer may read. */
  messages: ChatMessage[];
  lastSeq: number;
}

export interface IncidentSummary extends Incident {
  participantCount: number;
}

export type IncidentRefusal = 'unknown_incident' | 'bad_key';

/** What the server sends on a participant's private topic. */
export type IncidentMessage =
  | { kind: 'snapshot'; snapshot: IncidentSnapshot }
  | { kind: 'event'; event: IncidentEvent }
  | { kind: 'refused'; reason: IncidentRefusal };

export interface CreateIncidentRequest {
  title: string;
  createdByName: string;
  idempotencyKey?: string;
}

export interface JoinIncidentRequest {
  name: string;
  /** One per browser tab. Secret: it can fetch back this participant's key. */
  clientId: string;
  idempotencyKey: string;
}

export interface JoinIncidentResponse {
  participant: Participant;
  /** Secret. Proves who is acting; sent in PARTICIPANT_KEY_HEADER and in Subscribe. */
  key: string;
}

export interface ParticipantActionRequest {
  participantId: string;
}

export const PARTICIPANT_KEY_HEADER = 'x-participant-key';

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
  | 'ended_mutation'
  | 'history_missing';
