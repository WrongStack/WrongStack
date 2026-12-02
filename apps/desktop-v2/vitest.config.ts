import { defineConfig } from 'vitest/config';
import { getVitestMaxWorkers } from '../../vitest.workers.ts';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}'],
    maxWorkers: getVitestMaxWorkers(),
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'engine/**/*.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportOnFailure: true,
      thresholds: { lines: 62, branches: 54, functions: 50, statements: 60 },
    },
  },
});
