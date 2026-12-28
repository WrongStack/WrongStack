import { stripAnsi } from '@wrongstack/core/utils';
import { beforeEach, expect, it, vi } from 'vitest';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { runModeldiagBench } from '../src/subcommands/handlers/modeldiag-bench.js';
import { runModeldiagEval } from '../src/subcommands/handlers/modeldiag-eval.js';
import { EVAL_CATEGORIES } from '../src/subcommands/handlers/modeldiag-profiles.js';

const complete = vi.hoisted(() => vi.fn());
vi.mock('@wrongstack/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrongstack/providers')>()),
  makeProviderFromConfig: () => ({ id: 'acme', complete }),
}));

const model = (id: string) => ({ id, name: id, capabilities: { contextWindow: 200_000 } });
const PROVIDERS = [
  { id: 'acme', name: 'Acme', family: 'openai', models: [model('gpt-4o'), model('gpt-4o-mini')] },
];
type Request = { messages: { content: { text: string }[] }[] };
const promptOf = (request: Request) => request.messages[0]?.content[0]?.text ?? '';

/** Every model says ANSWER; the leader answers a ranking request with `ranking`. */
function reply(ranking: string, first: object[] = []) {
  complete.mockImplementation(async (request: Request) => ({
    content: [
      ...first,
      { type: 'text', text: promptOf(request).startsWith('Rank these') ? ranking : 'ANSWER' },
    ],
    usage: { input: 1, output: 1 },
  }));
}

async function run(handler: typeof runModeldiagEval, args: string[]) {
  const out: string[] = [];
  const code = await handler(
    args,
    {
      renderer: { write: (text: string) => void out.push(text) },
      flags: {},
    } as unknown as SubcommandDeps,
    PROVIDERS as never,
    { provider: 'acme', model: 'gpt-4o', providers: {} },
    () => true,
  );
  const text = stripAnsi(out.join(''));
  const rows = [...text.matchAll(/^\s+acme\/(\S+)\s+#(\d)/gm)].map((m) => `#${m[2]} ${m[1]}`);
  return { code, text, rows: rows.sort() };
}

beforeEach(() => {
  complete.mockReset();
});

it('keeps the leader order and every model when only some answers are ranked', async () => {
  reply('1. Response B — x\n2. Response A — y');
  const full = (await run(runModeldiagEval, ['eval', 'executor'])).rows;
  expect(full).toHaveLength(2);
  reply('1. Response B — clearly best');
  expect((await run(runModeldiagEval, ['eval', 'executor'])).rows).toEqual(full);
});

it('reads the answer that follows a thinking block', async () => {
  reply('1. Response B\n2. Response A', [{ type: 'thinking', thinking: 'hm' }]);
  await run(runModeldiagEval, ['eval', 'executor']);
  const ranking = complete.mock.calls.map(([r]) => promptOf(r)).find((p) => p.startsWith('Rank'));
  expect(ranking?.match(/ANSWER/g)).toHaveLength(2);
  expect((await run(runModeldiagBench, ['bench', 'executor', 'hi'])).text).toContain('ANSWER');
});

it('accepts every category name that its own error message suggests', async () => {
  reply('1. Response A\n2. Response B');
  for (const category of EVAL_CATEGORIES) {
    expect((await run(runModeldiagEval, ['eval', category])).code, category).toBe(0);
  }
  const refused = await run(runModeldiagEval, ['eval', 'nonsense']);
  expect(refused.code).toBe(1);
  expect(refused.text).toContain('Unknown role/category');
});
