import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Gives every worker its own ~/.wrongstack, so tests never write to the real one.
    setupFiles: ['../../vitest.setup.ts'],
    include: ['src/**/__tests__/**/*.test.ts'],
    environment: 'node',
    globals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'json-summary'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/__tests__/**', 'src/**/*.example.ts', 'src/**/index.ts', 'src/types.ts'],
      thresholds: {
        lines: 100,
        functions: 100,
        branches: 100,
        statements: 100,
      },
    },
  },
});
