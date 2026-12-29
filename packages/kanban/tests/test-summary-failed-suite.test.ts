import { expect, it } from 'vitest';
import { tryParseTestJson } from '../src/verification/test-output-parser.js';

it.each([
  { statuses: ['disabled', 'todo'], extra: {}, expected: { skipped: 2 } },
  { statuses: ['unknown'], extra: { numPassedTests: 3 }, expected: { passed: 3 } },
  { statuses: [], extra: { success: true, numTotalTests: 0 }, expected: { passed: 0 } },
])('uses only reported outcomes %#', ({ statuses, extra, expected }) => {
  const assertionResults = statuses.map((status) => ({ status }));
  const report = JSON.stringify({ testResults: [{ assertionResults }], ...extra });
  expect(tryParseTestJson(report, 'suite')).toMatchObject(expected);
});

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
