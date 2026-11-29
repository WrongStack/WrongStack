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
