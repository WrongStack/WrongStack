import { describe, expect, it } from 'vitest';
import { abortableSleep } from '../src/api-client.js';
import { TelegramNotificationChannel } from '../src/notification-channel.js';

describe('Wave 13A telegram regressions (F1198-F1199)', () => {
  it('F1198: TelegramNotificationChannel ignores Object.prototype level keys like toString', async () => {
    const sent: string[] = [];
    const channel = new TelegramNotificationChannel({
      chatId: '123',
      enqueueNotification: (_id: string, text: string) => sent.push(text),
    } as never);
    await channel.deliver({ level: 'toString' as never, body: 'hello' } as never);
    expect(sent[0]).not.toContain('function');
    expect(sent[0]).toContain('hello');
  });

  it('F1199: abortableSleep clamps delays above 32-bit timer max instead of firing immediately', async () => {
    const ac = new AbortController();
    let settled = false;
    const p = abortableSleep(2_147_483_648, ac.signal).then(
      () => {
        settled = true;
      },
      () => {},
    );
    await new Promise((r) => setTimeout(r, 25));
    ac.abort();
    await p;
    expect(settled).toBe(false);
  });
});
