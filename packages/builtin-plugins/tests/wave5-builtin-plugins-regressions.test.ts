import { describe, expect, it } from 'vitest';
import { resolveAutoReviewConfig } from '../src/auto-review-config.js';
import { resolveSpecialistTriggerConfig } from '../src/specialist-trigger-rules.js';

describe('Wave 5 builtin-plugins regressions (F1002, F1003)', () => {
  it('F1002: resolveSpecialistTriggerConfig falls back on fractional (0, 1) values', () => {
    const out = resolveSpecialistTriggerConfig({
      enabled: true,
      maxConcurrent: 0.5,
      maxPerSession: 0.5,
      debounceMs: 0.5,
    });
    expect(out.maxConcurrent).toBeGreaterThan(0);
    expect(out.maxPerSession).toBeGreaterThan(0);
    expect(out.debounceMs).toBeGreaterThan(0);
  });

  it('F1003: resolveAutoReviewConfig falls back on fractional (0, 1) values', () => {
    const out = resolveAutoReviewConfig(
      { maxFilesPerBatch: 0.5, maxConcurrentReviews: 0.5 } as never,
      {} as never,
    );
    expect(out.maxFilesPerBatch).toBeGreaterThan(0);
    expect(out.maxConcurrentReviews).toBeGreaterThan(0);
  });
});
