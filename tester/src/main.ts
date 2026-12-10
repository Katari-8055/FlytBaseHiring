/** npm run qa: checks the app is ready, runs every scenario, writes the report. */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config, freshness, limits } from './config';
import { record } from './evidence/recorder';
import { faults } from './faults/control';
import { ready, reset } from './harness/reset';
import { TimeoutError } from './harness/wait';
import { judge } from './judge';
import { write, type Attempt, type Report, type Result } from './report/report';
import { Context, Stop } from './scenarios/context';
import { scenarios } from './scenarios/registry';
import type { Scenario, World } from './scenarios/types';
import { get } from './truth/api';
import { Feed } from './truth/feed';
import { launch } from './users/browser';

const args = process.argv.slice(2);
const quick = args.includes('--quick') || limits.soakMinutes === 0;
const only = args.find((a) => a.startsWith('--only='))?.slice('--only='.length).split(',');
const root = process.env.QA_OUT ?? join(dirname(fileURLToPath(import.meta.url)), '..', 'results', new Date().toISOString().replace(/[:.]/g, '-'));

async function attempt(world: World, scenario: Scenario, n: number): Promise<Attempt & { checks: number }> {
  const started = Date.now();
  const t = new Context(world, n > 1);
  let error: unknown = null;
  try {
    await reset(world.feed);
    await scenario.run(t);
  } catch (e) {
    if (!(e instanceof Stop)) error = e;
  }
  const pageErrors = t.users.flatMap((u) => u.pageErrors.map((m) => `${u.name}: ${m}`));
  if (t.users.length) t.check('no uncaught errors in any page', pageErrors.length === 0, 'none', pageErrors.slice(0, 5));
  const failed = t.checks.filter((c) => !c.ok);
  const reason = error ? String((error as Error).message ?? error).split('\n').slice(0, 3).join(' ') : (t.unsure.join('; ') || null);
  let status: Attempt['status'] = 'PASSED';
  let cause: Attempt['cause'] = null;
  if (failed.length) [status, cause] = ['FAILED', 'product bug'];
  else if (error) {
    const timedOut = error instanceof TimeoutError || (error as Error).name === 'TimeoutError';
    [status, cause] = ['INCONCLUSIVE', timedOut ? (t.inSetup ? 'environment failure' : 'inconclusive') : 'test-infrastructure failure'];
  } else if (t.unsure.length || t.checks.length === 0) [status, cause] = ['INCONCLUSIVE', 'inconclusive'];
  let evidence: string | null = null;
  if (status !== 'PASSED') {
    evidence = join(root, scenario.id, `attempt-${n}`);
    await record(evidence, scenario, t, reason);
  }
  await faults.clear().catch(() => undefined);
  await faults.sim('start').catch(() => undefined);
  await t.cleanup();
  return { status, cause, failed, reason, evidence, observed: t.observed, steps: t.steps, seconds: Math.round((Date.now() - started) / 1000), checks: t.checks.length };
}

/** Run again what did not pass: only a failure that repeats is called one. */
async function run(world: World, scenario: Scenario): Promise<Result> {
  const attempts: Attempt[] = [];
  let checks = 0;
  while (attempts.length < limits.attempts) {
    const a = await attempt(world, scenario, attempts.length + 1);
    attempts.push(a);
    checks = Math.max(checks, a.checks);
    if (a.status === 'PASSED') break;
    // Two failures of the same check are enough to call it reproducible.
    const repeated = a.failed.some((c) => attempts.slice(0, -1).some((p) => p.failed.some((f) => f.name === c.name)));
    if (repeated) break;
  }
  const passed = attempts.some((a) => a.status === 'PASSED');
  const flaky = passed && attempts.length > 1;
  const failedAttempts = attempts.filter((a) => a.status === 'FAILED');
  let status: Result['status'] = 'PASSED';
  let cause: Result['cause'] = null;
  if (flaky) [status, cause] = ['INCONCLUSIVE', 'inconclusive'];
  else if (!passed && failedAttempts.length >= 2) [status, cause] = ['FAILED', 'product bug'];
  else if (!passed) [status, cause] = ['INCONCLUSIVE', attempts.at(-1)!.cause];
  // Show the most telling attempt last.
  if (!passed && failedAttempts.length) attempts.push(...attempts.splice(attempts.indexOf(failedAttempts.at(-1)!), 1));
  return { id: scenario.id, level: scenario.level, intent: scenario.intent, status, cause, flaky, checks, attempts };
}

async function main(): Promise<number> {
  const startedAt = new Date().toISOString();
  const began = Date.now();
  mkdirSync(root, { recursive: true });
  const feed = new Feed();
  try {
    await feed.start();
    await faults.clear();
    await faults.sim('start');
    await ready(feed);
    Object.assign(freshness, await get('/api/config/freshness'));
    if (!freshness.drone?.liveMaxMs) throw new Error('the product does not publish its freshness limits');
    const page = await fetch(config.app);
    if (!page.ok) throw new Error(`cockpit answered ${page.status}`);
  } catch (e) {
    console.log(`INCONCLUSIVE: the app is not ready (environment failure): ${(e as Error).message}`);
    feed.stop();
    return 2;
  }
  const browser = await launch();
  const results: Result[] = [];
  const chosen = scenarios.filter((s) => !only || only.includes(s.id));
  for (const scenario of chosen) {
    if (quick && scenario.long) {
      results.push({ id: scenario.id, requirement: scenario.requirement, level: scenario.level, intent: scenario.intent, status: 'NOT RUN', cause: null, flaky: false, checks: 0, attempts: [] });
      continue;
    }
    const result = await run({ browser, feed }, scenario);
    result.requirement = scenario.requirement;
    results.push(result);
    const last = result.attempts.at(-1)!;
    console.log(`${result.status.padEnd(12)} ${result.id}  [${scenario.requirement}] ${scenario.intent}  (${result.checks} checks, ${result.attempts.reduce((s, a) => s + a.seconds, 0)} s${result.flaky ? ', flaky' : ''})`);
    for (const line of last.observed) console.log(`               observed: ${line}`);
    if (result.status !== 'PASSED') {
      for (const c of last.failed.slice(0, 4)) console.log(`               - ${c.name}: ${JSON.stringify(c.actual)?.slice(0, 200)}`);
      if (last.reason) console.log(`               ${result.cause}: ${last.reason.slice(0, 300)}`);
    }
  }
  await browser.close();
  feed.stop();

  const verdict: Report['verdict'] = results.some((r) => r.status === 'FAILED') ? 'UNHEALTHY' : results.some((r) => r.status === 'INCONCLUSIVE') ? 'INCONCLUSIVE' : 'HEALTHY';
  const report: Report = {
    verdict,
    startedAt,
    seconds: Math.round((Date.now() - began) / 1000),
    mode: only ? 'partial' : quick ? 'quick' : 'full',
    ai: { enabled: judge.enabled, calls: judge.calls.length, costUsd: judge.calls.reduce((s, c) => s + c.costUsd, 0) },
    results,
  };
  write(root, report);
  const count = (s: string) => results.filter((r) => r.status === s).length;
  const skipped = count('NOT RUN') ? `, ${count('NOT RUN')} not run` : '';
  console.log(`\n${verdict}: ${count('PASSED')} passed, ${count('FAILED')} failed, ${count('INCONCLUSIVE')} inconclusive${skipped} in ${report.seconds} s`);
  console.log(`Report: ${join(root, 'report.html')}`);
  return verdict === 'HEALTHY' ? 0 : verdict === 'UNHEALTHY' ? 1 : 2;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.log(`INCONCLUSIVE: the tester itself failed (test-infrastructure failure): ${e.stack ?? e}`);
    process.exit(2);
  },
);
