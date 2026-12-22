import type { Renderer, Tool } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { ToolExecutor } from '../../src/execution/tool-executor.js';
import { ToolRegistry } from '../../src/registry/tool-registry.js';

const tool = (name: string): Tool =>
  ({
    name,
    description: name,
    inputSchema: { type: 'object' },
    execute: async () => 'ok',
  }) as never;

/** `tools.resultRenderMode` reaches the registry at boot and through `/tool <name> result`. */
describe('tool result render mode', () => {
  const hint = (configure: (registry: ToolRegistry) => void, options: object = {}) => {
    const registry = new ToolRegistry();
    registry.register(tool('read'));
    configure(registry);
    const setResultRenderMode = vi.fn();
    const executor = new ToolExecutor(registry, {
      renderer: { setResultRenderMode } as unknown as Renderer,
      ...options,
    } as never);
    (executor as unknown as { hintRenderMode(name: string): void }).hintRenderMode('read');
    return setResultRenderMode.mock.calls[0];
  };

  it('reads the mode configured on the registry', () => {
    expect(hint((r) => r.setResultRenderMode('read', 'simple'))).toEqual(['read', 'simple']);
    expect(hint(() => {})).toEqual(['read', 'extend']);
  });

  it('lets an explicit executor option win', () => {
    expect(
      hint((r) => r.setResultRenderMode('read', 'simple'), {
        resultRenderModes: { read: 'extend' },
      }),
    ).toEqual(['read', 'extend']);
  });
});
