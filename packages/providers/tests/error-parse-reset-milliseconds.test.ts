import { expect, it } from 'vitest';
import {
  parseProviderHttpError,
  providerErrorFromStreamPayload,
  retryAfterMsFromBody,
} from '../src/error-parse.js';

it.each([
  ['15s500ms', 15_500],
  ['15.5s', 15_500],
  ['1m15.5s', 75_500],
  ['0.0001s', 1],
  ['0.0s', undefined],
  ['23.5h30m', 86_400_000],
  ['24h0.5s', undefined],
] as const)(
  'preserves the full quota reset duration %s in HTTP and stream errors',
  (duration, expected) => {
    const message = `Rate limit exceeded. Your quota will reset after ${duration}.`;
    const payload = { error: { type: 'rate_limit_error', message } };
    const http = parseProviderHttpError('google', 429, JSON.stringify(payload));
    const stream = providerErrorFromStreamPayload('google', payload);
    expect(http.body?.retryAfterMs).toBe(expected);
    expect(stream.body?.retryAfterMs).toBe(expected);
  },
);

it.each([
  ['Quota resets in 5ms', 5],
  ['Quota resets in 1m500ms', 60_500],
  ['Quota resets in 0ms', undefined],
  ['Quota resets in 5m', 300_000],
  ['Quota resets in 2h7m23s', 7_643_000],
  ['Please retry after 5ms', 5],
  ['Quota resets in 25h', undefined],
])('preserves reset duration units in %s', (message, expected) => {
  expect(retryAfterMsFromBody({ message: message as string })).toBe(expected);
});
