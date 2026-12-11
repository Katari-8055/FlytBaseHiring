import type { BugName } from '@cockpit/protocol';

/** Is this switchable defect on? Never log the answer or return it from a route. */
export const bug = (name: BugName): boolean =>
  (process.env.BUGS ?? '').split(',').some((flag) => flag.trim() === name);
