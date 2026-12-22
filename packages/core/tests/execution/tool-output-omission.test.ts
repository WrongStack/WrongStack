import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { maybePersistLargeToolOutput } from '../../src/execution/tool-executor-support.js';

let home: string;
beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-omission-'));
  vi.stubEnv('WRONGSTACK_HOME', home);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(home, { recursive: true, force: true });
});

const bytes = (text: string) => Buffer.byteLength(text, 'utf8');

it('says how much of a shortened result is missing', async () => {
  const content = Array.from({ length: 3_000 }, (_, i) => `satır ${i} ğüşiöç`).join('\n');
  const shown = await maybePersistLargeToolOutput('task_list', content, 100_000);
  const found =
    /\n…\[artifact middle omitted: (\d+) of (\d+) bytes, (\d+) of (\d+) lines\]…\n/.exec(shown);
  expect(found).not.toBeNull();
  const [omission, missing, total, missingLines, totalLines] = found!;
  expect(Number(total)).toBe(bytes(content));
  expect(Number(totalLines)).toBe(3_000);

  const preview = shown.slice(shown.indexOf('\n') + 1);
  const [head = '', tail = ''] = preview.split(omission!);
  expect(content.startsWith(head) && content.endsWith(tail)).toBe(true);
  expect(Number(missing)).toBe(bytes(content) - bytes(head) - bytes(tail));
  const middle = content.slice(head.length, content.length - tail.length);
  expect(Number(missingLines)).toBe(middle.split('\n').length);
});

it('stays inside the budget, and says so when nothing is shown', async () => {
  const content = 'x'.repeat(153_000);
  expect(bytes(await maybePersistLargeToolOutput('t', content, 2_000))).toBeLessThanOrEqual(2_000);
  const none = await maybePersistLargeToolOutput('t', content, 0);
  expect(none).toContain('153000 bytes');
  expect(none).toContain('none of it is shown here');
});
