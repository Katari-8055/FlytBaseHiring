/** What one attempt of a scenario can do, and the record of what it saw. */
import { limits } from '../config';
import { observe, until } from '../harness/wait';
import { Observer } from '../truth/observer';
import { User } from '../users/user';
import type { Check, World } from './types';

/** Thrown when continuing would be pointless; the failed check is already recorded. */
export class Stop extends Error {}

let counter = 0;
const runTag = Date.now().toString(36);

export class Context {
  checks: Check[] = [];
  steps: string[] = [];
  notes: string[] = [];
  /** Extra files to keep with the evidence if the attempt does not pass. */
  attachments = new Map<string, Buffer>();
  unsure: string[] = [];
  users: User[] = [];
  observers: Observer[] = [];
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

  async observer(): Promise<Observer> {
    const o = await Observer.create(this.token('qa'));
    this.observers.push(o);
    return o;
  }

  async user(name: string): Promise<User> {
    const u = await User.open(this.world.browser, name, this.trace);
    this.users.push(u);
    return u;
  }

  /** A new incident with these people already inside. */
  async room(...names: string[]): Promise<{ observer: Observer; users: User[]; ids: string[] }> {
    const observer = await this.observer();
    const users: User[] = [];
    const ids: string[] = [];
    for (const name of names) {
      const user = await this.user(name);
      ids.push(await user.join(observer.incidentId));
      users.push(user);
    }
    return { observer, users, ids };
  }

  async cleanup(): Promise<void> {
    for (const u of this.users) await u.close().catch(() => undefined);
    for (const o of this.observers) await o.close().catch(() => undefined);
  }
}
