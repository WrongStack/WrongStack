import { expect, it } from 'vitest';
import { runsVerification } from '../src/review-verify-command.js';

it.each([
  'bun test',
  'cd packages/app && bun run test',
  'bun --bun run vitest run src/a.test.ts',
  'CI=1 npx vitest run',
  'python -m pytest -q | tail -5',
  './node_modules/.bin/eslint src',
  'echo start; cargo clippy',
  'timeout 60 go test ./...',
  'pnpm run build',
])('counts `%s` as a check', (command) => {
  expect(runsVerification(command)).toBe(true);
});

it.each([
  'echo "please run vitest"',
  'git commit -m "fix lint"',
  'grep -rn pytest docs',
  'npm install --save-dev vitest',
  'cat tsc.log',
  'pnpm run dev',
  'ls',
  '',
])('does not count `%s`', (command) => {
  expect(runsVerification(command)).toBe(false);
});
