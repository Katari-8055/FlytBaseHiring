/**
 * Runs the tester against differently configured copies of the app.
 *
 *   node tester/run-matrix.mjs --healthy=3                 three runs with nothing switched on (full)
 *   node tester/run-matrix.mjs --bugs=name:level,name:level  one quick run per name
 *   node tester/run-matrix.mjs --together=name,name,name   one quick run with several on
 *   node tester/run-matrix.mjs --all                       one quick run for every flag listed in docs/bugs.md
 *   add --save to write the table to docs/matrix-results.md
 *
 * Only this runner knows what it switched on. The tester is started without that information:
 * the variables are removed from its environment and its output folder is just "run-01".
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const tsx = join(dirname(createRequire(import.meta.url).resolve('tsx/package.json')), 'dist', 'cli.mjs');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

const runs = [];
/** Flag, level and requirement, from the table in docs/bugs.md. Only this runner reads it. */
const known = [...readFileSync(join(root, 'docs', 'bugs.md'), 'utf8').matchAll(/^\| \d+ \| `([a-z_]+)` \| (\d) \| ([^|]+?) \|/gm)].map((m) => ({ flags: m[1], level: m[2], requirement: m[3] }));
for (let i = 1; i <= Number(arg('healthy') ?? 0); i++) runs.push({ flags: '', level: '-', full: !process.argv.includes('--quick') });
for (const item of (arg('bugs') ?? '').split(',').filter(Boolean)) {
  const [flags, level = '?'] = item.split(':');
  runs.push({ flags, level, full: false });
}
if (arg('together')) for (const group of arg('together').split(';')) runs.push({ flags: group, level: 'mix', full: false });
if (process.argv.includes('--all')) for (const b of known) runs.push({ ...b, full: false });
for (const run of runs) run.requirement ??= known.filter((k) => run.flags.split(',').includes(k.flags)).map((k) => k.requirement).join('; ') || '-';
if (!runs.length) {
  console.log('Nothing to run. See the comment at the top of this file.');
  process.exit(2);
}

const out = join(here, 'results', `matrix-${new Date().toISOString().replace(/[:.]/g, '-')}`);
mkdirSync(out, { recursive: true });

const compose = (args, bugs) =>
  spawnSync('docker', ['compose', '-f', 'docker-compose.yml', ...args], { cwd: root, env: { ...process.env, BUGS: bugs }, encoding: 'utf8' });

async function startApp(flags) {
  const up = compose(['up', '-d', '--force-recreate', '--no-deps', 'backend', 'frontend'], flags);
  if (up.status !== 0) throw new Error(`could not start the app: ${up.stderr.slice(-600)}`);
  const end = Date.now() + 90_000;
  while (Date.now() < end) {
    try {
      const health = await (await fetch('http://localhost:4000/api/health')).json();
      if (health.simulator === 'connected' && health.video === 'up' && (await fetch('http://localhost:4010')).ok) break;
    } catch {
      // still starting
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  const inside = compose(['exec', '-T', 'backend', 'printenv', 'BUGS'], flags).stdout.trim();
  if (inside !== flags) throw new Error(`the app is running with "${inside}", not what was asked for`);
}

const results = [];
for (const [index, run] of runs.entries()) {
  const name = `run-${String(index + 1).padStart(2, '0')}`;
  const dir = join(out, name);
  mkdirSync(dir, { recursive: true });
  await startApp(run.flags);
  const env = { ...process.env, QA_OUT: dir };
  delete env.BUGS;
  delete env.VITE_BUGS;
  const log = openSync(join(dir, 'console.log'), 'w');
  const began = Date.now();
  console.log(`${name}: app started ${run.flags ? `with ${run.flags}` : 'with nothing on'}; testing…`);
  spawnSync(process.execPath, [tsx, 'src/main.ts', ...(run.full ? [] : ['--quick'])], { cwd: here, env, stdio: ['ignore', log, log] });
  let report;
  try {
    report = JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'));
  } catch {
    report = { verdict: 'NO REPORT', results: [], ai: { calls: 0, costUsd: 0 } };
  }
  const of = (status) => report.results.filter((r) => r.status === status);
  const result = {
    run: name,
    flags: run.flags,
    level: run.level,
    requirement: run.requirement,
    verdict: report.verdict,
    seconds: Math.round((Date.now() - began) / 1000),
    aiCalls: report.ai.calls,
    aiCostUsd: report.ai.costUsd,
    failed: of('FAILED').map((r) => ({ id: r.id, checks: r.attempts.at(-1).failed.map((c) => c.name), evidence: relative(root, r.attempts.at(-1).evidence ?? dir) })),
    inconclusive: of('INCONCLUSIVE').map((r) => ({ id: r.id, why: r.attempts.at(-1).reason ?? r.attempts.at(-1).failed.map((c) => c.name).join('; '), flaky: r.flaky })),
    passed: of('PASSED').length,
  };
  results.push(result);
  writeFileSync(join(out, 'matrix.json'), JSON.stringify(results, null, 2));
  console.log(`${name}: ${result.verdict} in ${result.seconds} s, ${result.passed} passed` +
    result.failed.map((f) => `\n    FAILED ${f.id}: ${f.checks.slice(0, 2).join('; ')}`).join('') +
    result.inconclusive.map((f) => `\n    INCONCLUSIVE ${f.id}${f.flaky ? ' (flaky)' : ''}: ${String(f.why).slice(0, 200)}`).join(''));
}

// Leave the app as it should be.
await startApp('');

const row = (cells) => `| ${cells.join(' | ')} |`;
const clean = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ');
const table = [
  row(['bug', 'level', 'requirement', 'caught?', 'which scenario caught it (first failed check)', 'evidence', 'inconclusive', 'seconds']),
  row(Array(8).fill('---')),
  ...results.map((r) =>
    row([
      r.flags || '(none)',
      r.level,
      r.requirement,
      r.flags ? (r.verdict === 'UNHEALTHY' ? 'yes' : `NO (${r.verdict})`) : r.verdict,
      r.failed.map((f) => clean(`${f.id}: ${f.checks[0]}`)).join('<br>') || '-',
      r.failed[0]?.evidence.replace(/\\/g, '/') ?? '-',
      r.inconclusive.map((i) => i.id).join(', ') || '-',
      r.seconds,
    ]),
  ),
].join('\n');
writeFileSync(join(out, 'matrix.md'), `${table}\n\nAI judge calls: ${results.reduce((s, r) => s + r.aiCalls, 0)}\n`);
if (process.argv.includes('--save')) {
  writeFileSync(join(root, 'docs', 'matrix-results.md'), `# Matrix results\n\nRun by \`tester/run-matrix.mjs\` on ${new Date().toISOString().slice(0, 16)} UTC. The tester is told nothing about the flags.\n\n${table}\n`);
}
console.log(`\n${table}\n\nSaved: ${join(out, 'matrix.md')}`);
