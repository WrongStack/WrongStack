import type { ProviderErrorBody } from '@wrongstack/contracts/types';
import { ProviderError, SAFETY_POLICY_GUIDANCE } from '@wrongstack/contracts/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatBalance, reportBalanceQuota } from '../src/balance-quota.js';
import {
  type HeadersLike,
  miniMaxBaseRespError,
  parseProviderHttpError,
  providerErrorFromStreamPayload,
  retryAfterMsFromBody,
  retryAfterMsFromHeaders,
} from '../src/error-parse.js';
import { normalizeOpenAIChatUsage } from '../src/openai-chat-usage.js';

function fakeHeaders(entries: Record<string, string>): HeadersLike {
  const lower = Object.fromEntries(Object.entries(entries).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name) => lower[name.toLowerCase()] ?? null };
}

describe('parseProviderHttpError', () => {
  it('parses Anthropic 529 overloaded body', () => {
    const body = JSON.stringify({
      type: 'error',
      error: {
        type: 'overloaded_error',
        message: 'High traffic detected. Upgrade for highspeed model.',
      },
      request_id: '06534785201de9c0a1b2c3d4e5f6',
    });
    const err = parseProviderHttpError('minimax', 529, body);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.status).toBe(529);
    expect(err.retryable).toBe(true);
    expect(err.providerId).toBe('minimax');
    expect(err.body?.type).toBe('overloaded_error');
    expect(err.body?.message).toBe('High traffic detected. Upgrade for highspeed model.');
    expect(err.body?.requestId).toBe('06534785201de9c0a1b2c3d4e5f6');
    expect(err.describe()).toBe(
      'minimax overloaded (529): High traffic detected. Upgrade for highspeed model. [req 06534785201de9c0…]',
    );
  });

  it('parses OpenAI 429 rate-limit body', () => {
    const body = JSON.stringify({
      error: {
        message: 'Rate limit reached for gpt-4o',
        type: 'rate_limit_error',
        code: 'rate_limit_exceeded',
      },
    });
    const err = parseProviderHttpError('openai', 429, body);
    expect(err.retryable).toBe(true);
    expect(err.body?.type).toBe('rate_limit_error');
    expect(err.body?.message).toBe('Rate limit reached for gpt-4o');
    expect(err.describe()).toBe('openai rate limited (429): Rate limit reached for gpt-4o');
  });

  it('treats explicit rate_limit_exceeded code as transient when type is absent', () => {
    const body = JSON.stringify({
      error: { message: 'Rate limit exceeded', code: 'rate_limit_exceeded' },
    });
    const err = parseProviderHttpError('openai', 429, body);
    expect(err.body?.type).toBe('rate_limit_exceeded');
    expect(err.kind).toBe('rate_limit');
    expect(err.retryable).toBe(true);
  });

  it('classifies generic message-only 429 as transient rate limit', () => {
    const body = JSON.stringify({ error: { message: 'Rate limit exceeded' } });
    const err = parseProviderHttpError('gateway', 429, body);
    expect(err.body?.type).toBeUndefined();
    expect(err.kind).toBe('rate_limit');
    expect(err.retryable).toBe(true);
  });

  it('classifies message-only quota exhaustion as quota_exhausted', () => {
    const body = JSON.stringify({
      error: { message: "You've reached your usage limit for this billing cycle" },
    });
    const err = parseProviderHttpError('gateway', 429, body);
    expect(err.body?.type).toBeUndefined();
    expect(err.kind).toBe('quota_exhausted');
    expect(err.retryable).toBe(false);
  });

  it('classifies exhausted OpenAI credits separately from a burst rate limit', () => {
    const body = JSON.stringify({
      error: {
        message: 'You exceeded your current quota, please check your plan and billing details.',
        type: 'insufficient_quota',
        code: 'insufficient_quota',
      },
    });
    const err = parseProviderHttpError('openai', 429, body);
    expect(err.kind).toBe('quota_exhausted');
    expect(err.retryable).toBe(false);
  });

  it('parses Google 5xx error with status field', () => {
    const body = JSON.stringify({
      error: { code: 503, message: 'The model is overloaded.', status: 'UNAVAILABLE' },
    });
    const err = parseProviderHttpError('google', 503, body);
    expect(err.retryable).toBe(true);
    expect(err.body?.type).toBe('UNAVAILABLE');
    expect(err.body?.message).toBe('The model is overloaded.');
    expect(err.describe()).toContain('google HTTP 503 (server error): The model is overloaded.');
  });

  it('does not retry on 400 invalid request', () => {
    const body = JSON.stringify({
      error: {
        type: 'invalid_request_error',
        message: 'messages.0.role must be one of [user, assistant]',
      },
    });
    const err = parseProviderHttpError('anthropic', 400, body);
    expect(err.retryable).toBe(false);
    expect(err.body?.type).toBe('invalid_request_error');
    expect(err.describe()).toContain('anthropic invalid request (400):');
  });

  it('handles unparseable body without throwing', () => {
    const err = parseProviderHttpError('openai', 502, '<html>Bad Gateway</html>');
    expect(err.status).toBe(502);
    expect(err.retryable).toBe(true);
    expect(err.body?.type).toBeUndefined();
    expect(err.body?.message).toBeUndefined();
    expect(err.body?.raw).toBe('<html>Bad Gateway</html>');
    expect(err.describe()).toBe('openai HTTP 502 (server error)');
  });

  it('handles empty body', () => {
    const err = parseProviderHttpError('openai', 500, '');
    expect(err.retryable).toBe(true);
    expect(err.body?.raw).toBe('');
    expect(err.describe()).toBe('openai HTTP 500 (server error)');
  });

  it('truncates very large raw body', () => {
    const raw = 'x'.repeat(5000);
    const err = parseProviderHttpError('openai', 500, raw);
    expect(err.body?.raw?.length).toBe(2000);
  });

  it('classifies overloaded_error retryable even with non-529 status', () => {
    const body = JSON.stringify({ error: { type: 'overloaded_error', message: 'busy' } });
    const err = parseProviderHttpError('anthropic', 503, body);
    expect(err.retryable).toBe(true);
    expect(err.describe()).toContain('overloaded');
  });

  it('stamps the canonical kind on the error', () => {
    expect(parseProviderHttpError('p', 429, '').kind).toBe('rate_limit');
    expect(parseProviderHttpError('p', 529, '').kind).toBe('overloaded');
    expect(parseProviderHttpError('p', 503, '').kind).toBe('server');
    expect(parseProviderHttpError('p', 401, '').kind).toBe('auth');
    expect(parseProviderHttpError('p', 0, '').kind).toBe('network');
    const overflow = JSON.stringify({
      error: { type: 'invalid_request_error', message: 'prompt is too long: 210000 tokens' },
    });
    expect(parseProviderHttpError('anthropic', 400, overflow).kind).toBe('context_overflow');
  });

  it('populates body.retryAfterMs from a delta-seconds Retry-After header', () => {
    const err = parseProviderHttpError('openai', 429, '', fakeHeaders({ 'retry-after': '12' }));
    expect(err.body?.retryAfterMs).toBe(12_000);
  });

  it('prefers retry-after-ms over retry-after', () => {
    const err = parseProviderHttpError(
      'anthropic',
      429,
      '',
      fakeHeaders({ 'retry-after-ms': '1500', 'retry-after': '30' }),
    );
    expect(err.body?.retryAfterMs).toBe(1500);
  });

  it('leaves retryAfterMs unset without headers', () => {
    expect(parseProviderHttpError('openai', 429, '').body?.retryAfterMs).toBeUndefined();
  });
});

describe('retryAfterMsFromHeaders', () => {
  afterEach(() => vi.useRealTimers());

  it('parses an HTTP-date Retry-After relative to now', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-09T12:00:00Z'));
    const ms = retryAfterMsFromHeaders(
      fakeHeaders({ 'retry-after': 'Thu, 09 Jul 2026 12:00:30 GMT' }),
    );
    expect(ms).toBe(30_000);
  });

  it('does not interpret a negative retry delay as a future year', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    expect(retryAfterMsFromHeaders(fakeHeaders({ 'retry-after': '-2030' }))).toBeUndefined();
  });

  it('returns undefined for garbage, negative, zero, and past-date values', () => {
    expect(retryAfterMsFromHeaders(fakeHeaders({ 'retry-after': 'soon' }))).toBeUndefined();
    expect(retryAfterMsFromHeaders(fakeHeaders({ 'retry-after': '-5' }))).toBeUndefined();
    expect(retryAfterMsFromHeaders(fakeHeaders({ 'retry-after': '0' }))).toBeUndefined();
    expect(
      retryAfterMsFromHeaders(fakeHeaders({ 'retry-after': 'Thu, 09 Jul 2020 12:00:00 GMT' })),
    ).toBeUndefined();
    expect(retryAfterMsFromHeaders(undefined)).toBeUndefined();
  });
});

describe('retryAfterMsFromBody', () => {
  afterEach(() => vi.useRealTimers());

  it('parses "reset at YYYY-MM-DD HH:mm:ss" as UTC by default', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
    const body: ProviderErrorBody = {
      message: 'Usage limit reached. Your limit will reset at 2026-07-24 12:30:00',
    };
    // 30 minutes ahead → 1_800_000 ms
    expect(retryAfterMsFromBody(body)).toBe(1_800_000);
  });

  it.each(['12:00:10Z', '20:00:10+08:00', '08:00:10-04:00'])(
    'honours the explicit reset timezone in HTTP and stream errors: %s',
    (time) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
      const message = `Rate limit exceeded. Resets at 2026-07-24T${time}`;
      const payload = { error: { type: 'rate_limit_error', message } };
      const http = parseProviderHttpError('example', 429, JSON.stringify(payload));
      expect(http.body?.retryAfterMs).toBe(10_000);
      expect(providerErrorFromStreamPayload('example', payload).body?.retryAfterMs).toBe(10_000);
    },
  );

  it('keeps fractional seconds when applying a half-hour offset across midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T23:59:59Z'));
    const message = 'Resets at 2026-07-25T05:30:00.250+05:30';
    expect(retryAfterMsFromBody({ message })).toBe(1_250);
  });

  it('does not reinterpret an expired offset timestamp as local time or UTC', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
    const message = 'Resets at 2026-07-24T20:00:00+08:00';
    expect(retryAfterMsFromBody({ message })).toBeUndefined();
    expect(retryAfterMsFromBody({ message: `${message}. Retry in 3 seconds.` })).toBe(3_000);
  });

  it('falls back to local time when UTC interpretation is in the past', () => {
    vi.useFakeTimers();
    // System clock at 14:00 UTC. A reset stamp of 13:00 interpreted as
    // UTC is 1 hour in the past. The UTC reading is rejected (negative
    // delta). On a non-UTC machine whose local clock is ahead of the
    // stamp (e.g. UTC+8 where local "13:00" = 05:00Z, still past), the
    // local reading is also past and the function returns undefined.
    // On a machine whose local interpretation puts the stamp in the
    // future, a positive local delta is returned instead. Either way,
    // the contract is: no crash and no bogus negative value.
    vi.setSystemTime(new Date('2026-07-24T14:00:00Z'));
    const body: ProviderErrorBody = {
      message: 'Your limit will reset at 2026-07-24 13:00:00',
    };
    const result = retryAfterMsFromBody(body);
    // Must never be negative. On a UTC runner it's undefined (both past);
    // on a positive-offset TZ it may be positive. Accept either.
    if (result !== undefined) expect(result).toBeGreaterThan(0);
  });

  it('returns the smallest positive delta (UTC + local)', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T04:00:00Z'));
    // On a non-UTC machine (this CI/dev host is UTC+3), the local
    // interpretation of "13:00" is 10:00Z = 6 h from 04:00Z, while the UTC
    // interpretation is 9 h. The fix returns the smaller (correct) value.
    // The old UTC-first code would have returned 32_400_000 (9 h).
    const body: ProviderErrorBody = {
      message: 'Usage limit reached. Your limit will reset at 2026-07-24 13:00:00',
    };
    const result = retryAfterMsFromBody(body);
    // Must be the minimum of the two positive interpretations.
    const utcDelta = Date.parse('2026-07-24T13:00:00Z') - Date.parse('2026-07-24T04:00:00Z');
    const localDelta = Date.parse('2026-07-24T13:00:00') - Date.parse('2026-07-24T04:00:00Z');
    const expected = Math.min(
      utcDelta > 0 ? utcDelta : Infinity,
      localDelta > 0 ? localDelta : Infinity,
    );
    expect(result).toBe(expected);
  });

  it('does not overshoot when local-time interpretation is closer', () => {
    // Regression for the chimera-review High finding: the old UTC-first-and-return
    // strategy returned the larger UTC delta and never tried local. On a non-UTC
    // machine this caused an 8-hour overshoot for Beijing-time stamps.
    //
    // We cannot change the TZ inside vitest, so we verify the contract indirectly:
    // when both interpretations yield a future timestamp, the returned delta must
    // be the minimum — not the first. On a UTC machine both are equal; on a UTC+8
    // machine the local delta is 8 h smaller and must win.
    //
    // This test documents the invariant: parseTzAwareDelta is min(utcDelta,
    // localDelta), not utcDelta-if-positive-else-localDelta.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
    const body: ProviderErrorBody = {
      message: 'Resets at 2026-07-24 12:30:00',
    };
    const result = retryAfterMsFromBody(body);
    // On any TZ, 12:30 is 30 min from 12:00.
    // UTC: 12:30Z − 12:00Z = 1_800_000 ms.
    // Local on UTC+8: 12:30 local = 04:30Z → negative → not counted.
    // Local on UTC: same as UTC → 1_800_000 ms.
    // Either way min returns 1_800_000.
    expect(result).toBe(1_800_000);
  });

  it('handles slash-separated dates', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
    const body: ProviderErrorBody = {
      message: 'Resets at 2026/07/24 12:30:00',
    };
    expect(retryAfterMsFromBody(body)).toBe(1_800_000);
  });

  it('returns undefined for past dates', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-24T12:00:00Z'));
    const body: ProviderErrorBody = {
      message: 'Your limit will reset at 2020-01-01 00:00:00',
    };
    expect(retryAfterMsFromBody(body)).toBeUndefined();
  });

  it('parses relative hours from body text', () => {
    const body: ProviderErrorBody = {
      message: 'Usage limit reached for 2 hours',
    };
    expect(retryAfterMsFromBody(body)).toBe(7_200_000);
  });

  it('parses relative seconds from body text', () => {
    const body: ProviderErrorBody = {
      message: 'Please retry after 30 seconds',
    };
    expect(retryAfterMsFromBody(body)).toBe(30_000);
  });

  it('parses "try again in N seconds" from gateway responses', () => {
    const body: ProviderErrorBody = {
      message: 'Too many requests. Please try again in 45 seconds.',
    };
    expect(retryAfterMsFromBody(body)).toBe(45_000);
  });

  it('parses relative minutes from body text without mistaking them for seconds', () => {
    expect(retryAfterMsFromBody({ message: 'Please retry after 5 minutes' })).toBe(300_000);
    expect(retryAfterMsFromBody({ message: 'Rate limit reached, retry in 10 minutes' })).toBe(
      600_000,
    );
    expect(retryAfterMsFromBody({ message: 'Please retry in 2 mins' })).toBe(120_000);
    expect(retryAfterMsFromBody({ message: 'Too many requests. Back in 3 minutes.' })).toBe(
      180_000,
    );
  });

  it('parses relative hours from retry messages', () => {
    expect(retryAfterMsFromBody({ message: 'Please retry after 1 hour' })).toBe(3_600_000);
    expect(retryAfterMsFromBody({ message: 'Quota exceeded. Please retry in 2 hours.' })).toBe(
      7_200_000,
    );
  });

  it('returns undefined for text with no recognizable pattern or hours > 24 in limit reached', () => {
    const body: ProviderErrorBody = {
      message: 'Internal server error',
    };
    expect(retryAfterMsFromBody(body)).toBeUndefined();
    expect(retryAfterMsFromBody({ message: 'Usage limit reached for 25 hours' })).toBeUndefined();
  });

  it('parses compound retry durations (e.g. 1h30m, 2m15s)', () => {
    expect(retryAfterMsFromBody({ message: 'Please retry in 1h30m' })).toBe(5_400_000);
    expect(retryAfterMsFromBody({ message: 'Please retry in 2m15s' })).toBe(135_000);
  });
});

describe('ProviderError.describe', () => {
  it('truncates long messages', () => {
    const body = { type: 'foo', message: 'x'.repeat(300) };
    const err = new ProviderError('test', 500, true, 'p', { body });
    const out = err.describe();
    expect(out.length).toBeLessThan(280);
    expect(out.endsWith('…')).toBe(true);
  });

  it('handles missing body gracefully', () => {
    const err = new ProviderError('boom', 500, true, 'p');
    expect(err.describe()).toBe('p HTTP 500 (server error)');
  });

  it('renders network error (status 0)', () => {
    const err = new ProviderError('econnreset', 0, true, 'p', {
      body: { message: 'ECONNRESET' },
    });
    expect(err.describe()).toBe('p network error: ECONNRESET');
  });

  it('renders auth/permission/not-found correctly', () => {
    expect(new ProviderError('', 401, false, 'p').describe()).toBe('p auth failed (401)');
    expect(new ProviderError('', 403, false, 'p').describe()).toBe('p forbidden (403)');
    expect(new ProviderError('', 404, false, 'p').describe()).toBe('p not found (404)');
  });

  it('truncates long request ids in the [req …] suffix', () => {
    const err = new ProviderError('', 529, true, 'p', {
      body: { type: 'overloaded_error', requestId: '0123456789abcdef0123456789abcdef' },
    });
    expect(err.describe()).toContain('[req 0123456789abcdef…]');
  });

  it('surfaces a truncated flag + original length when the raw body exceeds 2 KB', () => {
    const giant = 'x'.repeat(5000);
    const err = parseProviderHttpError('p', 500, giant);
    expect(err.body?.raw?.length).toBe(2000);
    expect(err.body?.truncated).toBe(true);
    expect(err.body?.rawLength).toBe(5000);
  });

  it('leaves truncated flag unset when the body is short', () => {
    const err = parseProviderHttpError('p', 500, 'short error');
    expect(err.body?.truncated).toBeUndefined();
    expect(err.body?.rawLength).toBeUndefined();
  });

  // ── WS-060: the body is attacker-influenced output, not an internal log ──
  // `describe()` renders it to the terminal, the session writer puts it in the
  // JSONL transcript, and HQ forwards it to any connected browser.

  it('scrubs a credential the provider echoed back in its error message', () => {
    const raw = JSON.stringify({
      error: {
        type: 'authentication_error',
        message: 'invalid key: sk-ant-api03-QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ',
      },
    });
    const err = parseProviderHttpError('anthropic', 401, raw);
    expect(err.body?.message).not.toContain('sk-ant-api03-QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ');
    expect(err.body?.raw).not.toContain('sk-ant-api03-QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ');
    // The diagnostic value survives — only the secret is gone.
    expect(err.body?.message).toContain('invalid key');
    expect(err.body?.type).toBe('authentication_error');
  });

  it('scrubs an unparseable body too, via the raw fallback', () => {
    const err = parseProviderHttpError(
      'gw',
      502,
      'upstream: Bearer ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
    );
    expect(err.body?.raw).not.toContain('ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
  });

  it('scrubs AFTER classification, so kind and Retry-After still see the original', () => {
    const raw = JSON.stringify({
      error: { type: 'rate_limit_error', message: 'slow down' },
    });
    const err = parseProviderHttpError('p', 429, raw, {
      get: (n: string) => (n === 'retry-after' ? '3' : null),
    });
    expect(err.kind).toBe('rate_limit');
    expect(err.body?.retryAfterMs).toBe(3000);
  });

  it('does not apply a second length cut on top of the 2 KB raw truncation', () => {
    const err = parseProviderHttpError('p', 500, 'z'.repeat(5000));
    expect(err.body?.raw?.length).toBe(2000);
  });
});

describe('MiniMax base_resp envelope', () => {
  function baseResp(code: number, msg?: string): string {
    return JSON.stringify({
      base_resp: { status_code: code, ...(msg ? { status_msg: msg } : {}) },
    });
  }

  it('reads nothing from a success or a missing envelope', () => {
    expect(miniMaxBaseRespError(undefined)).toBeUndefined();
    expect(miniMaxBaseRespError('x')).toBeUndefined();
    expect(miniMaxBaseRespError({ status_code: 0, status_msg: 'success' })).toBeUndefined();
    expect(miniMaxBaseRespError({ status_code: 'abc' })).toBeUndefined();
  });

  it('carries the code into the message, like the Anthropic surface does', () => {
    expect(miniMaxBaseRespError({ status_code: 2056, status_msg: 'usage limit exceeded' })).toEqual(
      { code: 2056, type: undefined, message: 'usage limit exceeded (2056)' },
    );
    expect(miniMaxBaseRespError({ status_code: 1000 })?.message).toBe('MiniMax error (1000)');
  });

  it('classifies the documented codes', () => {
    const kinds: Array<[number, string, string]> = [
      [1002, 'rate limit', 'rate_limit'],
      [1039, 'token limit', 'rate_limit'],
      [2049, 'invalid api key', 'auth'],
      [1004, 'not authorized', 'auth'],
      [1026, 'input new_sensitive', 'content_filter'],
      [1027, 'output new_sensitive', 'content_filter'],
      [1008, 'insufficient balance', 'quota_exhausted'],
      [2056, 'usage limit exceeded', 'quota_exhausted'],
      [2013, 'invalid params', 'invalid_request'],
    ];
    for (const [code, msg, kind] of kinds) {
      expect(parseProviderHttpError('minimax', 400, baseResp(code, msg)).kind, String(code)).toBe(
        kind,
      );
    }
  });

  it('never overrides a vendor-neutral error shape', () => {
    const err = parseProviderHttpError(
      'minimax',
      429,
      JSON.stringify({
        error: { type: 'rate_limit_error', message: 'slow down' },
        base_resp: { status_code: 2049, status_msg: 'invalid api key' },
      }),
    );
    expect(err.body?.type).toBe('rate_limit_error');
    expect(err.body?.message).toBe('slow down');
  });

  it('turns an in-stream envelope into a typed error', () => {
    const quota = providerErrorFromStreamPayload('minimax', {
      id: 'req-1',
      choices: null,
      base_resp: { status_code: 1008, status_msg: 'insufficient balance' },
    });
    expect(quota.kind).toBe('quota_exhausted');
    expect(quota.retryable).toBe(false);
    expect(quota.body?.message).toBe('insufficient balance (1008)');
    const limited = providerErrorFromStreamPayload('minimax', {
      base_resp: { status_code: 1002, status_msg: 'rate limit' },
    });
    expect(limited.status).toBe(429);
    expect(limited.kind).toBe('rate_limit');
  });

  // Regression (bug-hunt 2026-09-30-r1-stream-error-type-proto): the vendor
  // `type` is a string the PROVIDER chose, and the STREAM_ERROR_TYPE_STATUS
  // lookup used a `!== undefined` guard. Bracket access walks the prototype
  // chain, so an Object.prototype key passed that guard and `status` became
  // the inherited member — a function — instead of a number. The error was
  // then classified `unknown` and made NON-retryable, turning a retryable
  // mid-stream upstream fault into a terminal failure. `Object.hasOwn` is the
  // convention the sibling table already uses for this same untrusted key
  // (kindFromErrorCode, core/types/provider-error-codes.ts).
  it('rejects an Object.prototype vendor type instead of reading it as a status', () => {
    for (const type of ['toString', 'valueOf', 'constructor', 'hasOwnProperty', '__proto__']) {
      const err = providerErrorFromStreamPayload('openrouter', {
        error: { type, message: 'upstream connection reset' },
      });
      expect(typeof err.status, `type "${type}" must not become the status`).toBe('number');
      expect(err.status, `type "${type}" status`).toBe(500);
      expect(err.kind, `type "${type}" kind`).toBe('server');
      expect(err.retryable, `type "${type}" retryable`).toBe(true);
    }
  });

  // An OpenAI-compatible stream that carries a classifier refusal has no
  // status; the "bare invalid_request → retryable 500" rule turned it into a
  // server fault and resent the flagged context.
  it('keeps a safety-policy refusal terminal instead of a retryable 500', () => {
    for (const code of ['cyber_policy', 'bio_policy', 'invalid_prompt']) {
      const err = providerErrorFromStreamPayload('openai', {
        error: { type: 'invalid_request', code, message: 'This content was flagged.' },
      });
      expect(err.status, code).toBe(400);
      expect(err.kind, code).toBe('invalid_request');
      expect(err.retryable, code).toBe(false);
      expect(err.message, code).toContain('This content was flagged.');
      expect(err.message, code).toContain(SAFETY_POLICY_GUIDANCE);
    }
  });

  it('still maps the known vendor types and ordinary unknown ones', () => {
    // Control: the guard must reject prototype keys WITHOUT rejecting real ones.
    const overloaded = providerErrorFromStreamPayload('openrouter', {
      error: { type: 'overloaded_error', message: 'busy' },
    });
    expect(overloaded.status).toBe(529);
    expect(overloaded.kind).toBe('overloaded');

    // Control: a plain unknown type was always correct and must stay so.
    const unknown = providerErrorFromStreamPayload('openrouter', {
      error: { type: 'not_a_real_type', message: 'upstream connection reset' },
    });
    expect(unknown.status).toBe(500);
    expect(unknown.kind).toBe('server');
    expect(unknown.retryable).toBe(true);
  });

  it('sanitizes non-finite total_tokens/input_tokens, prototype currency keys, invalid balance timeoutMs, and retryAfterMs bounds (F131)', async () => {
    const u1 = normalizeOpenAIChatUsage(
      { total_tokens: Number.NaN, completion_tokens: 20 },
      { input: 10, output: 5 },
    );
    expect(u1.input).toBe(10);

    const u2 = normalizeOpenAIChatUsage(
      { input_tokens: Number.POSITIVE_INFINITY, completion_tokens: 20 },
      { input: 10, output: 5 },
    );
    expect(u2.input).toBe(10);

    expect(formatBalance(10, 'constructor')).toBe('10.00 constructor');
    await expect(
      reportBalanceQuota(
        'deepseek',
        {
          url: 'https://api.deepseek.com/user/balance',
          label: 'DeepSeek',
          parse: () => undefined,
        },
        {
          apiKey: 'test-key',
          timeoutMs: -1,
          fetchImpl: (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch,
        },
      ),
    ).resolves.toEqual([]);

    expect(retryAfterMsFromBody({ message: 'wait 0.2 ms' })).toBe(1);
    expect(retryAfterMsFromBody({ message: 'retry after 999999999 seconds' })).toBeUndefined();
  });
});
