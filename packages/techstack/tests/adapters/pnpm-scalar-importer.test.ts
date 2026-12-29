import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { npmAdapter } from '../../src/adapters/npm.js';

it('reads the one-line entries of an older pnpm lock, and keeps workspace links apart', async () => {
  const root = await mkdtemp(join(tmpdir(), 'techstack-pnpm-'));
  try {
    const dependencies = { '@scope/core': '^1.0.0', react: '^18.0.0' };
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'x', dependencies }));
    await writeFile(
      join(root, 'pnpm-lock.yaml'),
      [
        "lockfileVersion: '5.4'",
        'importers:',
        '  .:',
        '    dependencies:',
        "      '@scope/core': link:packages/core",
        '      react: 18.2.0',
        '',
      ].join('\n'),
    );
    const rows = await npmAdapter.inventory(
      {
        id: 'w',
        relativeRoot: '.',
        ecosystem: 'npm',
        confidence: 1,
        manifests: ['package.json'],
        lockfiles: ['pnpm-lock.yaml'],
        coverage: 'full',
      },
      { projectRoot: root },
    );
    expect(rows.map((row) => [row.name, row.locked, row.sourceType])).toEqual([
      ['@scope/core', undefined, 'workspace'],
      ['react', '18.2.0', 'registry'],
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
