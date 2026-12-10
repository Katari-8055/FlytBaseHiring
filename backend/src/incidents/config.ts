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
};
