import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import root from '../../../../vitest.config.js';
import browser from '../../../webui/vitest.config.js';

// Probe the resolved globs with future paths, not just files already in the inventory.
function owns(
  file: string,
  rules:
    | { include?: readonly string[] | undefined; exclude?: readonly string[] | undefined }
    | undefined,
) {
  const matches = (pattern: string) => posix.matchesGlob(file, pattern);
  if (!rules?.include) throw new Error('Missing explicit include globs');
  return rules.include.some(matches) && !rules.exclude?.some(matches);
}

describe('test and coverage ownership', () => {
  it.each([
    ['tests/pure/example.test.ts', 'root-node'],
    ['tests/server/example.test.ts', 'server-node'],
    ['tests/future/example.test.tsx', 'browser-jsdom'],
    ['tests/example.test.ts', 'browser-jsdom'],
  ])('collects %s once', (file, expected) => {
    const owners: string[] = [];
    for (const project of root.test?.projects ?? []) {
      if (typeof project !== 'object' || !('test' in project) || !project.test) {
        throw new Error('Expected inline root projects');
      }
      if (
        owns(`packages/webui/${file}`, {
          ...project.test,
          exclude: [...(root.test?.exclude ?? []), ...(project.test.exclude ?? [])],
        })
      )
        owners.push('root-node');
    }
    for (const project of browser.test?.projects ?? []) {
      if (
        typeof project !== 'object' ||
        !('test' in project) ||
        typeof project.test?.name !== 'string'
      ) {
        throw new Error('Expected named inline WebUI projects');
      }
      if (owns(file, project.test)) owners.push(project.test.name);
    }
    expect(owners).toEqual([expected]);
  });

  it.each([
    ['webui/src/stores/example.ts', false],
    ['project-surfaces/src/example.tsx', false],
    ['webui-server/src/server/example.ts', true],
    ['tools/src/grep.ts', true],
  ])('measures %s in one coverage report', (file, isRoot) => {
    expect(owns(`packages/${file}`, root.test?.coverage)).toBe(isRoot);
    expect(owns(posix.relative('webui', file), browser.test?.coverage)).toBe(!isRoot);
  });
});
