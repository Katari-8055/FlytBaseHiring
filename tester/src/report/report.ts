import { writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Check } from '../scenarios/types';

export type Status = 'PASSED' | 'FAILED' | 'INCONCLUSIVE' | 'NOT RUN';
export type Cause = 'product bug' | 'environment failure' | 'test-infrastructure failure' | 'inconclusive';

export interface Attempt {
  status: Status;
  cause: Cause | null;
  failed: Check[];
  reason: string | null;
  evidence: string | null;
  seconds: number;
  steps: string[];
  observed: string[];
}

export interface Result {
  id: string;
  requirement?: string;
  level: number;
  intent: string;
  status: Status;
  cause: Cause | null;
  flaky: boolean;
  checks: number;
  attempts: Attempt[];
}

export interface Report {
  verdict: 'HEALTHY' | 'UNHEALTHY' | 'INCONCLUSIVE';
  startedAt: string;
  seconds: number;
  mode: 'full' | 'quick' | 'partial';
  ai: { enabled: boolean; calls: number; costUsd: number };
  results: Result[];
}

const esc = (v: unknown) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export function write(dir: string, report: Report): void {
  writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 2));
  const section = (status: Status) => {
    const list = report.results.filter((r) => r.status === status);
    const rows = list.map((r) => {
      const last = r.attempts.at(-1);
      const detail = (last?.failed ?? [])
        .map((c) => `<li><b>${esc(c.name)}</b><br>expected: ${esc(c.expected)}<br>actual: <code>${esc(JSON.stringify(c.actual)?.slice(0, 600))}</code></li>`)
        .join('');
      const evidence = r.attempts
        .filter((a) => a.evidence)
        .map((a, i) => `<a href="${esc(relative(dir, a.evidence!).replace(/\\/g, '/'))}/evidence.json">attempt ${i + 1}</a>`)
        .join(' ');
      return `<tr><td>${r.id}<br><small>${esc(r.requirement ?? '')}</small></td><td>${r.level}</td><td>${esc(r.intent)}${(last?.observed ?? []).map((o) => `<br><i>${esc(o)}</i>`).join('')}${detail ? `<ul>${detail}</ul>` : ''}${last?.reason ? `<p>${esc(last.reason)}</p>` : ''}${
        r.attempts.length > 1 && last?.steps.length ? `<p>Reproduce: ${last.steps.map(esc).join(' → ')}</p>` : ''
      }</td><td>${r.cause ?? ''}${r.flaky ? ' (flaky)' : ''}</td><td>${r.checks}</td><td>${evidence}</td></tr>`;
    });
    return `<h2>${status} (${list.length})</h2><table><tr><th>id</th><th>level</th><th>scenario</th><th>cause</th><th>checks</th><th>evidence</th></tr>${rows.join('')}</table>`;
  };
  const html = `<!doctype html><meta charset="utf-8"><title>QA report</title>
<style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}code{word-break:break-all}</style>
<h1>${report.verdict}</h1><p>${esc(report.startedAt)} · ${report.seconds} s · ${report.mode} run · AI judge ${report.ai.enabled ? 'on' : 'off'}: ${report.ai.calls} calls, $${report.ai.costUsd.toFixed(4)}</p>
${section('FAILED')}${section('INCONCLUSIVE')}${section('PASSED')}${section('NOT RUN')}`;
  writeFileSync(join(dir, 'report.html'), html);
}
