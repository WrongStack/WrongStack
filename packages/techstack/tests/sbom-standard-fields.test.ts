import { expect, it } from 'vitest';
import { toCycloneDX, toSpdx } from '../src/sbom.js';
import type { Snapshot } from '../src/types.js';

const snapshot = (createdAt: string, license = 'MIT'): Snapshot => ({
  id: 's',
  projectId: 'p',
  targetRoot: '.',
  fingerprint: 'f',
  createdAt,
  adapterVersion: '1',
  coverage: 'full',
  workspaces: [],
  findings: [],
  dependencies: [
    {
      id: 'd',
      workspaceId: 'w',
      ecosystem: 'npm',
      name: 'pkg',
      direct: true,
      sourceType: 'registry',
      scope: 'runtime',
      status: 'current',
      license,
      evidence: [],
    },
  ],
});

it('writes the SPDX creation time without fractional seconds', () => {
  const created = (at: string) => toSpdx(snapshot(at)).creationInfo.created;
  expect(created(new Date(0).toISOString())).toBe('1970-01-01T00:00:00Z');
  expect(created('2026-01-01T10:20:30Z')).toBe('2026-01-01T10:20:30Z');
});

it('names only licenses that are on the SPDX list by id', () => {
  const read = (license: string) => {
    const at = snapshot('2026-01-01T00:00:00Z', license);
    return [toSpdx(at).packages[0]?.licenseDeclared, toCycloneDX(at).components[0]?.licenses?.[0]];
  };
  for (const id of [
    'GPL-2.0-only',
    'GPL-3.0-or-later',
    'LGPL-2.0-only',
    'LGPL-2.1-or-later',
    'LGPL-3.0-only',
    'AGPL-3.0-or-later',
  ])
    expect(read(id)).toEqual([id, { license: { id } }]);
  for (const name of ['GPL-2.1-only', 'AGPL-2.0-only', 'AGPL-2.1-or-later'])
    expect(read(name)).toEqual(['NOASSERTION', { license: { name } }]);
});
