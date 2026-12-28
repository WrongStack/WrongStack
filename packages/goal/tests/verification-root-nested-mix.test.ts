import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { resolveVerificationRoot } from '../src/project-verifier.js';

let parent: string;
beforeEach(async () => {
  parent = await fs.mkdtemp(path.join(os.tmpdir(), 'nested-manifest-'));
});
afterEach(() => fs.rm(parent, { recursive: true, force: true }));

it.each(['Cargo.toml', 'go.mod', 'pyproject.toml', 'Package.swift', 'pubspec.yaml', 'mix.exs'])(
  'stops at a nested %s, which verifyGoalProject can check',
  async (manifest) => {
    const app = path.join(parent, 'services', 'app');
    await fs.mkdir(path.join(app, 'lib'), { recursive: true });
    await fs.writeFile(path.join(app, manifest), '');
    expect((await resolveVerificationRoot(path.join(app, 'lib'), parent)).root).toBe(app);
  },
);
