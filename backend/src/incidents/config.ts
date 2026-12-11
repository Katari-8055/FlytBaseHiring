import { INCIDENT_LIMITS } from '@cockpit/protocol';

export const incidentConfig = {
  maxTitleLength: INCIDENT_LIMITS.title,
  maxNameLength: INCIDENT_LIMITS.name,
  maxNoteLength: INCIDENT_LIMITS.pinNote,
  maxMessageLength: INCIDENT_LIMITS.messageText,
  /** clientId, idempotencyKey, pin and message ids, drone ids. */
  maxTokenLength: 100,
  /** How often drone telemetry age is checked for the history. */
  watchEveryMs: 500,
  /** A socket that comes back within this time (page refresh, quick kick) is not recorded as disconnected. */
  disconnectGraceMs: 2000,
  /** A location is written to the record when it moved this far... */
  recordMoveMetres: 10,
  /** ...and not more often than this. */
  recordMoveEveryMs: 3000,
  /** Smaller changes than this count as standing still. */
  stillMetres: 3,
};
