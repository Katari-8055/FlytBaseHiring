export const incidentUiConfig = {
  /** How often the list of incidents is refreshed while you are not inside one. */
  listPollMs: 2000,
  /** A request with no answer after this long counts as failed and can be retried. */
  requestTimeoutMs: 10000,
  /** On screens this narrow the chat starts folded, so it does not cover the map and video. */
  chatClosedBelowPx: 800,
};
