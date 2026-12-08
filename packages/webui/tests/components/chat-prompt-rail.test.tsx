import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createInstance } from 'i18next';
import { createRef } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { VListHandle } from 'virtua';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatPromptRail } from '../../src/components/ChatView/ChatPromptRail';
import { promptAt, promptPreview } from '../../src/components/ChatView/prompt-rail';
import type { ChatRow } from '../../src/components/ChatView/utils';
import activity from '../../src/i18n/locales/en/activity.json';
import chat from '../../src/i18n/locales/en/chat.json';
import type { ChatMessage } from '../../src/stores';

afterEach(cleanup);
const i18n = createInstance();
await i18n.init({ lng: 'en', fallbackLng: 'en', resources: { en: { chat, activity } } });

const user = (id: string, content: string, extra: Partial<ChatMessage> = {}): ChatRow => ({
  kind: 'user',
  key: id,
  message: { id, role: 'user', content, timestamp: 0, ...extra },
});
const agent = (key: string) => ({ kind: 'agent', key, items: [] }) as unknown as ChatRow;

const rows: ChatRow[] = [
  user('u1', 'first   prompt\nacross lines'),
  agent('a1'),
  user('u2', 'the full hidden instruction', {
    bugHunt: { scope: 'packages/core', maxBugs: 1, currentRound: 1 },
  }),
  agent('a2'),
  user('u3', ''),
];

function fakeList(at: { offset: number; atEnd?: boolean }) {
  const list = createRef<VListHandle>() as { current: VListHandle | null };
  list.current = {
    scrollOffset: at.offset,
    scrollSize: 1000,
    viewportSize: at.atEnd ? 1000 - at.offset : 100,
    findItemIndex: (offset: number) => Math.floor(offset / 100),
  } as unknown as VListHandle;
  return list;
}

async function mount(list: ReturnType<typeof fakeList>, onJump = vi.fn()) {
  render(
    <I18nextProvider i18n={i18n}>
      <div data-testid="surface">
        <ChatPromptRail rows={rows} list={list} onJump={onJump} />
      </div>
    </I18nextProvider>,
  );
  await act(async () => {
    await new Promise((done) => requestAnimationFrame(done));
  });
  return onJump;
}

describe('ChatPromptRail', () => {
  it('lists the prompts as their bubbles print them', async () => {
    await mount(fakeList({ offset: 0 }));
    expect(screen.getByRole('navigation', { name: 'Your prompts' })).toBeTruthy();
    expect(
      screen
        .getAllByRole('button')
        .map((tick) => [tick.getAttribute('aria-label'), tick.getAttribute('aria-description')]),
    ).toEqual([
      ['Prompt 1', 'first prompt across lines'],
      ['Prompt 2', 'Proof-Driven Bug Hunter · packages/core'],
      ['Prompt 3', 'Attachment only'],
    ]);
  });

  it('marks the prompt whose turn is at the top of the view', async () => {
    // Row 3 (the second answer) is at the top, so the second prompt is being read.
    await mount(fakeList({ offset: 300 }));
    const ticks = screen.getAllByRole('button');
    expect(ticks.map((tick) => tick.getAttribute('aria-current'))).toEqual([
      null,
      'location',
      null,
    ]);
  });

  it('marks the newest prompt at the end of the conversation', async () => {
    await mount(fakeList({ offset: 100, atEnd: true }));
    expect(screen.getAllByRole('button')[2]?.getAttribute('aria-current')).toBe('location');
  });

  it('keeps a chosen prompt marked while a field beside the transcript is typed in or pressed', async () => {
    await mount(fakeList({ offset: 100, atEnd: true }));
    const ticks = screen.getAllByRole('button');
    fireEvent.click(ticks[1]!);
    expect(ticks[1]!.getAttribute('aria-current')).toBe('location');
    const field = document.createElement('input');
    screen.getByTestId('surface').appendChild(field);
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(screen.getAllByRole('button')[1]?.getAttribute('aria-current')).toBe('location');
    await act(async () => {
      field.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(screen.getAllByRole('button')[1]?.getAttribute('aria-current')).toBe('location');
  });

  it('jumps to the row of the chosen prompt and previews it on hover', async () => {
    const onJump = await mount(fakeList({ offset: 0 }));
    const second = screen.getAllByRole('button')[1]!;
    fireEvent.mouseEnter(second);
    expect(document.querySelector('.prompt-rail-tip')?.textContent).toBe(
      '#2Proof-Driven Bug Hunter · packages/core',
    );
    fireEvent.click(second);
    expect(onJump).toHaveBeenCalledWith(2);
  });
});

describe('prompt rail model', () => {
  it('cuts a long prompt and finds the prompt above a row', () => {
    expect(promptPreview('a'.repeat(400), 10)).toBe(`${'a'.repeat(9)}…`);
    const entries = [{ target: 0 }, { target: 2 }, { target: 4 }];
    expect(promptAt(entries, 1, false)).toBe(0);
    expect(promptAt(entries, 3, false)).toBe(1);
    expect(promptAt(entries, 3, true)).toBe(2);
  });

  it('names the rail in every WebUI language', () => {
    for (const language of ['de', 'en', 'es', 'fr', 'it', 'pt-BR', 'tr', 'zh-CN', 'zh-TW']) {
      const catalog = JSON.parse(
        readFileSync(
          resolve(import.meta.dirname, `../../src/i18n/locales/${language}/chat.json`),
          'utf8',
        ),
      ) as { promptRail?: Record<string, string> };
      expect(catalog.promptRail?.label, language).toBeTruthy();
      expect(catalog.promptRail?.attachmentOnly, language).toBeTruthy();
      expect(catalog.promptRail?.tick, language).toMatch(/^[^{}]*\{\{n\}\}[^{}]*$/);
    }
  });
});
