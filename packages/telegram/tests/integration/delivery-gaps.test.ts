/**
 * What got lost without a word: the last notification of a closing session,
 * messages without text, and the end of a long message.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelegramApiMessage } from '../../src/api-client.js';
import { TelegramBot } from '../../src/bot.js';
import { TelegramBotOutbound } from '../../src/bot-queue.js';
import plugin from '../../src/index.js';
import { incomingText } from '../../src/text-format.js';
import { makeTelegramApproveTool } from '../../src/tools/telegram-approve.js';
import { makeTelegramSendTool } from '../../src/tools/telegram-send.js';

const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never;
const message: TelegramApiMessage = { message_id: 7, chat: { id: 9, type: 'private' }, date: 1 };
const makeBot = (onMessage = vi.fn()) =>
  new TelegramBot({
    token: 'test:t0k3n',
    pollIntervalSec: 1,
    allowedUsers: new Set(),
    allowedChats: new Set(),
    bufferSize: 10,
    log,
    onMessage,
  });

type Listener = (event: Record<string, unknown>) => void;
async function setUp(config: Record<string, unknown>) {
  const listeners = new Map<string, Listener>();
  await plugin.setup({
    log,
    tools: { register: vi.fn(), unregister: vi.fn() },
    slashCommands: { register: vi.fn(), unregister: vi.fn() },
    registerSystemPromptContributor: () => vi.fn(),
    onConfigChange: () => vi.fn(),
    emitCustom: vi.fn(),
    events: {
      on: (name: string, listener: Listener) => {
        listeners.set(name, listener);
        return () => listeners.delete(name);
      },
    },
    config: {
      extensions: {
        telegram: {
          botToken: 'test:t0k3n',
          notifyChatId: '999',
          singleInstanceLock: false,
          offsetStoragePath: '',
          ...config,
        },
      },
    },
  } as never);
  return listeners;
}

describe('notifications', () => {
  const realFetch = globalThis.fetch;
  let sent: string[];
  beforeEach(() => {
    sent = [];
    globalThis.fetch = vi.fn(async (url: string, init?: RequestInit) => {
      const send = String(url).includes('/sendMessage');
      if (send) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        init?.signal?.throwIfAborted();
        sent.push(String(init?.body));
      }
      const result = send ? message : String(url).includes('getUpdates') ? [] : { id: 1 };
      return { ok: true, json: async () => ({ ok: true, result }) };
    }) as never;
  });
  afterEach(async () => {
    await plugin.teardown?.({ log } as never);
    globalThis.fetch = realFetch;
  });

  it('holds the closing session until its notification was sent', async () => {
    const listeners = await setUp({ notifyOnSessionEnd: true });
    const work: Promise<void>[] = [];
    listeners.get('session.ended')?.({
      id: 'sess_1',
      usage: { input: 1, output: 2 },
      waitUntil: (promise: Promise<void>) => work.push(promise),
    });
    expect(work).toHaveLength(1);
    await Promise.all(work);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('Session ended');
  });

  it('does not hold it for a notification that is switched off', async () => {
    const listeners = await setUp({ notifyOnSessionEnd: false });
    const waitUntil = vi.fn();
    listeners.get('session.ended')?.({ id: 's', usage: { input: 1, output: 2 }, waitUntil });
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it('reports a long tool, but not the approval the user just gave', async () => {
    const listeners = await setUp({ longToolThresholdMs: 10 });
    for (const name of ['telegram_approve', 'bash'])
      listeners.get('tool.executed')?.({ name, ok: true, durationMs: 50, output: 'x' });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toContain('bash');
  });
});

it('flush gives up after its limit', async () => {
  const bot = makeBot();
  bot.sendMessage = () => new Promise(() => undefined);
  const outbound = new TelegramBotOutbound({ bot, log });
  outbound.enqueueNotification('9', 'stuck');
  const started = Date.now();
  await outbound.flush(80);
  expect(Date.now() - started).toBeGreaterThanOrEqual(75);
});

describe('incoming messages without text', () => {
  it.each([
    [{ text: 'hello' }, 'hello'],
    [{ photo: [{}] }, '[Photo: not available, only text messages are read]'],
    [
      { photo: [{}], caption: 'why is this red?' },
      '[Photo: not available, only text messages are read]\nwhy is this red?',
    ],
    [
      { document: { file_name: 'log.txt' } },
      '[File "log.txt": not available, only text messages are read]',
    ],
    [{ voice: {} }, '[Voice message: not available, only text messages are read]'],
    [{ sticker: { emoji: '👍' } }, '[Sticker 👍: not available, only text messages are read]'],
    [{}, undefined],
  ])('reads %j', (parts, text) => {
    expect(incomingText({ ...message, ...parts })).toBe(text);
  });

  it('hands a photo with a caption to the agent, and an edit replaces the original', async () => {
    const bot = makeBot();
    const updates = [
      { update_id: 1, message: { ...message, photo: [{}], caption: 'look' } },
      { update_id: 2, message: { ...message, message_id: 8, text: 'delpoy' } },
      { update_id: 3, edited_message: { ...message, message_id: 8, text: 'deploy' } },
    ];
    Object.assign(bot, { api: { getUpdates: async () => updates } });
    await bot.poller.poll();
    expect(bot.getMessages().map((m) => m.text)).toEqual([
      'deploy',
      '[Photo: not available, only text messages are read]\nlook',
    ]);
  });
});

describe('outgoing text', () => {
  const run = { signal: new AbortController().signal } as never;

  it('tells the agent that a long message was cut', async () => {
    const bot = makeBot();
    bot.sendMessage = async () => ({ ok: true, result: message });
    const tool = makeTelegramSendTool({
      bot,
      getDefaultChatId: () => '9',
      maxMessageLength: 100,
      log,
    });
    await expect(
      tool.execute({ message: 'a '.repeat(80) }, {} as never, run),
    ).resolves.toMatchObject({
      ok: true,
      truncated: true,
      hint: expect.stringContaining('160 characters'),
    });
    await expect(tool.execute({ message: 'short' }, {} as never, run)).resolves.not.toHaveProperty(
      'truncated',
    );
  });

  it('writes an approval prompt without stray markup', async () => {
    const bot = makeBot();
    let text = '';
    bot.sendMessageWithKeyboard = async (_chat, body) => {
      text = body;
      throw new Error('stop here');
    };
    const tool = makeTelegramApproveTool({
      bot,
      getDefaultChatId: () => '9',
      maxMessageLength: 4000,
      log,
    });
    await expect(tool.execute({ prompt: 'Deploy?' }, {} as never, run)).rejects.toThrow(
      'stop here',
    );
    expect(text).toContain('Auto-denies in 60s.');
    expect(text).not.toContain('_');
  });
});
