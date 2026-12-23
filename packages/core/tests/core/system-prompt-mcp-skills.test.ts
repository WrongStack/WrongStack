import type { SkillLoader } from '@wrongstack/contracts/types/skill';
import { expect, it } from 'vitest';
import {
  buildCompactSkillBodiesText,
  buildFullSkillBodiesText,
} from '../../src/core/system-prompt-skill-bodies.js';

const manifests = [
  { name: 'mesh', description: 'd', path: '/s/mesh/SKILL.md', source: 'project' as const },
  {
    name: 'strict-mesh',
    description: 'd',
    path: '/s/strict/SKILL.md',
    source: 'project' as const,
    requiredTools: ['mcp__agora-mesh__inbox'],
  },
];
const body = 'Call `inbox` before you edit shared files.';
const loader = {
  list: async () => manifests,
  readBody: async () => body,
  readSaveBody: async () => body,
} as unknown as SkillLoader;

it.each([
  ['full', buildFullSkillBodiesText],
  ['compact', buildCompactSkillBodiesText],
])('%s prompt keeps a skill about a registered MCP tool', async (_name, build) => {
  const connected = await build(loader, 20_000, ['read', 'mcp__agora-mesh__inbox']);
  expect(connected).toContain('## Skill: mesh');
  expect(connected).toContain('## Skill: strict-mesh');
  // The server is gone: neither skill can be followed.
  expect(await build(loader, 20_000, ['read'])).not.toContain('## Skill:');
});
