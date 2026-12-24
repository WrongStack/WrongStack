import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ToolResultBlock } from '@wrongstack/contracts/types';
import { ToolExecutor } from '@wrongstack/core/execution';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kanbanTool } from '../src/kanban.js';

let projectRoot: string;

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'kanban-limit-'));
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true }).catch(() => undefined);
});

// Verifying a card runs its test suite inside the call; every check has its own
// limit, so the general tool limit must not cut the call off.
it('is not cut off by the general tool time limit', async () => {
  const executor = new ToolExecutor(
    { get: () => kanbanTool, list: () => [kanbanTool] } as never,
    {
      permissionPolicy: { evaluate: async () => ({ permission: 'auto', source: 'default' }) },
      confirmAwaiter: vi.fn(async () => 'yes' as const),
      secretScrubber: { scrub: (s: string) => s },
      perIterationOutputCapBytes: 200_000,
      maxToolTimeoutMs: 1,
    } as never,
  );
  const ctx = {
    messages: [],
    todos: [],
    meta: {},
    signal: new AbortController().signal,
    session: { id: 's', append: vi.fn() },
    eventSessionId: () => 's',
    projectRoot,
    registerAbortHook: () => () => {},
    drainAbortHooks: () => {},
  } as never;

  const { outputs } = await executor.executeBatch(
    [{ type: 'tool_use', id: 't1', name: 'kanban', input: { action: 'list_boards' } }],
    ctx,
    'sequential',
  );
  const result = outputs[0]!.result as ToolResultBlock;
  expect(result.is_error, String(result.content)).toBeFalsy();
  expect(String(result.content)).toContain('"ok"');
});
