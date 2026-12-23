import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { resolveHostSubagentSkillResolution } from '../src/host-context.js';

it('gives a subagent a skill about an MCP tool only while that tool is registered', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-fleet-mcp-skill-'));
  try {
    const deps = {
      projectRoot: root,
      cwd: root,
      skillLoader: {
        find: async (name: string) => ({ name, description: 'd', requiredTools: ['inbox'] }),
        readSaveBody: async () => 'Call `inbox` before you edit shared files.',
      },
    } as never;
    const role = 'mesh-role';
    const roster = { [role]: { name: role, role, skillPool: ['mesh'] } as never };
    const resolve = (tools: string[]) =>
      resolveHostSubagentSkillResolution(deps, roster, { name: role, role } as never, tools);

    expect((await resolve(['read', 'mcp__agora-mesh__inbox'])).selected).toEqual(['mesh']);
    expect((await resolve(['read'])).dropped).toEqual({ mesh: 'missing-tool' });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
