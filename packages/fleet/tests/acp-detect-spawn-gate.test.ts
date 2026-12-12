/**
 * Regression tests for `installedAcpAgents` / `detectAcpCommands` (Chimera report
 * 73aa012d findings 1 and 2):
 *
 *  1. A direct launcher is only advertised when the executable that will be
 *     spawned resolves. An alternate binary (`agy_acp_server` for `agy`) or a
 *     bare install marker is not enough — the advertised agent must launch.
 *  2. A live-registry-only agent with an on-demand `npx`/`uvx` recipe is still
 *     advertised once that package launcher is on PATH (it has no bundled
 *     descriptor and therefore no separate binary or marker to look for).
 */
import { describe, expect, it } from 'vitest';
import { installedAcpAgents } from '../src/acp-wrongstack-bridge.js';

/** `isOnPath` backed by a fixed set of commands. */
function pathFrom(...present: string[]): (command: string) => boolean {
  const set = new Set(present);
  return (command) => set.has(command);
}

describe('installedAcpAgents detection gate', () => {
  it('probes each shared launcher once per inventory and notices changes on the next scan', () => {
    const probes: string[] = [];
    let installed = false;
    const probe = (command: string) => {
      probes.push(command);
      return installed && command === 'npx';
    };
    const live = {
      'test-adapter-a': { command: 'npx', args: ['a'] },
      'test-adapter-b': { command: 'npx', args: ['b'] },
    };
    expect(installedAcpAgents(undefined, probe, live)).not.toContain('test-adapter-a');
    expect(probes.filter((command) => command === 'npx')).toHaveLength(1);
    installed = true;
    expect(installedAcpAgents(undefined, probe, live)).toEqual(
      expect.arrayContaining(['test-adapter-a', 'test-adapter-b']),
    );
    expect(probes.filter((command) => command === 'npx')).toHaveLength(2);
  });

  it('does not advertise a direct launcher whose spawn command is missing', () => {
    // Only the alternate binary `agy_acp_server` is installed; the Antigravity
    // ACP launch command is `agy`, which is not. Advertising it offered an agent
    // whose launch immediately failed.
    const out = installedAcpAgents(undefined, pathFrom('agy_acp_server'), undefined);
    expect(out).not.toContain('antigravity-acp');
  });

  it('advertises a direct launcher once its spawn command is on PATH', () => {
    const out = installedAcpAgents(undefined, pathFrom('agy'), undefined);
    expect(out).toContain('antigravity-acp');
  });

  it('advertises a registry-only npx agent when the package launcher is available', () => {
    // `some-future-agent` is deliberately NOT in the bundled catalog, so it has
    // no `binaryNames`/`probe` to satisfy — only the live registry recipe.
    const live = {
      'some-future-agent': { command: 'npx', args: ['-y', 'some-future-agent@latest', 'acp'] },
    } as unknown as Parameters<typeof installedAcpAgents>[2];

    expect(installedAcpAgents(undefined, pathFrom('npx'), live)).toContain('some-future-agent');
    // …and is not advertised when the package launcher itself is missing.
    expect(installedAcpAgents(undefined, pathFrom(), live)).not.toContain('some-future-agent');
  });
});
