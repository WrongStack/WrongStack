import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageVitestConfig } from '../../vitest.package.ts';

// Reuses the root aliases/setup so `vitest --root .` from this directory
// mocks the same `core/src/...` modules the root run does.
export default packageVitestConfig(path.dirname(fileURLToPath(import.meta.url)));
