import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { declaredRuntimes } from '../src/service/project-runtimes.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'techstack-runtimes-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

it.each([
  ['>=20.9', '20.9'],
  ['>= 22.1.0 <25', '22.1.0'],
  ['^22', '22'],
  ['24 || 20.x || ^22.3', '20'],
  ['20.x', '20'],
  ['<=22', undefined],
  ['*', undefined],
  ['20 || *', undefined],
  [22, undefined],
])('takes the oldest Node that engines %s accepts', async (node, expected) => {
  await writeFile(join(root, 'package.json'), JSON.stringify({ engines: { node } }));
  expect(await declaredRuntimes(root)).toEqual(expected ? { node: expected } : {});
});

it('prefers an exact pin, and declares nothing for an alias or a broken manifest', async () => {
  await writeFile(join(root, 'package.json'), '{"engines":{"node":">=18"}}');
  await writeFile(join(root, '.nvmrc'), 'v22.4.1\n');
  expect(await declaredRuntimes(root)).toEqual({ node: '22.4.1' });
  await writeFile(join(root, '.nvmrc'), 'lts/*');
  await writeFile(join(root, 'package.json'), '{');
  expect(await declaredRuntimes(root)).toEqual({});
});
