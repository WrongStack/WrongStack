import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import plugin from '../src/session-recap/index.js';

it('keeps complete code points in recap previews, subject and combined activity', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'recap-unicode-'));
  const transcriptPath = join(dir, 'session.jsonl');
  const exact = `${'a'.repeat(198)}😀`;
  const prefix = 'b'.repeat(199);
  // 200 + 199 + two separators + 94 leaves one unit before the activity cap.
  const third = 'c'.repeat(94);
  const send = vi.fn<NonNullable<Host['mailbox']>['send']>(async (message) => ({
    ...message,
    id: 'ok',
    readBy: {},
    priority: 'normal' as const,
    completed: false,
    timestamp: '2026-01-01T00:00:00Z',
  }));
  const complete = vi.fn<NonNullable<Host['llm']>['complete']>().mockResolvedValue({
    text: '',
    model: 'test',
    provider: 'test',
    usage: { input: 0, output: 0 },
    stopReason: 'stop',
  });
  const registerHook = vi.fn(
    (_name: string, _filter: unknown, _hook: (input: object) => Promise<void>) => () => {},
  );
  const api = {
    config: { extensions: { 'session-recap': { subjectPrefix: `${prefix}😀`, aiSummary: true } } },
    log: { info: vi.fn(), warn: vi.fn() },
    tools: { register: vi.fn() },
    session: { transcriptPath },
    mailbox: { send },
    llm: { complete },
    registerHook,
  };
  type Host = Parameters<typeof plugin.setup>[0];
  const host: { [K in keyof typeof api]: Partial<Host[K]> } = api;
  try {
    const lines = [exact, `${prefix}😀`, `${third}😀`].map((content) =>
      JSON.stringify({ content }),
    );
    await writeFile(transcriptPath, lines.join('\n'));
    await plugin.setup(host as Parameters<typeof plugin.setup>[0]);
    const stop = registerHook.mock.calls.find(([name]) => name === 'Stop')?.[2];
    if (!stop) throw new Error('Missing Stop hook');
    await stop({ sessionId: 'fixture' });
    const message = send.mock.calls[0]?.[0];
    if (!message) throw new Error('Missing recap');
    expect(JSON.parse(message.body).transcriptTail).toEqual([
      { preview: exact },
      { preview: prefix },
      { preview: `${third}😀` },
    ]);
    expect(message.subject).toBe(prefix);
    expect(complete.mock.calls[0]?.[0].split('Recent activity: ')[1]).toBe(
      [exact, prefix, third].join(' | '),
    );
  } finally {
    await plugin.teardown?.(host as Parameters<typeof plugin.setup>[0]);
    await rm(dir, { recursive: true, force: true });
  }
});
