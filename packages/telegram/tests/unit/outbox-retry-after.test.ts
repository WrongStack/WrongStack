import { afterEach, expect, it, vi } from 'vitest';
import { TelegramApiClient } from '../../src/api-client.js';
import { TelegramOutbox } from '../../src/outbox.js';

const log: ConstructorParameters<typeof TelegramOutbox>[0]['log'] = {
  level: 'error',
  trace() {},
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return this;
  },
};
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it.each([29, 30, 31])('never retries before a Telegram cooldown of %i seconds', async (seconds) => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
  vi.spyOn(Math, 'random').mockReturnValue(0.25);
  const attempts: number[] = [];
  const api = new TelegramApiClient({
    token: 'fixture',
    fetch: async () => {
      attempts.push(Date.now());
      if (Date.now() < seconds * 1000) {
        return Response.json(
          {
            ok: false,
            error_code: 429,
            description: 'Too many requests',
            parameters: { retry_after: seconds },
          },
          { status: 429 },
        );
      }
      return Response.json({ ok: true, result: { message_id: 1, chat: { id: 123 } } });
    },
  });
  const result = new TelegramOutbox({ api: () => api, log })
    .sendMessage(123, 'fixture text')
    .catch((error: unknown) => error);
  await vi.runAllTimersAsync();
  if (seconds <= 30) {
    expect(await result).toMatchObject({ ok: true });
    expect(attempts).toEqual([0, 30_000]);
  } else {
    expect(attempts, 'do not retry early when the server minimum exceeds the local cap').toEqual([
      0,
    ]);
    expect(await result).toMatchObject({ errorCode: 429, retryAfterSeconds: seconds });
  }
});

it.each([
  { seconds: 30, code: undefined, expected: [0, 30_000] },
  { seconds: 31, code: undefined, expected: [0] },
  { seconds: 30, code: 400, expected: [0] },
])(
  'uses HTTP 429 only as a fallback (retry_after=$seconds, error_code=$code)',
  async ({ seconds, code, expected }) => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const attempts: number[] = [];
    const api = new TelegramApiClient({
      token: 'fixture',
      fetch: async () => {
        attempts.push(Date.now());
        if (attempts.length === 1) {
          return Response.json(
            { ok: false, error_code: code, parameters: { retry_after: seconds } },
            { status: 429 },
          );
        }
        return Response.json({ ok: true, result: { message_id: 1, chat: { id: 123 } } });
      },
    });
    const result = new TelegramOutbox({ api: () => api, log })
      .sendMessage(123, 'fixture text')
      .catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(attempts).toEqual(expected);
    if (expected.length === 1) {
      expect(await result).toMatchObject({
        httpStatus: 429,
        errorCode: code,
        retryAfterSeconds: seconds,
      });
    } else {
      expect(await result).toMatchObject({ ok: true });
    }
  },
);
