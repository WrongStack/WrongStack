import { describe, expect, it } from 'vitest';
import { HookRegistry } from '../../src/hooks/registry.js';
import { HookRunner } from '../../src/hooks/runner.js';

describe('Stop hooks of an interrupted turn', () => {
  it('run although the signal of the turn is already aborted', async () => {
    const registry = new HookRegistry();
    const seen: unknown[] = [];
    registry.registerInProcess('Stop', undefined, async (input) => {
      seen.push(input);
    });
    const controller = new AbortController();
    controller.abort();

    await new HookRunner({ registry }).stop({
      cwd: '/work',
      signal: controller.signal,
      session: { id: 's1' },
    });

    expect(seen).toEqual([{ event: 'Stop', cwd: '/work', sessionId: 's1' }]);
  });
});
