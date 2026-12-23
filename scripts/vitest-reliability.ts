import type { Reporter, TestModule } from 'vitest/node';

type Outcome = { state: string; retries: number; duration: number };

// A retry means the first attempt failed, even when the final result was green.
export function summarizeReliability(outcomes: Outcome[]) {
  const cases = outcomes.filter((t) => t.state === 'passed' || t.state === 'failed');
  const retried = cases.filter((t) => t.retries > 0);
  const recovered = retried.filter((t) => t.state === 'passed').length;
  const failed = cases.filter((t) => t.state === 'failed').length;
  const durations = cases.map((t) => t.duration).sort((a, b) => a - b);
  return {
    executed: cases.length,
    firstFailures: failed + recovered,
    firstFailureRate: cases.length ? (failed + recovered) / cases.length : null,
    retries: retried.reduce((n, t) => n + t.retries, 0),
    retried: retried.length,
    recovered,
    recoveryRate: retried.length ? recovered / retried.length : null,
    failed,
    p95Ms: durations[Math.ceil(durations.length * 0.95) - 1] ?? null,
  };
}

export default class ReliabilityReporter implements Reporter {
  onTestRunEnd(modules: readonly TestModule[], errors: readonly unknown[], reason: string) {
    const outcomes: Outcome[] = [];
    const retryIds: string[] = [];
    for (const mod of modules) {
      for (const test of mod.children.allTests()) {
        const diag = test.diagnostic();
        const retries = diag?.retryCount ?? 0;
        outcomes.push({ state: test.result().state, retries, duration: diag?.duration ?? 0 });
        if (retries && retryIds.length < 20) retryIds.push(test.id);
      }
    }
    process.stdout.write(
      '[test-reliability] ' +
        JSON.stringify({
          ...summarizeReliability(outcomes),
          reason,
          unhandledErrors: errors.length,
          retryIds,
        }) +
        '\n',
    );
  }
}
