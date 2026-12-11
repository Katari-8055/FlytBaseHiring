/** What one attempt of a scenario can do, and the record of what it saw. */
import { limits } from '../config';
import { observe, until } from '../harness/wait';
import { Observer } from '../truth/observer';
import { launch } from '../users/browser';
import { User, type UserOptions } from '../users/user';
import type { Browser } from 'playwright-core';
import type { Check, World } from './types';

/** Thrown when continuing would be pointless; the failed check is already recorded. */
export class Stop extends Error {}

let counter = 0;
const runTag = Date.now().toString(36);

/** The recurring cast. Each has their own place, so locations can be told apart. */
const people: Record<string, UserOptions> = {
  Ravi: { location: { latitude: 18.5611, longitude: 73.6951 } },
  Priya: { location: { latitude: 18.5616, longitude: 73.6957 } },
  Chief: { phone: true, location: { latitude: 18.5607, longitude: 73.6946 } },
};

export class Context {
  checks: Check[] = [];
  steps: string[] = [];
  notes: string[] = [];
  /** Extra files to keep with the evidence if the attempt does not pass. */
  attachments = new Map<string, Buffer>();
  unsure: string[] = [];
  users: User[] = [];
  observers: Observer[] = [];
  private browsers: Browser[] = [];
  /** Until the scenario's own actions start, a time-out means the environment, not the product. */
  inSetup = true;

  /** What was seen happening, shown in the report even when everything passes. */
  observed: string[] = [];

  constructor(
    readonly world: World,
    private readonly trace = false,
  ) {}

  get feed() {
    return this.world.feed;
  }

  /** A unique text, so each thing can be recognised by its content. */
  token = (what: string) => `${what}-${runTag}-${++counter}`;

  attach = (name: string, data: Buffer) => void this.attachments.set(name, data);

  step(text: string): void {
    this.inSetup = false;
    this.steps.push(text);
  }

  check(name: string, ok: boolean, expected: string, actual: unknown): boolean {
    this.checks.push({ name, ok, expected, actual });
    return ok;
  }

  /** The rule must become true within the time limit. */
  async eventually<T>(name: string, read: () => T | Promise<T>, ok: (v: T) => boolean, expected: string, timeoutMs = limits.settleMs): Promise<boolean> {
    const r = await until(read, ok, timeoutMs);
    return this.check(name, r.ok, expected, r.value);
  }

  /** Same, but there is no point going on if it fails. */
  async must<T>(name: string, read: () => T | Promise<T>, ok: (v: T) => boolean, expected: string, timeoutMs = limits.settleMs): Promise<void> {
    if (!(await this.eventually(name, read, ok, expected, timeoutMs))) throw new Stop(name);
  }

  /** The rule must stay true for the whole watch window. */
  async always<T>(name: string, read: () => T | Promise<T>, ok: (v: T) => boolean, expected: string, forMs = limits.watchMs): Promise<boolean> {
    const r = await observe(read, ok, forMs);
    return this.check(name, r.ok, expected, r.value);
  }

  /**
   * `ownBrowser` for anyone who will be cut off: in Chrome, taking one context offline also affects
   * the other contexts of the same browser.
   */
  async user(name: string, options: UserOptions & { ownBrowser?: boolean } = {}): Promise<User> {
    let browser = this.world.browser;
    if (options.ownBrowser) {
      browser = await launch();
      this.browsers.push(browser);
    }
    const u = await User.open(browser, name, { ...people[name], ...options, trace: this.trace });
    this.users.push(u);
    return u;
  }

  /** The tester joins as one more participant. */
  async observer(inviteToken: string, name = 'Observer'): Promise<Observer> {
    const o = await Observer.join(inviteToken, name);
    this.observers.push(o);
    return o;
  }

  /**
   * A new incident: Ravi starts it on screen, the tester joins through the same link to listen,
   * and the named others join by link.
   */
  async room(others: string[] = [], options: Record<string, UserOptions & { ownBrowser?: boolean }> = {}) {
    const ravi = await this.user('Ravi', options.Ravi);
    const link = await ravi.start(this.token('incident'));
    const token = link.split('/join/')[1];
    const observer = await this.observer(token);
    const users: User[] = [ravi];
    const ids: string[] = [(await ravi.session()).participantId];
    for (const name of others) {
      const user = await this.user(name, options[name]);
      ids.push(await user.join(link, name === 'Priya' ? 'drone_operator' : 'field'));
      users.push(user);
    }
    return { link, token, observer, users, ids, ravi };
  }

  async cleanup(): Promise<void> {
    for (const o of this.observers) o.close();
    for (const u of this.users) await u.close().catch(() => undefined);
    for (const b of this.browsers) await b.close().catch(() => undefined);
  }
}
