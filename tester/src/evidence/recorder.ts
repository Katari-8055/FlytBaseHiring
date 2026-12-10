/** Keeps what is needed to understand and reproduce anything that did not pass. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../scenarios/context';
import type { Scenario } from '../scenarios/types';
import { apiLog } from '../truth/api';

export async function record(dir: string, scenario: Scenario, t: Context, error: string | null): Promise<void> {
  mkdirSync(dir, { recursive: true });
  for (const user of t.users) {
    await user.page.screenshot({ path: join(dir, `${user.name}.png`), timeout: 10_000 }).catch(() => undefined);
    await user.context.tracing.stop({ path: join(dir, `${user.name}-trace.zip`) }).catch(() => undefined);
  }
  for (const [name, data] of t.attachments) writeFileSync(join(dir, name), data);
  const detail = {
    scenario: scenario.id,
    intent: scenario.intent,
    expected: scenario.expected,
    reproduce: [`Start state: ${scenario.preconditions}`, ...t.steps],
    checks: t.checks,
    unsure: t.unsure,
    notes: t.notes,
    error,
    users: t.users.map((u) => ({ name: u.name, pageErrors: u.pageErrors, console: u.consoleLines.slice(-40), networkFailures: u.networkFailures.slice(-40) })),
    apiCalls: apiLog.slice(-80),
    socketEvents: t.observers.map((o) => ({ incident: o.incidentId, received: o.received.slice(-60) })),
  };
  writeFileSync(join(dir, 'evidence.json'), JSON.stringify(detail, null, 2));
}
