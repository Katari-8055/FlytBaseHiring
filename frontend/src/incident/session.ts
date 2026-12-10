/** What this tab remembers. sessionStorage only: the key must never reach the DOM, logs or URLs. */
export interface IncidentSession {
  incidentId: string;
  participantId: string;
  key: string;
}

const SESSION = 'incident.session';
const CLIENT_ID = 'incident.clientId';
const PAST_KEYS = 'incident.keys';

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

export function loadSession(): IncidentSession | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION) ?? 'null') as IncidentSession | null;
    return s?.incidentId && s.participantId && s.key ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(session: IncidentSession | null): void {
  if (!session) {
    sessionStorage.removeItem(SESSION);
    return;
  }
  sessionStorage.setItem(SESSION, JSON.stringify(session));
  sessionStorage.setItem(PAST_KEYS, JSON.stringify({ ...pastKeys(), [session.incidentId]: session.key }));
}

function pastKeys(): Record<string, string> {
  try {
    return (JSON.parse(sessionStorage.getItem(PAST_KEYS) ?? '{}') as Record<string, string> | null) ?? {};
  } catch {
    return {};
  }
}

/** The last key this tab held for an incident, so private messages can be reviewed later. */
export const reviewKey = (incidentId: string): string | undefined => pastKeys()[incidentId];
