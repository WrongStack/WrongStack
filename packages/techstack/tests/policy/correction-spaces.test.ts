import { expect, it } from 'vitest';
import { selectCorrection } from '../../src/policy/correction.js';
import type { EcosystemId } from '../../src/types.js';

const correct = (ecosystem: EcosystemId, requested: string, releases = ['7.0.5']) =>
  selectCorrection(
    {
      id: 'd',
      workspaceId: 'w',
      ecosystem,
      name: 'pkg',
      direct: true,
      sourceType: 'registry',
      scope: 'runtime',
      status: 'unknown',
      requested,
      locked: '7.0.1',
      evidence: [],
    },
    ['7.0.5'],
    releases,
  );

it.each([
  ['ruby', '>= 7.0'],
  ['ruby', '~> 7.0, >= 7.0.1'],
  ['elixir', '>= 7.0.0 and < 8.0.0'],
  ['elixir', '~> 6.0 or ~> 7.0'],
  ['rust', '>= 7.0, < 8.0'],
  ['python', '>= 7.0, < 8.0'],
  ['npm', '>= 7.0.0 < 8.0.0'],
] as const)('finds the fix within a %s constraint with spaces: %s', (ecosystem, requested) => {
  expect(correct(ecosystem, requested)).toBe('7.0.5');
});

// One exact version is how the project is written, not a statement about newer versions.
it.each([
  ['npm', '7.0.1'],
  ['npm', '=7.0.1'],
  ['python', '==7.0.1'],
  ['ruby', '= 7.0.1'],
  ['elixir', '== 7.0.1'],
  ['rust', '=7.0.1'],
  ['php', '7.0.1'],
  ['dotnet', '7.0.1'],
  ['maven', '7.0.1'],
] as const)('finds the fix for an exact %s version: %s', (ecosystem, requested) => {
  expect(correct(ecosystem, requested)).toBe('7.0.5');
});

it.each([
  ['ruby', '>= 7.0, < 7.0.4'],
  ['elixir', '>= 7.0.0 and < 7.0.4'],
  ['ruby', '~> 7.0.0, != 7.0.5'],
] as const)('offers nothing the %s constraint excludes: %s', (ecosystem, requested) => {
  expect(correct(ecosystem, requested)).toBeUndefined();
});
