export const incidentUiConfig = {
  /** How often the list of incidents is refreshed while you are not inside one. */
  listPollMs: 2000,
  /** A request with no answer after this long counts as failed and can be retried. */
  requestTimeoutMs: 10000,
  /** On screens this narrow the chat starts folded, so it does not cover the map and video. */
  chatClosedBelowPx: 1000,
  /** Phone layout (see styles.css): the chat has its own tab there, so it starts open. */
  phoneMaxPx: 700,
  /** Wait before asking again for missed events when that request failed. */
  catchUpRetryMs: 2000,
  /** Not connected for this long reads "disconnected" instead of "reconnecting". */
  disconnectedAfterMs: 10000,
};
