import { performance } from 'node:perf_hooks';
import { expect, it, vi } from 'vitest';
import {
  createScanDeadline,
  probeTimedOutPatterns,
} from '../src/prompt-firewall/secret-detection.js';
import { withReDoSGuard } from '../src/runtime/redos-guard.js';

vi.mock('../src/runtime/redos-guard.js', () => ({ withReDoSGuard: vi.fn() }));

it('keeps a consistently slow pattern out of synchronous scans after retry', async () => {
  // Model a 300 ms match in both the combined probe and one individual pattern.
  vi.mocked(withReDoSGuard).mockImplementation(async (re, _text, budget = 250) => ({
    timedOut: re.source.includes('ghp_') && budget < 300,
    match: null,
  }));
  expect(await probeTimedOutPatterns('ordinary text')).toEqual(new Set(['github-token']));
});

it('caps each scan pass without cutting the allowance for long conversations', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  try {
    expect(createScanDeadline().deadline).toBe(250);
    expect(createScanDeadline(4_000_000).deadline).toBe(1_250);
    expect(createScanDeadline(40_000_000).deadline).toBe(1_250);
  } finally {
    clock.mockRestore();
  }
});
