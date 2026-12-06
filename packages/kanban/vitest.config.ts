import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageVitestConfig } from '../../vitest.package.ts';

// Reuses the root aliases/setup/timeouts so `vitest --root .` from this
// directory behaves like the root run (the 5 s Vitest default does not apply).
export default packageVitestConfig(path.dirname(fileURLToPath(import.meta.url)));
