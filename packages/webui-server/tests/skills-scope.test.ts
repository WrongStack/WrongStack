import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { SkillInstaller } from '@wrongstack/core/skills';
import { afterEach, beforeEach, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { DefaultSkillLoader } from '../../core/src/execution/skill-loader.js';
import { resolveWstackPaths } from '../../core/src/utils/wstack-paths.js';
import {
  handleSkillsContent,
  handleSkillsEdit,
  handleSkillsList,
} from '../src/server/skills-handlers.js';

let root: string;
const documentFor = (text: string) => '---\nname: demo\ndescription: ' + text + '\n---\n' + text;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-scope-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

async function setup() {
  const paths = resolveWstackPaths({ projectRoot: root, userHome: path.join(root, 'home') });
  const loader = new DefaultSkillLoader({ paths, readClaudeSkills: false, foreignSources: false });
  const installer = new SkillInstaller({
    manifestPath: path.join(root, 'manifest.json'),
    projectSkillsDir: paths.inProjectSkills,
    globalSkillsDir: paths.globalSkills,
    projectHash: paths.projectHash,
    skillLoader: loader,
  });
  const project = path.join(paths.inProjectSkills, 'demo', 'SKILL.md');
  const profile = path.join(paths.globalSkills, 'demo', 'SKILL.md');
  await fs.mkdir(path.dirname(project), { recursive: true });
  await fs.writeFile(project, documentFor('Project copy'));
  const imported = path.join(root, 'imported');
  await fs.mkdir(path.join(imported, 'demo'), { recursive: true });
  await fs.writeFile(path.join(imported, 'demo', 'SKILL.md'), documentFor('Profile copy'));
  await installer.importFromDir(imported, { global: true });
  const ctx = { skillLoader: loader, skillInstaller: installer, projectRoot: root };
  const call = async (handler: typeof handleSkillsContent, payload: Record<string, unknown>) => {
    const replies: Record<string, unknown>[] = [];
    const ws = {
      readyState: 1,
      send: (raw: string) => replies.push(JSON.parse(raw).payload),
    } as unknown as WebSocket;
    await handler(ws, ctx, { payload });
    return replies[0];
  };
  return { project, profile, loader, call };
}

it('separates managed copies without adding a duplicate to the runtime catalog', async () => {
  const { call, project, profile, loader } = await setup();
  const list = await call(handleSkillsList, {});
  expect(list?.['skills']).toEqual([
    expect.objectContaining({
      name: 'demo',
      source: 'project',
      path: project,
      sourceUrl: '',
      ref: '',
    }),
  ]);
  expect(list?.['shadowed']).toEqual([
    expect.objectContaining({
      name: 'demo',
      source: 'user',
      path: profile,
      description: 'Profile copy',
      sourceUrl: expect.stringMatching(/^import:/),
    }),
  ]);
  expect(await loader.list()).toHaveLength(1);
  expect((await loader.find('demo'))?.path).toBe(project);
});

it('rescans on management refresh without making ordinary list requests bypass the cache', async () => {
  const { call, project, profile } = await setup();
  await call(handleSkillsList, {});
  await fs.unlink(project);
  const added = path.join(path.dirname(path.dirname(project)), 'another');
  await fs.mkdir(added);
  await fs.writeFile(path.join(added, 'SKILL.md'), documentFor('New').replace('demo', 'another'));
  await fs.writeFile(profile, documentFor('External edit'));
  expect((await call(handleSkillsList, {}))?.['skills']).toEqual([
    expect.objectContaining({ path: project }),
  ]);
  const refreshed = await call(handleSkillsList, { refresh: true, requestId: 'rescan' });
  expect(refreshed?.['requestId']).toBe('rescan');
  expect(refreshed?.['skills']).toHaveLength(2);
  expect(refreshed?.['skills']).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: 'another', source: 'project' }),
      expect.objectContaining({ path: profile, source: 'user', description: 'External edit' }),
    ]),
  );
  expect(refreshed?.['shadowed']).toBeUndefined();
});

it('keeps foreign tool identity separate from installation provenance', async () => {
  const paths = resolveWstackPaths({ projectRoot: root, userHome: path.join(root, 'home') });
  const dir = path.join(root, '.codex', 'skills', 'demo');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), documentFor('External'));
  const skillLoader = new DefaultSkillLoader({
    paths,
    readClaudeSkills: false,
    foreignSources: ['codex'],
  });
  const frames: Array<{ payload: { skills: unknown[] } }> = [];
  const ws = {
    readyState: 1,
    send: (raw: string) => frames.push(JSON.parse(raw)),
  } as unknown as WebSocket;
  await handleSkillsList(ws, { skillLoader, skillInstaller: undefined, projectRoot: root });
  expect(frames[0]?.payload.skills).toEqual([
    expect.objectContaining({ source: 'foreign', originTool: 'codex', sourceUrl: '' }),
  ]);
});

it('keeps the active catalog when a shadowed document becomes unreadable', async () => {
  const { call, loader, profile, project } = await setup();
  await loader.list();
  await fs.rename(profile, path.join(root, 'saved-profile.md'));
  await fs.mkdir(profile);
  const list = await call(handleSkillsList, {});
  expect(list?.['skills']).toEqual([expect.objectContaining({ source: 'project', path: project })]);
  expect(list?.['shadowed']).toBeUndefined();
});

it('reads the requested copy and never falls back to another source or stale path', async () => {
  const { call, project, profile } = await setup();
  expect(await call(handleSkillsContent, { name: 'demo', source: 'user' })).toMatchObject({
    source: 'user',
    path: profile,
    body: documentFor('Profile copy'),
  });
  expect(await call(handleSkillsContent, { name: 'demo' })).toMatchObject({
    source: 'project',
    path: project,
  });
  for (const identity of [
    { source: 'bundled' },
    { source: 'project', path: profile },
    { source: 42 },
  ]) {
    expect(await call(handleSkillsContent, { name: 'demo', ...identity })).toMatchObject({
      error: expect.any(String),
      body: '',
    });
  }
});

it('refuses ambiguous or stale edits even when both bodies match', async () => {
  const { call, project, profile } = await setup();
  const expectedBody = documentFor('Project copy');
  await fs.writeFile(profile, expectedBody);
  const edit = { name: 'demo', expectedBody, body: documentFor('Updated profile') };
  for (const identity of [
    {},
    { source: 'user', path: project },
    { source: 42 },
    { source: 'project', path: profile },
  ]) {
    expect(await call(handleSkillsEdit, { ...edit, ...identity })).toMatchObject({
      success: false,
    });
  }
  expect(await call(handleSkillsEdit, { ...edit, source: 'user', path: profile })).toMatchObject({
    success: true,
  });
  expect(await fs.readFile(project, 'utf8')).toBe(expectedBody);
  expect(await fs.readFile(profile, 'utf8')).toBe(edit.body);
});
