import type { Browser } from 'playwright-core';
import type { Feed } from '../truth/feed';
import type { Observer } from '../truth/observer';
import type { User } from '../users/user';
import type { Context } from './context';

export interface Scenario {
  id: string;
  level: 1 | 2 | 3;
  /** 1 hard check, 2 fault injected, 3 may ask the AI judge. */
  layer: 1 | 2 | 3;
  /** The requirement or moment of section 6 this checks. */
  requirement: string;
  intent: string;
  preconditions: string;
  actions: string;
  expected: string;
  validation: string;
  evidence: string;
  /** Skipped by `qa:quick`, and then reported as not run. */
  long?: boolean;
  run: (t: Context) => Promise<void>;
}

export interface Check {
  name: string;
  ok: boolean;
  expected: string;
  actual: unknown;
}

export interface World {
  browser: Browser;
  feed: Feed;
}

export type { Observer, User };
