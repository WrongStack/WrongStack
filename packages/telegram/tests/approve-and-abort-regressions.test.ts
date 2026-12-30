import { describe, expect, it } from 'vitest';
import { TelegramApiClient, TelegramNetworkError } from '../src/api-client.js';
import { makeTelegramApproveTool } from '../src/tools/telegram-approve.js';

describe('telegram approve NaN timeout and custom abort reason regressions', () => {
  it('falls back to 60s when telegram_approve receives NaN timeout_ms', async () => {
    const sentTexts: string[] = [];
    let seenExpiresAt: number | undefined;
    const bot = {
      awaitApproval(req: { expiresAt: number }) {
        seenExpiresAt = req.expiresAt;
        return Promise.resolve({ decision: 'approved', responderUserId: '1' });
      },
      bindApprovalPrompt: () => true,
      cancelApproval() {},
      async sendMessageWithKeyboard(_chatId: unknown, text: string) {
        sentTexts.push(text);
        return { result: { message_id: 1 } };
      },
      async editMessageReplyMarkup() {},
    };
    const tool = makeTelegramApproveTool({
      bot: bot as never,
      getDefaultChatId: () => '123',
      log: { info() {}, warn() {}, error() {}, debug() {} } as never,
    });
    await tool.execute({ prompt: 'Deploy?', timeout_ms: Number.NaN }, {} as never);
    expect(Number.isFinite(seenExpiresAt)).toBe(true);
    expect(sentTexts[0]).toContain('Auto-denies in 60s.');
  });

  it('marks TelegramNetworkError.aborted=true for custom abort reasons', async () => {
    const ac = new AbortController();
    ac.abort(new Error('cancelled'));
    const client = new TelegramApiClient({
      token: 'tok',
      fetchImpl: async (_u, init) => {
        throw init?.signal?.reason;
      },
    });
    await expect(client.sendMessage(1, 'hi', { signal: ac.signal })).rejects.toMatchObject({
      aborted: true,
    });
    try {
      await client.sendMessage(1, 'hi', { signal: ac.signal });
    } catch (err) {
      expect(err).toBeInstanceOf(TelegramNetworkError);
      expect((err as TelegramNetworkError).aborted).toBe(true);
    }
  });
});
