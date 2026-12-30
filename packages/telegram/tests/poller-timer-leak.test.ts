import { describe, expect, it } from 'vitest';
import { Poller } from '../src/poller.js';

describe('Telegram Poller schedulePoll timer overwrite regression', () => {
  it('clears an existing pollTimer before scheduling a new one', async () => {
    let pollCalls = 0;
    const poller = new Poller({
      api: () =>
        ({
          safeBaseUrl: 'https://t.local',
          async getUpdates() {
            pollCalls++;
            return [];
          },
          async getMe() {
            return { id: 1, username: 'bot' };
          },
        }) as never,
      log: { info() {}, warn() {}, error() {}, debug() {} } as never,
      controller: new AbortController(),
      onCallbackQuery: async () => {},
      onMessageUpdate: async () => {},
      pollIntervalMs: 30,
      standbyRetryMs: 30,
    });

    (poller as unknown as { pollActive: boolean }).pollActive = true;
    poller.schedulePoll();
    poller.schedulePoll();
    poller.schedulePoll();
    await new Promise((r) => setTimeout(r, 45));
    poller.stop();
    expect(pollCalls).toBe(1);
  });
});
