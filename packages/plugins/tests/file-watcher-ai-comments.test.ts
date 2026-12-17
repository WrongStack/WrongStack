import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiCommentTracker, aiCommentNotice } from '../src/file-watcher/ai-comments.js';

/** Mirrors ai-comments.ts: more files than this in one window is a bulk arrival. */
const BULK_FILE_THRESHOLD = 8;
const SELF_WRITE_WINDOW_MS = 10_000;

/** Every trigger in `text`, as a fresh watch would report it. */
const findAiCommentTriggers = (text: string) => new AiCommentTracker(new Map()).observe('/x', text);

const fsm = vi.hoisted(() => ({ watch: vi.fn() }));
vi.mock('node:fs', async (o) => ({ ...(await o()), watch: fsm.watch }));
const coord = vi.hoisted(() => ({
  enqueueRuntimeNotice: vi.fn(() => true),
  resolveRuntimeNoticeTarget: vi.fn((): string | undefined => 'sess-1'),
}));
vi.mock('@wrongstack/coordination', () => coord);

import fileWatcherPlugin from '../src/file-watcher/index.js';

describe('comment prefixes', () => {
  it.each([
    ['// fix this AI!', 'fix this'],
    ['  # add tests AI?', 'add tests'],
    ['-- sql AI!', 'sql'],
    ['/* wrap me AI! */', 'wrap me'],
    ['<!-- html AI! -->', 'html'],
    ['; lisp AI!', 'lisp'],
  ])('%s', (line, instruction) => {
    expect(findAiCommentTriggers(line).map((t) => t.instruction)).toEqual([instruction]);
  });

  it('ignores code and shebangs', () => {
    expect(findAiCommentTriggers('const x = 1; // do it AI!')).toEqual([]);
    expect(findAiCommentTriggers('#!/usr/bin/env node AI!')).toEqual([]);
  });
});

describe('findAiCommentTriggers', () => {
  it('reads act and ask markers at the end or the start of a comment', () => {
    const t = findAiCommentTriggers(
      ['// rename this function AI!', 'code();', '# AI? why is this slow'].join('\n'),
    );
    expect(t.map((x) => [x.line, x.kind, x.instruction])).toEqual([
      [1, 'act', 'rename this function'],
      [3, 'ask', 'why is this slow'],
    ]);
  });

  it('joins the comment lines directly above the marker', () => {
    const t = findAiCommentTriggers(
      ['x();', '// handle the empty list', '// and the null case', '// then add a test AI!'].join(
        '\n',
      ),
    );
    expect(t).toHaveLength(1);
    expect(t[0]?.instruction).toBe('handle the empty list and the null case then add a test');
  });

  it('does not take words that merely contain the marker', () => {
    expect(findAiCommentTriggers('// SAI! and MAI? are names')).toEqual([]);
    expect(findAiCommentTriggers('// the AI! is mentioned mid sentence')).toEqual([]);
  });

  it('ignores a marker with no instruction and counts duplicates once', () => {
    expect(findAiCommentTriggers('// AI!')).toEqual([]);
    expect(findAiCommentTriggers('// do x AI!\n// do x AI!')).toHaveLength(1);
  });

  it('keys on the instruction, not the line, so moving it does not make it new', () => {
    const [a] = findAiCommentTriggers('// do x AI!');
    const [b] = findAiCommentTriggers('\n\n\n// do   X AI!');
    expect(a?.key).toBe(b?.key);
  });
});

describe('AiCommentTracker', () => {
  let now = 0;
  const writes = new Map<string, number>();
  beforeEach(() => {
    now = 1_000_000;
    writes.clear();
  });
  const tracker = () => new AiCommentTracker(writes, () => now);

  it('fires once per new marker and not again on the next save', () => {
    const t = tracker();
    expect(t.observe('/p/a.ts', '// do x AI!')).toHaveLength(1);
    now += 5_000;
    expect(t.observe('/p/a.ts', '// do x AI!\nmore();')).toEqual([]);
    now += 5_000;
    expect(t.observe('/p/a.ts', '// do x AI!\n// do y AI!').map((x) => x.instruction)).toEqual([
      'do y',
    ]);
  });

  it('does not fire for a file the agent just wrote, but learns its content', () => {
    const t = tracker();
    writes.set('/p/a.ts', now - 1_000);
    expect(t.observe('/p/a.ts', '// do x AI!')).toEqual([]);
    now += SELF_WRITE_WINDOW_MS + 1;
    expect(t.observe('/p/a.ts', '// do x AI!')).toEqual([]);
  });

  it('seeds instead of firing when many files arrive at once', () => {
    const t = tracker();
    const fired = [];
    for (let i = 0; i <= BULK_FILE_THRESHOLD; i++) {
      fired.push(...t.observe(`/p/f${i}.ts`, `// task ${i} AI!`));
    }
    expect(fired).toHaveLength(BULK_FILE_THRESHOLD);
    expect(t.observe('/p/late.ts', '// late AI!')).toEqual([]);
    now += 10_000;
    expect(t.observe('/p/f0.ts', '// task 0 AI!\n// next AI!')).toHaveLength(1);
  });

  it('treats a re-created file as fresh after forget()', () => {
    const t = tracker();
    t.observe('/p/a.ts', '// do x AI!');
    t.forget('/p/a.ts');
    now += 5_000;
    expect(t.observe('/p/a.ts', '// do x AI!')).toHaveLength(1);
  });
});

describe('aiCommentNotice', () => {
  it('labels the source and tells an ask not to change files', () => {
    const [ask] = findAiCommentTriggers('// why AI?');
    const n = aiCommentNotice(ask!, 'src/a.ts');
    expect(n.title).toBe('Editor comment AI? in src/a.ts:1');
    expect(n.body).toContain('not typed in chat');
    expect(n.body).toContain('do not change files');
  });
});

describe('watch_start ai_comments', () => {
  type WatchCb = (event: string, filename: string | null) => void;
  let dir: string;
  let lastCb: WatchCb | undefined;
  let toolExecuted: ((e: unknown) => void) | undefined;
  let tools: Record<
    string,
    { execute: (i: Record<string, unknown>, ctx?: unknown) => Promise<any> }
  >;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'ai-comments-'));
    coord.enqueueRuntimeNotice.mockClear();
    coord.resolveRuntimeNoticeTarget.mockReset().mockReturnValue('sess-1');
    fsm.watch.mockReset().mockImplementation((_d: string, _o: unknown, cb: WatchCb) => {
      lastCb = cb;
      return { close: vi.fn(), on: vi.fn() };
    });
    tools = {};
    const api = {
      tools: { register: (t: { name: string }) => (tools[t.name] = t as never) },
      config: { extensions: { 'file-watcher': { debounceMs: 10 } }, cwd: dir },
      log: { info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      metrics: { counter: vi.fn(), gauge: vi.fn(), histogram: vi.fn() },
      emitCustom: vi.fn(),
      onEvent: (name: string, fn: (e: unknown) => void) => {
        if (name === 'tool.executed') toolExecuted = fn;
        return () => {};
      },
    };
    fileWatcherPlugin.setup(api as never);
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const ctx = () => ({ projectRoot: dir, cwd: dir, agentId: 'leader' });

  it('is off unless asked for', async () => {
    writeFileSync(join(dir, 'a.ts'), '// do x AI!');
    await tools['watch_start']!.execute({ paths: ['.'] }, ctx());
    lastCb?.('change', 'a.ts');
    await new Promise((r) => setTimeout(r, 60));
    expect(coord.enqueueRuntimeNotice).not.toHaveBeenCalled();
  });

  it('sends a new marker to the leader as a runtime notice', async () => {
    const res = await tools['watch_start']!.execute({ paths: ['.'], ai_comments: true }, ctx());
    expect(res.ai_comments).toBe(true);
    writeFileSync(join(dir, 'a.ts'), 'x();\n// rename x to y AI!\n');
    lastCb?.('change', 'a.ts');
    await vi.waitFor(() => expect(coord.enqueueRuntimeNotice).toHaveBeenCalledTimes(1));
    expect(coord.enqueueRuntimeNotice).toHaveBeenCalledWith(
      'sess-1',
      expect.objectContaining({
        source: 'watch',
        handle: res.watch_id,
        title: 'Editor comment AI! in a.ts:2',
        body: expect.stringContaining('rename x to y'),
      }),
    );
  });

  it('ignores a marker the agent wrote itself', async () => {
    await tools['watch_start']!.execute({ paths: ['.'], ai_comments: true }, ctx());
    const file = join(dir, 'a.ts');
    writeFileSync(file, '// do x AI!\n');
    toolExecuted?.({ ok: true, input: { path: file } });
    lastCb?.('change', 'a.ts');
    await new Promise((r) => setTimeout(r, 60));
    expect(coord.enqueueRuntimeNotice).not.toHaveBeenCalled();
  });

  it('refuses ai_comments outside a leader session', async () => {
    coord.resolveRuntimeNoticeTarget.mockReturnValue(undefined);
    await expect(
      tools['watch_start']!.execute({ paths: ['.'], ai_comments: true }, ctx()),
    ).rejects.toThrow(/leader/);
  });
});
