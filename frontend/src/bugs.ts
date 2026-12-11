import type { BugName } from '@cockpit/protocol';
import { config } from './config';

/** Is this switchable defect on? Never log the answer or put it on the screen. */
export const bug = (name: BugName): boolean => config.bugs.split(',').some((flag) => flag.trim() === name);
