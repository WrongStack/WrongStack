import type { SlashCommand } from '@wrongstack/contracts/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const output = vi.hoisted(() => ({ write: vi.fn() }));
vi.mock('@wrongstack/core/utils', async (original) => ({
  ...(await original<object>()),
  writeOut: output.write,
}));
vi.mock('@wrongstack/tools', () => ({ getProcessRegistry: () => ({ killAll: vi.fn() }) }));

import { matchSingleShotSlash, runSingleShotDispatch } from '../src/boot/dispatch-singleshot.js';

beforeEach(() => output.write.mockReset());

function registry(commands: Record<string, SlashCommand['run']>) {
  return {
    get: (name: string) =>
      commands[name] ? ({ name, description: '', run: commands[name] } as SlashCommand) : undefined,
  };
}

function dispatch(query: string, slash: ReturnType<typeof registry>, flags = {}) {
  const run = vi.fn(async () => ({ status: 'completed', iterations: 1, finalText: 'model said' }));
  const agent = { ctx: { session: { id: 's' }, cwd: '/repo' }, run };
  const result = runSingleShotDispatch({
    agent,
    query,
    flags,
    tokenCounter: { total: () => ({ input: 0, output: 0 }), estimateCost: () => ({ total: 0 }) },
    // Any renderer method the text path reaches is a no-op.
    renderer: new Proxy({}, { get: () => vi.fn() }),
    slashRegistry: slash,
  } as unknown as Parameters<typeof runSingleShotDispatch>[0]);
  return { result, run, agent };
}

describe('single-shot slash commands', () => {
  it('matches only allow-listed registered names, never a leading path', () => {
    const slash = registry({ tribunal: async () => ({}) });
    expect(matchSingleShotSlash('/tribunal main..HEAD --max 3', slash)).toMatchObject({
      name: 'tribunal',
      args: 'main..HEAD --max 3',
    });
    expect(matchSingleShotSlash('  /tribunal', slash)).toMatchObject({ args: '' });
    expect(matchSingleShotSlash('/etc/hosts explain this', slash)).toBeNull();
    expect(matchSingleShotSlash('/unknown thing', slash)).toBeNull();
    expect(matchSingleShotSlash('review /tribunal', slash)).toBeNull();
    expect(matchSingleShotSlash('/clear', registry({ clear: async () => ({}) }))).toBeNull();
  });

  it('runs the command with the agent context instead of a model turn', async () => {
    const command = vi.fn(async () => ({ message: '## ⚖️ Tribunal — HEAD' }));
    const { result, run, agent } = dispatch('/tribunal HEAD', registry({ tribunal: command }));
    expect(await result).toBe(0);
    expect(command).toHaveBeenCalledWith('HEAD', agent.ctx);
    expect(run).not.toHaveBeenCalled();
    expect(output.write).toHaveBeenCalledWith('## ⚖️ Tribunal — HEAD\n');
  });

  it('prints one JSON object for --output-json', async () => {
    const { result } = dispatch(
      '/tribunal HEAD',
      registry({ tribunal: async () => ({ message: 'done', metadata: { reportId: 'r1' } }) }),
      { 'output-json': true },
    );
    expect(await result).toBe(0);
    expect(JSON.parse(output.write.mock.calls.at(-1)![0] as string)).toEqual({
      type: 'slash',
      command: 'tribunal',
      ok: true,
      message: 'done',
      metadata: { reportId: 'r1' },
    });
  });

  it('exits 1 when the command throws', async () => {
    const { result } = dispatch(
      '/tribunal HEAD',
      registry({
        tribunal: async () => {
          throw new Error('boom');
        },
      }),
      { 'output-json': true },
    );
    expect(await result).toBe(1);
    expect(JSON.parse(output.write.mock.calls.at(-1)![0] as string)).toMatchObject({
      ok: false,
      error: 'boom',
    });
  });

  it('leaves registered but not allow-listed commands to the model as text', async () => {
    const steer = vi.fn(async () => ({ runText: 'STEER: go left' }));
    const { result, run } = dispatch('/steer go left', registry({ steer }));
    await result;
    expect(steer).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith('/steer go left', expect.anything());
  });

  it('never passes piped stdin below the first line to the command', async () => {
    const command = vi.fn(async () => ({ message: 'ok' }));
    const { result } = dispatch(
      '/tribunal HEAD\n\n<stdin>\n--plausible; rm -rf /\n</stdin>',
      registry({ tribunal: command }),
    );
    await result;
    expect(command).toHaveBeenCalledWith('HEAD', expect.anything());
  });
});
