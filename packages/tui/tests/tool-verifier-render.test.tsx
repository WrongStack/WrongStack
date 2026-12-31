import { render } from 'ink-testing-library';
import { describe, it, expect } from 'vitest';
import { ToolEntry } from '../src/components/history/tool-entry.js';
import {
  groupEntries,
  estimateRenderGroupRows,
  ToolGroup,
} from '../src/components/history/tool-group.js';
import { displayWidth } from '../src/terminal-width.js';

function check(name: string, output: string, id = 1) {
  return { id, name, output, kind: 'tool' as const, durationMs: 310, ok: true };
}
function preview(
  entry: ReturnType<typeof check>,
  width = 40,
  viewMode: 'normal' | 'minimal' | 'full' = 'normal',
) {
  const view = render(<ToolEntry entry={entry} termWidth={width} viewMode={viewMode} />);
  const frame = view.lastFrame() ?? '';
  view.unmount();
  if (viewMode !== 'full') {
    const rows = frame.split('\n');
    expect(rows).toHaveLength(
      estimateRenderGroupRows(groupEntries([entry])[0]!, width, true, viewMode),
    );
    for (const row of rows) expect(displayWidth(row)).toBeLessThanOrEqual(width);
  }
  return frame;
}

describe('verifier result cards', () => {
  it.each([32, 40, 80])('leads with the first compiler diagnostic at %i columns', (width) => {
    const context = [
      'Loading',
      'Checking',
      'Running compiler',
      'D:/projects/tui/components/config.ts(45,12): error TS2345: String expected',
    ].join('\n');
    for (const output of [
      JSON.stringify({ exit_code: 2, errors: 3, output: context }),
      'typecheck (exit_code=2 errors=3)\nerror_context:\n' + context,
    ]) {
      const entry = check('typecheck', output);
      const frame = preview(entry, width);
      expect(frame).toContain('× typecheck');
      expect(frame).toContain('3 errors');
      expect(frame).toContain('config.ts:45:12');
      expect(frame).toContain('TS2345: String expected');
      expect(frame).not.toContain('Loading');
      expect(preview(entry, width, 'minimal')).toContain('3 errors');
      expect(preview(entry, width, 'full')).toContain('Loading');
    }
  });
  it.each([
    'test: runner (status=no_tests tests_run=0)\nreport:\nstatus=no_tests',
    JSON.stringify({ status: 'no_tests', exit_code: null, tests_run: 0 }),
    JSON.stringify({ exit_code: 0, tests_run: 0, passed: 0 }),
  ])('does not present an empty test run as a pass', (output) => {
    const frame = preview(check('test', output));
    expect(frame).toContain('! test');
    expect(frame).toContain('no tests');
    expect(frame).not.toContain('passed');
  });
  it('keeps failure and warning details outside grouped successes', () => {
    const clean = check('lint', 'lint (exit_code=0 errors=0)\nreport:\nstatus=passed');
    const warn = check(
      'lint',
      'lint (exit_code=0 errors=0 warnings=1)\nreport:\nstatus=passed\nwarning_context:\nsrc/file.ts:4:2 lint/noUnusedVariables',
      2,
    );
    const fail = check('lint', JSON.stringify({ errors: 1, output: 'error: invalid input' }), 3);
    const groups = groupEntries([clean, warn, fail, { ...clean, id: 4 }]);
    expect(groups.map((g) => g.type)).toEqual(['single', 'single', 'single', 'single']);
    expect(preview(warn)).toMatch(/1 warning\s+src\/file.ts:4:2\s+lint\/noUnusedVariables/u);
  });
  it('keeps test totals in single and repeated clean runs', () => {
    const entry = check(
      'test',
      'test: vitest (status=passed exit_code=0 tests_run=39 passed=39 failed=0)\nreport:\nstatus=passed',
    );
    expect(preview(entry)).toContain('39/39 passed');
    const group = groupEntries([entry, { ...entry, id: 2 }])[0];
    if (group?.type !== 'tool-group') throw new Error('expected clean checks to group');
    const view = render(<ToolGroup data={group.data} termWidth={40} />);
    expect(view.lastFrame()?.match(/39\/39 passed/gu)).toHaveLength(2);
    view.unmount();
  });
  it('treats a nonzero formatter exit as failure without a change count', () => {
    const entry = check(
      'format',
      JSON.stringify({ exit_code: 1, files_changed: 0, output: 'Formatting failed' }),
    );
    expect(preview(entry)).toMatch(/× format.*\s+exit 1\s+Formatting failed/u);
    expect(preview(entry, 32, 'minimal')).toContain('exit 1');
  });
});

it('finds a failed test after timestamped startup output and keeps the reason', () => {
  const entry = check(
    'test',
    [
      'test: vitest (status=failed tests_run=39 passed=38 failed=1 exit_code=1)',
      'error_context:',
      '12:34:56 starting runner',
      'FAIL packages/tui/tests/forms.test.ts > saves a draft',
      'AssertionError: expected 42',
    ].join('\n'),
  );
  const frame = preview(entry, 32);
  expect(frame).toContain('1 failed · 38/39 passed');
  expect(frame).toContain('forms.test.ts');
  expect(frame).toContain('saves a draft');
  expect(frame).toContain('AssertionError: expected 42');
  expect(frame).not.toContain('12:34:56');
});
