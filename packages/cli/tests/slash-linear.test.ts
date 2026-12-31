import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBoard, getBoard } from '@wrongstack/kanban';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildLinearCommand } from '../src/slash-commands/linear.js';

const issue = {
  id: '41234567-1234-4123-8123-123456789abc',
  identifier: 'ENG-42',
  title: 'Fix\nparser',
  description: 'Handle empty input.',
  state: { name: 'Open' },
  url: 'https://linear.app/example/issue/ENG-42/fix-parser',
};
let root: string;
let board: string;
let session: string;
const request = vi.fn();
const command = () =>
  buildLinearCommand({ projectRoot: root, context: { eventSessionId: () => session } });
const cards = async () => (await getBoard(root, board))?.tasks;
async function preview(cmd: ReturnType<typeof command>) {
  const result = await cmd.run(`import eng-42 ${board}`);
  expect(result?.message).toContain('Fix parser');
  expect(result?.message).toContain(board);
  const confirmation = result?.message?.match(/\/linear (confirm [a-f0-9]+)/)?.[1];
  if (!confirmation) throw new Error('Missing confirmation');
  return confirmation;
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'linear-import-'));
  board = (await createBoard(root, { title: 'Example' })).id;
  session = '2026-08-26/sess_01TESTKANBANPERSON000000';
  vi.stubEnv('LINEAR_API_KEY', 'fixture');
  vi.stubGlobal(
    'fetch',
    request.mockReset().mockImplementation(async () => Response.json({ data: { issue } })),
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

it('previews without writes; rejects invalid, cancelled, cross-session and expired confirmations', async () => {
  const cmd = command();
  const first = await preview(cmd);
  expect(await cards()).toEqual([]);
  await cmd.run('confirm incorrect');
  await cmd.run('cancel');
  await cmd.run(first);
  const second = await preview(cmd);
  session += '2';
  await cmd.run(second);
  vi.useFakeTimers({ toFake: ['Date'] });
  const third = await preview(cmd);
  vi.setSystemTime(Date.now() + 301000);
  await cmd.run(third);
  expect(await cards()).toEqual([]);
});

it.each(['cancel', 'replace'])(
  'isolates another session’s %s on a shared command',
  async (action) => {
    const cmd = command();
    const original = session;
    const code = await preview(cmd);
    session += '2';
    if (action === 'cancel') await cmd.run('cancel');
    else await preview(cmd);
    session = original;
    expect((await cmd.run(code))?.message).toContain('Imported ENG-42');
    expect(await cards()).toHaveLength(1);
  },
);

it('keeps the confirmation in its original project when the active project changes', async () => {
  const context = { projectRoot: root, eventSessionId: () => session };
  const cmd = buildLinearCommand({ projectRoot: root, context });
  const code = await preview(cmd);
  context.projectRoot = join(root, 'other');
  expect((await cmd.run(code))?.message).toContain('project changed');
  expect(await cards()).toEqual([]);
  context.projectRoot = root;
  expect((await cmd.run(code))?.message).toContain('Imported ENG-42');
  expect(await cards()).toHaveLength(1);
});

it('prevents a cancelled in-flight preview from replacing a newer one', async () => {
  const cmd = command();
  const delayed = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(delayed.promise);
  const old = cmd.run(`import ENG-42 ${board}`);
  await cmd.run('cancel');
  const latest = await preview(cmd);
  delayed.resolve(Response.json({ data: { issue } }));
  expect((await old)?.message).toContain('superseded');
  expect((await cmd.run(latest))?.message).toContain('Imported ENG-42');
});

it('creates one attributed pending card under competing confirmations and refuses later imports', async () => {
  const other = await createBoard(root, { title: 'Unrelated' });
  const untouched = await getBoard(root, other.id);
  const before = await getBoard(root, board);
  const a = command();
  const b = buildLinearCommand({
    projectRoot: root,
    context: { eventSessionId: () => '2026-08-26/sess_01TESTKANBANPERSON000001' },
  });
  expect((await a.run('ENG-42'))?.message).toBe('ENG-42 [Open] Fix parser');
  expect(request).toHaveBeenCalledTimes(1);
  request.mockClear();
  const x = await preview(a);
  const y = await preview(b);
  expect(await getBoard(root, board)).toEqual(before);
  expect(await getBoard(root, other.id)).toEqual(untouched);
  const results = await Promise.all([a.run(x), b.run(y)]);
  expect(await getBoard(root, other.id)).toEqual(untouched);
  expect(results.filter((r) => r?.message?.includes('Imported ENG-42'))).toHaveLength(1);
  expect(results.filter((r) => r?.message?.includes('already'))).toHaveLength(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect((await a.run(x))?.message).not.toContain('Imported');
  expect((await command().run(`import ENG-42 ${board}`))?.message).toContain('already');
  const tasks = await cards();
  expect(tasks).toHaveLength(1);
  expect(tasks?.[0]).toMatchObject({
    status: 'pending',
    title: '[ENG-42] Fix parser',
    origin: { system: 'linear', taskId: issue.id },
  });
  expect(tasks?.[0]?.description).toContain(issue.url);
  expect(tasks?.[0]?.description).toContain(issue.description);
  expect(tasks?.[0]?.assignment).toBeUndefined();
});

it('refuses invalid sources and missing boards without creating anything', async () => {
  const cmd = command();
  request.mockResolvedValueOnce(
    Response.json({ data: { issue: { ...issue, url: 'https://example.org/' } } }),
  );
  expect((await cmd.run(`import ENG-42 ${board}`))?.message).not.toContain('/linear confirm');
  expect((await cmd.run('import ENG-42 missing'))?.message).not.toContain('/linear confirm');
  expect(await cards()).toEqual([]);
});
