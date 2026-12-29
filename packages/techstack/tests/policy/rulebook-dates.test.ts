import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { applyProjectPolicy } from '../../src/service/policy-phase.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'rulebook-dates-'));
  await mkdir(join(root, '.wrongstack'));
});
afterEach(async () => rm(root, { recursive: true, force: true }));

async function apply(rules: object) {
  await writeFile(
    join(root, '.wrongstack/techstack.rulebook.json'),
    JSON.stringify({ schemaVersion: '1', ...rules }),
  );
  const result = await applyProjectPolicy({
    id: 's',
    projectId: 'p',
    targetRoot: root,
    fingerprint: 'f',
    createdAt: '2026-01-01',
    adapterVersion: '1',
    coverage: 'full',
    workspaces: [],
    findings: [],
    dependencies: ['banned', 'deferred'].map((name) => ({
      id: name,
      workspaceId: 'w',
      ecosystem: 'npm',
      name,
      direct: true,
      sourceType: 'registry',
      scope: 'runtime',
      status: 'current',
      locked: '1.0.0',
      latestStable: '1.0.0',
      evidence: [],
    })),
  });
  return {
    state: result.policy?.state,
    blocks: result.dependencies.map((row) => row.policyBlock),
    notes: result.findings.map((finding) => finding.rationale),
  };
}

const past = '2020-01-01T00:00:00Z';
const future = '2999-01-01T00:00:00Z';
const ban = { selector: { name: 'banned' }, reason: 'unsafe' };
const defer = { selector: { name: 'deferred' }, reason: 'later' };

it('keeps every other rule when a deferral runs out', async () => {
  expect(await apply({ banned: [ban], deferred: [{ ...defer, until: past }] })).toEqual({
    state: 'loaded',
    blocks: ['Banned: unsafe', undefined],
    notes: ['Banned: unsafe', `Deferral ended ${past}: later`],
  });
  expect((await apply({ deferred: [{ ...defer, until: future }] })).blocks[1]).toBe(
    `Deferred until ${future}: later`,
  );
});

it('enforces a ban from its date on', async () => {
  expect((await apply({ banned: [{ ...ban, since: past }] })).blocks[0]).toBe('Banned: unsafe');
  expect(await apply({ banned: [{ ...ban, since: future }] })).toEqual({
    state: 'loaded',
    blocks: [undefined, undefined],
    notes: [`Banned from ${future}: unsafe`],
  });
});
