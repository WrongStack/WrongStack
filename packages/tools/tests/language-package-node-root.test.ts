import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { planLanguageOperation } from '../src/languages/plan.js';

// A package.json is evidence for two profiles, JavaScript and TypeScript.
let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), 'ws-node-root-')));
  await mkdir(path.join(root, 'api'));
  await writeFile(path.join(root, 'package.json'), '{"name":"x","version":"1.0.0"}');
  await writeFile(path.join(root, 'package-lock.json'), '{"lockfileVersion":3,"packages":{}}');
  await writeFile(path.join(root, 'api', 'requirements.txt'), 'requests==2.19.0\n');
});
afterEach(() => rm(root, { recursive: true, force: true }));

const plan = (options: Partial<Parameters<typeof planLanguageOperation>[0]>) =>
  planLanguageOperation({
    projectRoot: root,
    operation: 'package-add',
    operationOptions: { packages: ['lodash@4.18.1'] },
    ...options,
  });
const npm = { status: 'planned', plan: { command: 'npm' } };

it('finds a Node workspace named by its root for a package operation', async () => {
  expect(await plan({ workspace: '.' })).toMatchObject(npm);
  expect(await plan({ workspace: root })).toMatchObject(npm);
  await writeFile(path.join(root, 'tsconfig.json'), '{}');
  expect(await plan({ workspace: '.' })).toMatchObject(npm);
});

it('needs no language where only one package manager is possible', async () => {
  await rm(path.join(root, 'api'), { recursive: true });
  expect(await plan({})).toMatchObject(npm);
});

it('keeps the two profiles apart where they differ, and unknown roots unknown', async () => {
  for (const language of ['javascript', 'typescript'] as const)
    expect(await plan({ workspace: '.', language })).toMatchObject({
      ...npm,
      workspace: { language },
    });
  expect(await plan({ workspace: 'missing' })).toMatchObject({ status: 'not_found' });
  const syntax = await plan({ operation: 'syntax', workspace: '.', operationOptions: {} });
  expect(syntax.status).toBe('not_found');
});
