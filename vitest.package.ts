import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import rootConfig from './vitest.config.ts';

const repoRoot = path.dirname(fileURLToPath(import.meta.url));

/**
 * Vitest config for running ONE package from its own directory
 * (`cd packages/<name> && bunx vitest run --root . <file>`).
 *
 * A package without a `vitest.config.ts` gets NO config in that mode: the root
 * `resolve.alias` map is not applied, so `@wrongstack/core/*` resolves through
 * `package.json` exports to `dist/`. Tests that `vi.mock('../../core/src/...')`
 * then mock a module the code under test never loads, and fail (or pass by
 * accident). This helper reuses the root config verbatim (aliases, pool,
 * timeouts, env) and only re-anchors the file globs and setup files to the
 * package. It is not read when Vitest runs from the repo root, so root-run
 * behaviour is unchanged.
 *
 * `mergeConfig` is deliberately not used: it concatenates arrays, which would
 * keep the root's repo-relative `include`/`setupFiles` and break them once
 * `root` moves to the package directory.
 *
 * Usage (packages/<name>/vitest.config.ts):
 *   export default packageVitestConfig(path.dirname(fileURLToPath(import.meta.url)));
 */
export function packageVitestConfig(packageDir: string) {
  const { projects: _repoProjects, ...shared } = rootConfig.test ?? {};
  return defineConfig({
    ...rootConfig,
    root: packageDir,
    test: {
      ...shared,
      include: ['tests/**/*.test.{ts,tsx}', 'src/**/__tests__/**/*.test.{ts,tsx}'],
      setupFiles: [path.join(repoRoot, 'vitest.setup.ts')],
      globalSetup: [path.join(repoRoot, 'vitest.globalTeardown.ts')],
      // The root coverage block carries repo-wide include globs and an
      // aggregate threshold; neither is meaningful for a single package.
      coverage: { provider: 'v8', reporter: ['text'], include: ['src/**/*.{ts,tsx}'] },
    },
  });
}
