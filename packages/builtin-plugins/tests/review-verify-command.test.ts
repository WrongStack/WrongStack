import { expect, it } from 'vitest';
import { runsVerification } from '../src/review-verify-command.js';

it.each([
  'bun test',
  'command tsc --noEmit',
  'env CI=1 pnpm exec eslint src',
  'echo "first; second" && bun --filter app run typecheck',
  'npm run test:unit',
  '"./node_modules/.bin/vitest" run',
  'cd packages/app && bun run test',
  'bun --bun run vitest run src/a.test.ts',
  'CI=1 npx vitest run',
  'python -m pytest -q | tail -5',
  './node_modules/.bin/eslint src',
  'echo start; cargo clippy',
  'timeout 60 go test ./...',
  'pnpm run build',
  '(cd packages/app && bun test)',
  'if bun test; then echo ok; fi',
  'uv run pytest -q',
  'time bun test',
  'npx cross-env CI=1 vitest run',
  'node node_modules/vitest/vitest.mjs run',
  'bash -c "cd app && bun test"',
  'bun ../../scripts/bun-typecheck.mjs --noEmit',
  'bun run --filter app test',
  'pnpm -r test',
  'npm t',
])('counts `%s` as a check', (command) => {
  expect(runsVerification(command)).toBe(true);
});

it.each([
  'echo "please run vitest"',
  'git commit -m "fix lint"',
  'grep -rn pytest docs',
  'npm install --save-dev vitest',
  'cat tsc.log',
  'echo "example && vitest"',
  "printf 'example; pytest | jest'",
  String.raw`echo \; vitest`,
  'echo "test\nvitest"',
  'cd packages/vitest',
  'node scripts/inspect.js eslint',
  'npm run dev -- lint',
  'command -v tsc',
  'echo ok # && vitest',
  'pnpm run dev',
  'echo "(bun test)"',
  'uv add pytest',
  'bash -c "echo vitest"',
  'bash scripts/deploy.sh',
  'node scripts/latest.js',
  'ls',
  '',
])('does not count `%s`', (command) => {
  expect(runsVerification(command)).toBe(false);
});
