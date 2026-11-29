import { fileURLToPath } from 'node:url';
import { inspectAcpRuntime } from '@wrongstack/fleet';
import { expect, it } from 'vitest';

const agent = {
  command: process.execPath,
  args: [
    fileURLToPath(new URL('../../acp/tests/fixtures/runtime-config-agent.ts', import.meta.url)),
  ],
};
it('reads a registry agent’s runtime options with the WrongStack MCP bridge disabled', async () => {
  const result = await inspectAcpRuntime(
    { acp: { bridge: { agents: [], servers: [] } } } as never,
    process.cwd(),
    'registry-peer',
    {},
    {
      'registry-peer': agent,
    },
  );
  expect(result.agentId).toBe('registry-peer');
  expect(result.options).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'engine' }),
      expect.objectContaining({ id: 'thought' }),
    ]),
  );
});
it('does not coalesce different agent identities that share the same launch command', async () => {
  const root = process.cwd();
  const config = {
    acp: { agents: { first: agent, second: agent }, bridge: { agents: ['first', 'second'] } },
  };
  const results = await Promise.all(
    ['first', 'second'].map((id) => inspectAcpRuntime(config as never, root, id)),
  );
  expect(results.map((x) => x.agentId)).toEqual(['first', 'second']);
});
it('isolates profile defaults in concurrent option discovery', async () => {
  const root = process.cwd();
  const config = { acp: { agents: { fixture: agent }, bridge: { agents: ['fixture'] } } };
  const results = await Promise.all(
    ['fast', 'deep'].map((engine) =>
      inspectAcpRuntime(
        { ...config, modelRuntime: { acp: { fixture: { engine } } } } as never,
        root,
        'fixture',
      ),
    ),
  );
  expect(
    results.map((x) => x.options.find((option) => option.id === 'engine')?.currentValue),
  ).toEqual(['fast', 'deep']);
});

it('lists OpenCode models when a persisted model is gone, and validates the replacement', async () => {
  const config = { acp: { agents: { opencode: agent } } } as never;
  const root = process.cwd();
  const stale = { engine: 'removed-model', thought: 'medium' };
  const discover = { skipUnavailable: true };

  const valid = await inspectAcpRuntime(config, root, 'opencode', { engine: 'deep' }, {}, discover);
  expect(valid.options.find((option) => option.id === 'engine')?.currentValue).toBe('deep');
  await expect(inspectAcpRuntime(config, root, 'opencode', stale, {})).rejects.toThrow(
    'does not offer "removed-model"',
  );

  const result = await inspectAcpRuntime(config, root, 'opencode', stale, {}, discover);
  expect(result.unavailableValues).toEqual({ engine: 'removed-model' });
  expect(result.applied).toEqual({ thought: 'medium' });
  expect(result.options.find((option) => option.id === 'engine')?.options).toEqual([
    { value: 'fast', name: 'fast' },
    { value: 'deep', name: 'deep' },
  ]);
  const replacement = await inspectAcpRuntime(config, root, 'opencode', { engine: 'deep' }, {});
  expect(replacement.options.find((option) => option.id === 'engine')?.currentValue).toBe('deep');
});
