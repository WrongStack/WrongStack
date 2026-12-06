import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageVitestConfig } from '../../vitest.package.ts';

// Reuses the root aliases/setup/timeouts so `vitest --root .` from this
// directory behaves like the root run. Without it the package falls back to
// Vitest's 5 s default, which the repo-wide scan in
// tests/redaction-single-source.test.ts exceeds under a loaded full run.
export default packageVitestConfig(path.dirname(fileURLToPath(import.meta.url)));
