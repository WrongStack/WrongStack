import { expect, it } from 'vitest';
import { tryParseTestJson } from '../src/verification/test-output-parser.js';

it('retains failed suite status when no aggregate counters are supplied', () => {
  const parsed = tryParseTestJson(
    JSON.stringify({
      testResults: [
        { status: 'passed', assertionResults: [{ status: 'passed' }] },
        { status: 'failed', assertionResults: [], message: 'Cannot load test module' },
      ],
    }),
    'suite',
  );
  expect(parsed?.failed).toBeGreaterThan(0);
});
