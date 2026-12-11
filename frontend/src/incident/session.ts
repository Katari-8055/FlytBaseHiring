/** What this tab remembers. sessionStorage only: keys must never reach the DOM, logs or URLs. */
export interface IncidentSession {
  incidentId: string;
  participantId: string;
  key: string;
  /** Set for the person who started the incident: ends it and reads the record. */
  ownerKey?: string;
  /** The invite token this tab used or created, so the link can be shown again. */
  inviteToken: string;
}

/** Incidents this tab started, so their record can be opened later. */
export interface OwnedIncident {
  incidentId: string;
  title: string;
  ownerKey: string;
  /** So the owner can get back in after leaving. */
  inviteToken: string;
}

const SESSION = 'incident.session';
const CLIENT_ID = 'incident.clientId';
const OWNED = 'incident.owned';

/** Random id. Uses getRandomValues so it also works on plain http from another machine. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getClientId(): string {
  let id = sessionStorage.getItem(CLIENT_ID);
  if (!id) {
    id = newId();
    sessionStorage.setItem(CLIENT_ID, id);
  }
  return id;
}

function read<T>(name: string, fallback: T): T {
  try {
    return (JSON.parse(sessionStorage.getItem(name) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

export function loadSession(): IncidentSession | null {
  const s = read<IncidentSession | null>(SESSION, null);
  return s?.incidentId && s.participantId && s.key ? s : null;
}

export function saveSession(session: IncidentSession | null): void {
  if (session) sessionStorage.setItem(SESSION, JSON.stringify(session));
  else sessionStorage.removeItem(SESSION);
}

export const ownedIncidents = (): OwnedIncident[] => read<OwnedIncident[]>(OWNED, []);

export function rememberOwned(owned: OwnedIncident): void {
  const others = ownedIncidents().filter((o) => o.incidentId !== owned.incidentId);
  sessionStorage.setItem(OWNED, JSON.stringify([...others, owned]));
}

export const inviteLink = (token: string): string => `${window.location.origin}/join/${token}`;
export const reviewLink = (token: string): string => `${window.location.origin}/review/${token}`;
