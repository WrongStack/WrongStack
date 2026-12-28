import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_CATALOG,
  ESSENTIAL_ROLES,
  PROFILE_SKILLS,
  rosterPlacement,
} from '@wrongstack/agent-catalog';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  dispatchAgent,
  rosterDispatchCatalog,
  rosterRoleMenu,
} from '../../coordination/src/dispatcher.js';
import { FLEET_ROSTER } from '../../coordination/src/fleet.js';
import { DefaultSkillLoader } from '../../core/src/execution/skill-loader.js';
import { resolveHostSubagentSkillResolution } from '../src/host-context.js';
import type { MultiAgentDeps } from '../src/host-types.js';

let projectRoot: string;
let loader: DefaultSkillLoader;
beforeEach(() => {
  projectRoot = mkdtempSync(join(tmpdir(), 'roster-test-'));
  loader = new DefaultSkillLoader({
    paths: {
      inProjectSkills: join(projectRoot, 'project'),
      globalSkills: join(projectRoot, 'user'),
    } as ConstructorParameters<typeof DefaultSkillLoader>[0]['paths'],
    bundledDir: fileURLToPath(new URL('../../core/skills/', import.meta.url)),
    foreignSources: false,
    readClaudeSkills: false,
  });
});
afterEach(() => rmSync(projectRoot, { recursive: true, force: true }));

it('separates automatic routing from explicit profiles without hiding project roles', async () => {
  const ids = Object.keys(AGENT_CATALOG);
  expect(ids.filter((r) => rosterPlacement(r) === 'specialist')).toHaveLength(50);
  expect(ids.filter((r) => rosterPlacement(r) === 'redesigned')).toHaveLength(9);
  expect(new Set(ESSENTIAL_ROLES).size).toBe(20);
  expect([...ESSENTIAL_ROLES, ...Object.keys(PROFILE_SKILLS)].sort()).toEqual(ids.sort());
  expect(Object.keys(rosterDispatchCatalog(FLEET_ROSTER)).sort()).toEqual(
    [...ESSENTIAL_ROLES].sort(),
  );
  expect(rosterRoleMenu({ ...FLEET_ROSTER, custom: { name: 'Custom' } })).toContain('custom');
  expect(rosterRoleMenu(FLEET_ROSTER)).not.toContain('database');
  expect(ESSENTIAL_ROLES).toContain((await dispatchAgent('SQL database schema migration')).role);
});

function resolve(
  role: string,
  tools?: string[],
  skillLoader: MultiAgentDeps['skillLoader'] = loader,
) {
  const cfg = FLEET_ROSTER[role];
  if (!cfg) throw new Error(role);
  return resolveHostSubagentSkillResolution(
    { projectRoot, skillLoader } as MultiAgentDeps,
    FLEET_ROSTER,
    { ...cfg, skillNames: [] },
    tools ?? cfg.tools,
  );
}

it('injects each mandatory body in full even with an empty per-spawn list', async () => {
  for (const [role, names] of Object.entries(PROFILE_SKILLS)) {
    expect(FLEET_ROSTER[role]?.prompt?.trim(), role).toBeTruthy();
    const result = await resolve(role);
    expect(result.selected, role).toEqual(names);
    for (const name of names)
      expect(result.content.includes((await loader.readBody(name)).trim()), role).toBe(true);
  }
});

it('refuses missing, shadowed, incompatible, empty and oversized requirements', async () => {
  await expect(resolve('database', [])).rejects.toThrow('missing-capability');
  const manifest = await loader.find('database-development');
  if (!manifest) throw new Error('missing fixture');
  vi.spyOn(loader, 'find')
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ ...manifest, source: 'project' });
  await expect(resolve('database')).rejects.toThrow('database-development');
  await expect(resolve('database')).rejects.toThrow('database-development');
  vi.spyOn(loader, 'readBody').mockResolvedValueOnce('  ').mockResolvedValueOnce('x'.repeat(16000));
  await expect(resolve('database')).rejects.toThrow('empty');
  await expect(resolve('database')).rejects.toThrow('budget');
  await expect(
    resolveHostSubagentSkillResolution({ projectRoot } as MultiAgentDeps, FLEET_ROSTER, {
      name: 'Database',
      role: 'database',
      skillNames: [],
    }),
  ).rejects.toThrow('loader');
});
