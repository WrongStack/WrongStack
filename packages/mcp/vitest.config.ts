import { defineConfig } from 'vitest/config';
import { getVitestMaxWorkers } from '../../vitest.workers.ts';

export default defineConfig({
  test: {
    // Gives every worker its own ~/.wrongstack, so tests never write to the real one.
    setupFiles: ['../../vitest.setup.ts'],
    maxWorkers: getVitestMaxWorkers(),
    // As in the root config: the 5 s default fails restart and lock tests on a busy machine.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary'],
      reportOnFailure: true,
      include: ['src/**/*.ts'],
      exclude: [
        // Barrel re-export — no runnable code
        'src/index.ts',
        'src/transport.ts',
        // Type-only modules — interfaces only, no runnable code
        'src/contracts.ts',
        'src/registry-slots.ts',
        'src/registry-types.ts',
        // Test helpers — only exist to support tests, not production code
        'src/test-helpers/**',
      ],
      thresholds: {
        lines: 100,
        functions: 100,
        statements: 100,
        branches: 100,
      },
    },
  },
});
