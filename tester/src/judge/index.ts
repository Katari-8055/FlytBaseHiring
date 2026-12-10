/**
 * Layer 3: questions that rules cannot decide.
 * First choice is always deterministic (comparing pictures). The model call is optional, OFF unless
 * QA_AI=1 and ANTHROPIC_API_KEY are both set, and no verdict ever depends on it: at most it turns a
 * pass into "inconclusive, a person should look". Raw HTTP, so the tester needs no extra package.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { difference } from '../screen/video';

const cacheDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'results', 'ai-cache');
const model = process.env.QA_AI_MODEL ?? 'claude-opus-5-5';
/** US dollars per million tokens for the default model. */
const price = { input: 4, output: 20 };

export type Answer = 'yes' | 'no' | 'unsure';

export const judge = {
  enabled: process.env.QA_AI === '1' && !!process.env.ANTHROPIC_API_KEY,
  calls: [] as { question: string; answer: Answer; cached: boolean; costUsd: number }[],

  /** Do these two pictures differ by more than the noise of a still video? */
  changed: (a: number[], b: number[]) => difference(a, b) > 0.5,

  async ask(question: string, screenshot: Buffer): Promise<Answer> {
    if (!this.enabled) return 'unsure';
    const key = createHash('sha256').update(model).update(question).update(screenshot).digest('hex');
    const file = join(cacheDir, `${key}.json`);
    mkdirSync(cacheDir, { recursive: true });
    if (existsSync(file)) {
      const { answer } = JSON.parse(readFileSync(file, 'utf8')) as { answer: Answer };
      return this.log({ question, answer, cached: true, costUsd: 0 });
    }
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY!,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': 'server-side-fallback-2026-07-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: 4000,
        fallbacks: 'default',
        output_config: {
          effort: 'low',
          format: {
            type: 'json_schema',
            schema: { type: 'object', properties: { answer: { type: 'string', enum: ['yes', 'no', 'unsure'] } }, required: ['answer'], additionalProperties: false },
          },
        },
        messages: [
          {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/png', data: screenshot.toString('base64') } },
              { type: 'text', text: question },
            ],
          },
        ],
      }),
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!res?.ok) return this.log({ question, answer: 'unsure', cached: false, costUsd: 0 });
    const body = (await res.json()) as any;
    const costUsd = ((body.usage?.input_tokens ?? 0) * price.input + (body.usage?.output_tokens ?? 0) * price.output) / 1_000_000;
    let answer: Answer = 'unsure';
    if (body.stop_reason === 'end_turn') {
      try {
        answer = JSON.parse(body.content.find((b: any) => b.type === 'text')?.text ?? '{}').answer ?? 'unsure';
      } catch {
        // an unreadable answer is no answer
      }
    }
    if (answer !== 'unsure') writeFileSync(file, JSON.stringify({ answer }));
    return this.log({ question, answer, cached: false, costUsd });
  },

  log(call: { question: string; answer: Answer; cached: boolean; costUsd: number }): Answer {
    this.calls.push(call);
    mkdirSync(cacheDir, { recursive: true });
    appendFileSync(join(cacheDir, 'calls.log'), `${new Date().toISOString()} ${JSON.stringify(call)}\n`);
    return call.answer;
  },
};
