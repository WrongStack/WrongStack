import { describe, expect, it } from 'vitest';
import { type CronListResult, renderCronList } from '../src/cron-slash.js';

function makeJob(
  overrides: Partial<CronListResult['jobs'][number]> = {},
): CronListResult['jobs'][number] {
  return {
    name: 'test-job',
    intervalMs: 30_000,
    action: 'check_health',
    enabled: true,
    lastRun: null,
    nextRun: new Date(Date.now() + 60_000).toISOString(),
    runCount: 0,
    overdue: false,
    ...overrides,
  };
}

function snapshot(jobs: CronListResult['jobs']): CronListResult {
  return {
    ok: true,
    count: jobs.length,
    maxConcurrent: 5,
    jobs: jobs.flat(),
  };
}

describe('renderCronList', () => {
  it('shows empty message when no jobs', () => {
    const result = snapshot([]);
    const output = renderCronList(result);

    expect(output).toContain('none scheduled');
    expect(output).toContain('Max per session: 5');
    expect(output).toContain('session_wakeup');
  });

  it('renders a one-shot wakeup (interval 0) as "once"', () => {
    const output = renderCronList(snapshot([makeJob({ name: 'wk-3', intervalMs: 0 })]));
    expect(output).toContain('wk-3');
    expect(output).toContain('once');
    expect(output).not.toContain('0ms');
  });

  it('renders a single active job', () => {
    const result = snapshot([
      makeJob({ name: 'health-check', intervalMs: 30_000, action: 'check_health', runCount: 12 }),
    ]);
    const output = renderCronList(result);

    expect(output).toContain('health-check');
    expect(output).toContain('30.0s');
    expect(output).toContain('runs: 12');
    expect(output).toContain('1 job');
    expect(output).toContain('1 enabled');
    expect(output).toContain('0 overdue');
    expect(output).toMatch(/🟢.*active/);
  });

  it('shows overdue state', () => {
    const past = new Date(Date.now() - 120_000).toISOString();
    const result = snapshot([makeJob({ name: 'stale-job', nextRun: past, overdue: true })]);
    const output = renderCronList(result);

    expect(output).toContain('stale-job');
    expect(output).toContain('1 overdue');
    expect(output).toMatch(/🔶.*overdue/);
  });

  it('shows disabled state', () => {
    const result = snapshot([makeJob({ name: 'paused-job', enabled: false })]);
    const output = renderCronList(result);

    expect(output).toContain('paused-job');
    expect(output).toContain('0 enabled');
    expect(output).toMatch(/🔴.*disabled/);
  });

  it('renders multiple jobs with summary counts', () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const result = snapshot([
      makeJob({ name: 'job-a', enabled: true, overdue: false, runCount: 5 }),
      makeJob({ name: 'job-b', enabled: true, overdue: true, nextRun: past, runCount: 3 }),
      makeJob({ name: 'job-c', enabled: false, runCount: 0 }),
    ]);
    const output = renderCronList(result);

    expect(output).toContain('3 jobs');
    expect(output).toContain('2 enabled');
    expect(output).toContain('1 overdue');
    expect(output).toContain('8 total runs');
    expect(output).toMatch(/🟢.*job-a/);
    expect(output).toMatch(/🔶.*job-b/);
    expect(output).toMatch(/🔴.*job-c/);
  });

  it('handles very long names and actions', () => {
    const longName = 'x'.repeat(60);
    const longAction = 'y'.repeat(80);
    const result = snapshot([makeJob({ name: longName, action: longAction })]);
    const output = renderCronList(result);

    // Long names and actions should be truncated (≤24 chars for name, ≤50 for action)
    expect(output).not.toContain(longName);
    expect(output).toContain('…');
  });

  it('formats various intervals', () => {
    const result = snapshot([
      makeJob({ name: 'fast', intervalMs: 1000 }),
      makeJob({ name: 'medium', intervalMs: 300_000 }),
      makeJob({ name: 'slow', intervalMs: 7_200_000 }),
    ]);
    const output = renderCronList(result);

    expect(output).toContain('1.0s');
    expect(output).toContain('5.0m');
    expect(output).toContain('2.0h');
  });

  it('carries an interval that rounds up to 60 into the next unit', () => {
    // session_wakeup accepts fractional every_s: 59.97 s and 3599.97 s are valid.
    const output = renderCronList(
      snapshot([
        makeJob({ name: 'near-minute', intervalMs: 59_970 }),
        makeJob({ name: 'near-hour', intervalMs: 3_599_970 }),
      ]),
    );
    expect(output).toMatch(/near-minute\s+1\.0m\s/);
    expect(output).toMatch(/near-hour\s+1\.0h\s/);
    expect(output).not.toContain('60.0s');
    expect(output).not.toContain('60.0m');
  });

  it('carries next/last run times that round to 60m or 24h into the next unit', () => {
    const now = Date.now();
    const output = renderCronList(
      snapshot([
        makeJob({
          name: 'near-hour',
          nextRun: new Date(now + 59 * 60_000 + 40_000).toISOString(),
          lastRun: new Date(now - 59 * 60_000 - 40_000).toISOString(),
        }),
        // delay_s may be up to 86_400, so a wakeup 23h40m out is valid.
        makeJob({
          name: 'near-day',
          nextRun: new Date(now + 23 * 3_600_000 + 2_400_000).toISOString(),
        }),
      ]),
    );
    expect(output).toMatch(/near-hour.*next:1h\s+last:1h ago/);
    expect(output).not.toMatch(/\b60m\b/);
    expect(output).not.toMatch(/next:24h/);
  });
});
