import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AgentExtension } from '@wrongstack/contracts/types/extension-points';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, describe, expect, it } from 'vitest';
import type { Context } from '../../src/core/context.js';
import { installDesignTurnGate } from '../../src/execution/design-turn-gate.js';

/**
 * The gate may only ask for an inspect the run can actually make. A tool can be
 * registered (so `hasTool` says yes) and still not be offered to this
 * conversation: the executor then answers "not available in this session", and
 * a steer demanding it would hold the turn for nothing.
 */

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true });
});

const tool = (name: string): Tool => ({
  name,
  description: name,
  inputSchema: { type: 'object' },
  permission: 'auto',
  mutating: false,
  async execute() {
    return '';
  },
});

async function gateWith(surface: Tool[], catalog: Tool[]) {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-gate-reach-'));
  dirs.push(projectRoot);
  let ext: AgentExtension | undefined;
  installDesignTurnGate({
    pipelines: { toolCall: { use: () => undefined } },
    extensions: { register: (e: AgentExtension) => (ext = e) },
    hasTool: () => true,
  });
  const ctx = {
    projectRoot,
    tools: surface,
    catalogTools: catalog,
    meta: { designTurnGate: { writes: ['site/index.html'], seq: 1, lastWriteSeq: 1 } },
  } as unknown as Context;
  return () => ext?.beforeTurnEnd?.(ctx as never, 1);
}

describe('design turn gate reachability', () => {
  it('stays silent when the inspect tool is registered but not offered to this run', async () => {
    // A pinned surface without the tool_use gateway reaches exactly itself.
    const turnEnd = await gateWith([tool('write')], [tool('write'), tool('design_reference')]);
    expect(await turnEnd()).toBeUndefined();
  });

  it('stays silent when the catalog the run reaches leaves the inspect tool out', async () => {
    // Quick-style surface: the gateway opens the session catalog, which lacks the tool.
    const turnEnd = await gateWith([tool('write'), tool('tool_use')], [tool('write')]);
    expect(await turnEnd()).toBeUndefined();
  });

  it('still holds the turn when the run can reach the inspect tool', async () => {
    const turnEnd = await gateWith(
      [tool('write'), tool('tool_use')],
      [tool('write'), tool('design_reference')],
    );
    expect(await turnEnd()).toContain(
      'design_reference {action:"inspect", file:"site/index.html"}',
    );
  });
});
