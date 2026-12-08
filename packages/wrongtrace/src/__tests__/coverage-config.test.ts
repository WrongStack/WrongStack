import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';

interface CoverageConfig {
  test?: { coverage?: { exclude?: readonly string[] } };
}

// Dynamic file-URL import: a literal '.ts' specifier is rejected by the test
// tsconfig, and the config lives outside its src/ rootDir.
const here = dirname(fileURLToPath(import.meta.url));
const configUrl = pathToFileURL(resolve(here, '../../vitest.config.ts')).href;
const module = (await import(configUrl)) as { default?: CoverageConfig };
const exclude: readonly string[] = module.default?.test?.coverage?.exclude ?? [];

it('keeps type-only and barrel files out of the coverage gate', () => {
  expect(exclude, 'barrel index files have no runtime statements to cover').toContain(
    'src/**/index.ts',
  );
  expect(exclude, 'src/types.ts is type-only and must not lower coverage').toContain(
    'src/types.ts',
  );
});
