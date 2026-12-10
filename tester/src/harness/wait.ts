/** Condition-based waiting. There is no fixed "sleep and hope" anywhere in the tester. */
export class TimeoutError extends Error {}

const tick = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface Waited<T> {
  ok: boolean;
  /** The last value read, passing or not. */
  value: T;
}

/** Reads until `ok(value)` or the time is up. A read that throws counts as "not yet". */
export async function until<T>(read: () => T | Promise<T>, ok: (v: T) => boolean, timeoutMs: number, everyMs = 200): Promise<Waited<T>> {
  const end = Date.now() + timeoutMs;
  let value = undefined as T;
  let error: unknown;
  for (;;) {
    try {
      value = await read();
      error = undefined;
      if (ok(value)) return { ok: true, value };
    } catch (e) {
      error = e;
    }
    if (Date.now() >= end) {
      if (error) throw error;
      return { ok: false, value };
    }
    await tick(everyMs);
  }
}

export async function waitFor<T>(label: string, read: () => T | Promise<T>, ok: (v: T) => boolean, timeoutMs: number): Promise<T> {
  const r = await until(read, ok, timeoutMs);
  if (!r.ok) throw new TimeoutError(`timed out after ${timeoutMs} ms waiting for ${label}; last: ${JSON.stringify(r.value)?.slice(0, 300)}`);
  return r.value;
}

/** Watches for a whole window and stops at the first value that breaks the rule. */
export async function observe<T>(read: () => T | Promise<T>, ok: (v: T) => boolean, forMs: number, everyMs = 250): Promise<Waited<T>> {
  const end = Date.now() + forMs;
  for (;;) {
    const value = await read();
    if (!ok(value)) return { ok: false, value };
    if (Date.now() >= end) return { ok: true, value };
    await tick(everyMs);
  }
}

/** A pause that is part of what a user does (the gap inside a double-click), never a wait for the app. */
export const gesturePause = tick;
