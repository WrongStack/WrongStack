#!/usr/bin/env bun
// Preloaded by bunfig.toml [test] to prevent accidental execution of Bun's
// built-in test runner instead of the repository's Vitest suite.
console.error(
  'ERROR: Do not run `bun test` directly (it invokes Bun’s built-in test runner instead of Vitest).\n' +
    'Use `bun run test` or `bun --bun run vitest run <path>` instead.',
);
process.exit(1);
