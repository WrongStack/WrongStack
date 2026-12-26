import { describe, expect, it } from 'vitest';
import { installPluginToolQuiescence } from '../src/plugin-host/plugin-quiescence.js';

describe('Round 7 runtime audit regression (F3447)', () => {
  it('assigns wrapped frozen tool back on listWithOwner fallback so quiescence waits', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let started = false;
    const frozenTool = Object.freeze({
      name: 'slow_frozen',
      description: 'slow',
      parameters: { type: 'object' as const, properties: {} },
      execute: async (_input: unknown, _ctx: never) => {
        started = true;
        await gate;
        return { output: 'done' };
      },
    });

    const entry = { tool: frozenTool, owner: 'plug-a' };
    const registry = {
      listWithOwner: () => [entry],
      resolveName: (n: string) => n,
    };

    const waitForPlugin = installPluginToolQuiescence(undefined, registry as never);
    const pending = entry.tool.execute({}, {} as never);
    await Promise.resolve();

    let waitedDone = false;
    const waitP = waitForPlugin('plug-a', 5000).then(() => {
      waitedDone = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(started).toBe(true);
    expect(waitedDone).toBe(false);

    release();
    await Promise.all([pending, waitP]);
    expect(waitedDone).toBe(true);
  });
});
